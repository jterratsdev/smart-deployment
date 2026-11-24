import json
import pathlib
import runpy
import shutil
import sys
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import patch

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[2] / 'scripts/research'))
from probe_guard import ProbeGuard


class ProbeGuardTests(unittest.TestCase):
    def setUp(self):
        self.root = pathlib.Path(tempfile.mktemp(prefix='sd-probe-test-'))
        self.guard = ProbeGuard(self.root, 'test-alias', create=True)
        self.guard.members = {'CustomObject': ['SDOwned__c']}
        self.project()

    def project(self, prefix=''):
        self.guard.write(pathlib.Path(prefix) / 'sfdx-project.json', json.dumps({'packageDirectories': [{'path': 'force-app', 'default': True}]}))
        self.guard.path(pathlib.Path(prefix) / 'force-app/main/default').mkdir(parents=True, exist_ok=True)

    def tearDown(self):
        shutil.rmtree(self.root)

    def sf(self, org='00D000000000000', metadata=None):
        def run(args, **kwargs):
            if 'SELECT Id FROM Organization' in args:
                result = {'records': [{'Id': org}]}
            else:
                result = {'records': [], 'totalSize': 0, 'done': True} if metadata is None else metadata
            return SimpleNamespace(returncode=0, stdout=json.dumps({'status': 0, 'result': result}))
        return patch('probe_guard.subprocess.run', side_effect=run)

    def test_rejects_existing_and_non_temporary_roots(self):
        with self.assertRaisesRegex(RuntimeError, 'new, nonexistent'):
            ProbeGuard(self.root, 'test', create=True)
        with self.assertRaisesRegex(RuntimeError, 'temporary'):
            ProbeGuard(self.root / 'nested', 'test', create=True)

    def test_rejects_missing_ownership_and_symlink_escape(self):
        with self.assertRaises(FileNotFoundError):
            ProbeGuard(pathlib.Path(tempfile.mktemp(prefix='sd-missing-')), 'test')
        (self.root / 'escape').symlink_to(self.root.parent, target_is_directory=True)
        with self.assertRaises(RuntimeError):
            self.guard.write('escape/outside', 'unsafe')
        with self.assertRaises(RuntimeError):
            self.guard.write('../outside', 'unsafe')

    def test_requires_owned_attempt_before_cleanup(self):
        with self.sf(), self.assertRaisesRegex(RuntimeError, 'deployment attempt'):
            self.guard.require_cleanup()

    def test_rejects_org_switch_after_pinning(self):
        with self.sf():
            self.guard.check_org()
        with self.sf(org='00D111111111111'), self.assertRaisesRegex(RuntimeError, 'pinned'):
            self.guard.check_org()

    def test_preexisting_or_unknown_inventory_blocks_mutation(self):
        with self.sf(metadata={'records': [{'QualifiedApiName': 'SDOwned__c'}], 'totalSize': 1, 'done': True}), self.assertRaisesRegex(RuntimeError, 'already exists'):
            self.guard.authorize(['project', 'deploy', 'start'])
        self.assertFalse(self.guard.state['attempted'])
        with self.sf(metadata={}), self.assertRaisesRegex(RuntimeError, 'incomplete'):
            self.guard.authorize(['project', 'deploy', 'start'])

    def test_owned_deployment_permits_cleanup(self):
        self.guard.write('force-app/main/default/objects/SDOwned__c/SDOwned__c.object-meta.xml', '<CustomObject/>')
        with self.sf():
            self.guard.authorize(['project', 'deploy', 'start', '--source-dir', 'force-app'])
            self.guard.require_cleanup()
        self.assertTrue(self.guard.state['attempted'])
        self.assertTrue(self.guard.state['absent'])

    def test_rejects_unowned_source_and_cleanup_members(self):
        self.guard.write('force-app/main/default/classes/Unowned.cls', 'public class Unowned {}')
        with self.assertRaisesRegex(RuntimeError, 'not owned'):
            self.guard.validate_sources('')
        self.guard.write('cleanup/package.xml', '<Package/>')
        self.guard.write('cleanup/destructiveChanges.xml', '<Package><types><members>Existing__c</members><name>CustomObject</name></types></Package>')
        with self.assertRaisesRegex(RuntimeError, 'not owned'):
            self.guard.validate_cleanup('')

    def test_real_metadata_needs_opt_in_and_retrieval_hashes(self):
        self.project('real')
        with self.sf(), patch.dict('os.environ', {}, clear=True), self.assertRaisesRegex(RuntimeError, 'SD_ALLOW_REAL_REDEPLOY'):
            self.guard.authorize(['project', 'retrieve', 'start'], 'real')
        with self.sf(), patch.dict('os.environ', {'SD_ALLOW_REAL_REDEPLOY': '1'}), self.assertRaisesRegex(RuntimeError, 'hashes'):
            self.guard.authorize(['project', 'deploy', 'start'], 'real')

    def test_cleanup_rejects_extra_manifests_directories_and_symlinks(self):
        self.guard.write('cleanup/package.xml', '<Package/>')
        self.guard.write('cleanup/destructiveChanges.xml', '<Package/>')
        self.guard.validate_cleanup('')
        for filename in ['destructiveChangesPre.xml', 'destructiveChangesPost.xml', 'extra']:
            extra = self.root / 'cleanup' / filename
            extra.write_text('<Package/>')
            with self.assertRaisesRegex(RuntimeError, 'exactly'):
                self.guard.validate_cleanup('')
            extra.unlink()
        extra = self.root / 'cleanup/nested'
        extra.mkdir()
        with self.assertRaisesRegex(RuntimeError, 'exactly'):
            self.guard.validate_cleanup('')
        extra.rmdir()
        manifest = self.root / 'cleanup/package.xml'
        manifest.unlink()
        manifest.symlink_to(self.root / 'cleanup/destructiveChanges.xml')
        with self.assertRaisesRegex(RuntimeError, 'symbolic'):
            self.guard.validate_cleanup('')

    def test_metadata_commands_reject_invalid_project_boundaries_before_sf(self):
        config = self.root / 'sfdx-project.json'
        for directories in [[{'path': '../outside', 'default': True}],
                            [{'path': 'force-app', 'default': True}, {'path': 'other'}]]:
            config.write_text(json.dumps({'packageDirectories': directories}))
            for operation in ['deploy', 'retrieve']:
                with patch('probe_guard.subprocess.run') as sf, self.assertRaisesRegex(RuntimeError, 'package directory'):
                    self.guard.authorize(['project', operation, 'start'])
                sf.assert_not_called()
        self.project()
        (self.root / 'force-app/main/default').rmdir()
        with patch('probe_guard.subprocess.run') as sf, self.assertRaisesRegex(RuntimeError, 'missing'):
            self.guard.authorize(['project', 'retrieve', 'start'])
        sf.assert_not_called()

    def test_retrieval_rejects_source_ancestor_and_config_symlinks_before_sf(self):
        for prefix in ['', 'real']:
            self.project(prefix)
            for relative in ['force-app', 'force-app/main', 'sfdx-project.json']:
                target = self.root / prefix / relative
                backup = target.with_name(target.name + '-original')
                target.rename(backup)
                target.symlink_to(backup, target_is_directory=backup.is_dir())
                try:
                    with patch('probe_guard.subprocess.run') as sf, self.assertRaisesRegex(RuntimeError, 'symbolic'):
                        self.guard.authorize(['project', 'retrieve', 'start'], prefix)
                    sf.assert_not_called()
                finally:
                    target.unlink()
                    backup.rename(target)

    def test_resume_rejects_nested_and_copied_roots(self):
        nested = self.root / 'nested'
        nested.mkdir()
        shutil.copy(self.root / '.probe-run.json', nested / '.probe-run.json')
        with self.assertRaisesRegex(RuntimeError, 'temporary'):
            ProbeGuard(nested, 'test')
        with tempfile.TemporaryDirectory(prefix='sd-copied-') as copied:
            shutil.copy(self.root / '.probe-run.json', pathlib.Path(copied) / '.probe-run.json')
            with self.assertRaisesRegex(RuntimeError, 'another root'):
                ProbeGuard(copied, 'test')

    def test_run_nonce_is_stable_on_resume(self):
        resumed = ProbeGuard(self.root, 'test-alias')
        self.assertEqual(resumed.state['nonce'], self.guard.state['nonce'])
        self.assertRegex(resumed.state['nonce'], '^[a-f0-9]{12}$')

    def test_probe_entrypoints_generate_randomized_owned_fixtures_without_org_calls(self):
        scripts = pathlib.Path(__file__).resolve().parents[2] / 'scripts/research'
        cases = [('metadata-graph-probe.py', 'SD_GRAPH_PROBE_DIR', 'init'),
                 ('mixed-aura-cycle-probe.py', 'SD_MIXED_AURA_PROBE_DIR', 'cold-init')]
        for filename, variable, stage in cases:
            directory = pathlib.Path(tempfile.mktemp(prefix='sd-probe-entry-'))
            try:
                with patch.dict('os.environ', {variable: str(directory), 'SF_TARGET_ORG': 'mock-org'}), \
                     patch.object(sys, 'argv', [filename, stage]), patch('probe_guard.subprocess.run') as sf:
                    runpy.run_path(str(scripts / filename), run_name='__main__')
                    sf.assert_not_called()
                resumed = ProbeGuard(directory, 'mock-org')
                resumed.validate_project('cold' if stage == 'cold-init' else '')
                nonce = json.loads((directory / '.probe-run.json').read_text())['nonce']
                manifests = list(directory.rglob('destructiveChanges.xml'))
                self.assertEqual(len(manifests), 1)
                self.assertIn(nonce, manifests[0].read_text())
            finally:
                if directory.exists():
                    shutil.rmtree(directory)


if __name__ == '__main__':
    unittest.main()

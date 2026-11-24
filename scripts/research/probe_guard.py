"""Run ownership and filesystem boundaries shared by opt-in live probes."""
import json
import os
import pathlib
import re
import secrets
import subprocess
import tempfile
import xml.etree.ElementTree as ET


class ProbeGuard:
    def __init__(self, directory, org, create=False):
        candidate = pathlib.Path(directory).absolute()
        if candidate.is_symlink():
            raise RuntimeError('Probe root must not be a symbolic link')
        self.root = candidate.resolve()
        self.org = org
        parents = {pathlib.Path(tempfile.gettempdir()).resolve(), pathlib.Path('/tmp').resolve()}
        if self.root.parent not in parents:
            raise RuntimeError('Probe root must be directly inside the system temporary directory')
        if create:
            if self.root.exists():
                raise RuntimeError('Initialize a new, nonexistent directory directly inside the system temporary directory')
            self.root.mkdir(mode=0o700)
            self.state = {'root': str(self.root), 'nonce': secrets.token_hex(6), 'orgId': None, 'attempted': False, 'absent': False}
            self.save()
        else:
            marker = self.path('.probe-run.json')
            self.state = json.loads(marker.read_text())
            if self.state.get('root') != str(self.root):
                raise RuntimeError('Probe ownership marker belongs to another root')
            if not re.fullmatch('[a-f0-9]{12}', self.state.get('nonce', '')):
                raise RuntimeError('Invalid probe ownership marker')
        self.members = {}

    def path(self, relative):
        candidate = self.root / relative
        try:
            candidate.relative_to(self.root)
            candidate.resolve().relative_to(self.root)
        except ValueError as error:
            raise RuntimeError('Probe path escapes its owned root') from error
        current = candidate
        while current != self.root:
            if current.is_symlink():
                raise RuntimeError('Probe paths must not traverse symbolic links')
            current = current.parent
        if self.root.is_symlink():
            raise RuntimeError('Probe root changed into a symbolic link')
        return candidate

    def save(self):
        self.path('.probe-run.json').write_text(json.dumps(self.state, indent=2))

    def write(self, relative, value):
        target = self.path(relative)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(value)

    def query(self, args):
        result = subprocess.run(['sf', *args, '--target-org', self.org, '--json'],
                                cwd=self.root, capture_output=True, text=True)
        payload = json.loads(result.stdout)
        if result.returncode or payload.get('status') != 0:
            raise RuntimeError('Probe preflight could not establish target state')
        return payload.get('result')

    def check_org(self):
        result = self.query(['data', 'query', '--query', 'SELECT Id FROM Organization'])
        records = result.get('records', []) if isinstance(result, dict) else []
        if len(records) != 1 or not re.fullmatch(r'00D[A-Za-z0-9]{12}(?:[A-Za-z0-9]{3})?', records[0].get('Id', '')):
            raise RuntimeError('Could not establish the target org identity')
        org_id = records[0]['Id']
        if self.state['orgId'] is not None and self.state['orgId'] != org_id:
            raise RuntimeError('Target org differs from the pinned probe run')
        self.state['orgId'] = org_id
        self.save()

    def ensure_absence(self):
        self.check_org()
        if self.state['attempted']:
            raise RuntimeError('Cannot reset preflight after a deployment attempt')
        inventory = {'CustomObject': ('EntityDefinition', 'QualifiedApiName', False),
                     'ApexClass': ('ApexClass', 'Name', True),
                     'FlexiPage': ('FlexiPage', 'DeveloperName', True),
                     'AuraDefinitionBundle': ('AuraDefinitionBundle', 'DeveloperName', True),
                     'LightningComponentBundle': ('LightningComponentBundle', 'DeveloperName', True),
                     'PermissionSet': ('PermissionSet', 'Name', False)}
        for metadata_type, names in self.members.items():
            table, field, tooling = inventory[metadata_type]
            if not names or not all(re.fullmatch('[A-Za-z][A-Za-z0-9_]*', name) for name in names):
                raise RuntimeError('Invalid fixture metadata identity')
            values = ','.join("'" + name + "'" for name in names)
            args = ['data', 'query', '--query', f'SELECT {field} FROM {table} WHERE {field} IN ({values})']
            if tooling:
                args.append('--use-tooling-api')
            result = self.query(args)
            if not isinstance(result, dict) or result.get('done') is not True or not isinstance(result.get('records'), list):
                raise RuntimeError('Metadata visibility is incomplete; absence is unproven')
            if result.get('totalSize') != 0 or result['records']:
                raise RuntimeError('Probe fixture already exists in target org')
        self.state['absent'] = True
        self.save()

    def require_cleanup(self):
        self.check_org()
        if not self.state['attempted'] or not self.state['absent']:
            raise RuntimeError('Cleanup requires a deployment attempt owned by this run')

    def authorize(self, args, project=''):
        if args[:2] in (['project', 'deploy'], ['project', 'retrieve']):
            self.validate_project(project)
        self.check_org()
        is_deploy = args[:3] == ['project', 'deploy', 'start']
        is_mutation = is_deploy or args[:2] == ['org', 'assign'] or args[:2] in (['data', 'create'], ['data', 'delete'])
        if project == 'real':
            if os.environ.get('SD_ALLOW_REAL_REDEPLOY') != '1':
                raise RuntimeError('Real metadata requires SD_ALLOW_REAL_REDEPLOY=1 and explicit authorization')
            if is_deploy and not self.state.get('realHashes'):
                raise RuntimeError('Real deployment requires recorded retrieval hashes')
            return
        if is_mutation:
            if not self.state['attempted']:
                self.ensure_absence()
            if not self.state['absent']:
                raise RuntimeError('Fixture absence must be proven before mutation')
            if is_deploy:
                self.validate_sources(project)
                if '--metadata-dir' in args:
                    self.require_cleanup()
                    self.validate_cleanup(project)
            self.state['attempted'] = True
            self.save()

    def validate_project(self, project):
        config = json.loads(self.path(pathlib.Path(project) / 'sfdx-project.json').read_text())
        if config.get('packageDirectories') != [{'path': 'force-app', 'default': True}]:
            raise RuntimeError('Project must use only the generated force-app package directory')
        base = self.path(pathlib.Path(project) / 'force-app/main/default')
        if not base.is_dir():
            raise RuntimeError('Project source directory is missing')
        for entry in self.path(pathlib.Path(project) / 'force-app').rglob('*'):
            self.path(entry.relative_to(self.root))

    def validate_sources(self, project):
        self.validate_project(project)
        base = self.path(pathlib.Path(project) / 'force-app')
        allowed = []
        shapes = {'CustomObject': 'objects/{name}/', 'ApexClass': 'classes/{name}.cls',
                  'FlexiPage': 'flexipages/{name}.flexipage-meta.xml',
                  'AuraDefinitionBundle': 'aura/{name}/', 'LightningComponentBundle': 'lwc/{name}/',
                  'PermissionSet': 'permissionsets/{name}.permissionset-meta.xml'}
        for kind, names in self.members.items():
            allowed.extend(shapes[kind].format(name=name) for name in names)
        for file in base.rglob('*'):
            self.path(file.relative_to(self.root))
            if not file.is_file():
                continue
            relative = str(file.relative_to(base / 'main/default'))
            if not any(relative.startswith(item) if item.endswith('/') else relative in (item, item + '-meta.xml') for item in allowed):
                raise RuntimeError('Source tree contains metadata not owned by this run')

    def validate_cleanup(self, project):
        directory = self.path(pathlib.Path(project) / 'cleanup')
        expected = {'package.xml', 'destructiveChanges.xml'}
        entries = list(directory.iterdir())
        for entry in entries:
            self.path(entry.relative_to(self.root))
        if {entry.name for entry in entries} != expected or not all(entry.is_file() for entry in entries):
            raise RuntimeError('Cleanup must contain exactly the two generated regular manifests')
        for filename in sorted(expected):
            xml = ET.fromstring(self.path(pathlib.Path(project) / 'cleanup' / filename).read_text())
            for block in xml:
                if block.tag.rsplit('}', 1)[-1] != 'types':
                    continue
                kind = next((item.text for item in block if item.tag.rsplit('}', 1)[-1] == 'name'), None)
                members = [item.text for item in block if item.tag.rsplit('}', 1)[-1] == 'members']
                if filename == 'package.xml' or not members or not set(members).issubset(self.members.get(kind, [])):
                    raise RuntimeError('Cleanup manifest contains metadata not owned by this run')

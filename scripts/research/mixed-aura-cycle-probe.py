"""Bounded real-deploy probe. Each invocation runs only the requested stage.

Requires SF_TARGET_ORG and SD_MIXED_AURA_PROBE_DIR. Never use against an org
without explicit authorization. Real metadata is retrieved and redeployed
unchanged; only uniquely named cold-fixture metadata is removed by cleanup.
"""
import hashlib
import json
import os
import pathlib
import subprocess
import sys

from probe_guard import ProbeGuard

stage = sys.argv[1]
ORG = os.environ['SF_TARGET_ORG']
GUARD = ProbeGuard(os.environ['SD_MIXED_AURA_PROBE_DIR'], ORG, create=stage in ('cold-init', 'real-retrieve'))
ROOT = GUARD.root
SUFFIX = GUARD.state['nonce']
NS = 'http://soap.sforce.com/2006/04/metadata'
OBJECT = f'SDMixed_{SUFFIX}__c'
APEX = f'SDMixed_{SUFFIX}Controller'
AURA = f'sdMixed{SUFFIX}'
PAGE = f'SDMixed_{SUFFIX}Page'
GUARD.members = {'CustomObject': [OBJECT], 'ApexClass': [APEX], 'AuraDefinitionBundle': [AURA], 'FlexiPage': [PAGE]}


def write(project, name, text):
    GUARD.write(pathlib.Path(project) / name, text)


def command(project, label, args, expect_success=True):
    GUARD.authorize(args, project)
    result = subprocess.run(['sf', *args, '--target-org', ORG, '--json'],
                            cwd=ROOT / project, capture_output=True, text=True)
    write(project, f'evidence/{label}.json', result.stdout)
    write(project, f'evidence/{label}.log', result.stderr)
    payload = json.loads(result.stdout)
    detail = payload.get('result', {})
    print(json.dumps({'label': label, 'exit': result.returncode,
                      'status': detail.get('status'), 'jobId': detail.get('id'),
                      'errors': detail.get('numberComponentErrors'),
                      'deployed': detail.get('numberComponentsDeployed'),
                      'totalSize': detail.get('totalSize')}), flush=True)
    failures = detail.get('details', {}).get('componentFailures', [])
    if isinstance(failures, dict):
        failures = [failures]
    for failure in failures:
        print(json.dumps({'component': failure.get('fullName'),
                          'problem': failure.get('problem')}), flush=True)
    if expect_success and (result.returncode or detail.get('success') is False):
        raise RuntimeError(f'{label} failed; inspect evidence')
    if not expect_success and result.returncode == 0:
        raise RuntimeError(f'{label} unexpectedly succeeded')
    return payload


def init(project):
    write(project, 'sfdx-project.json', json.dumps({
        'packageDirectories': [{'path': 'force-app', 'default': True}],
        'namespace': '', 'sourceApiVersion': '68.0'}))
    GUARD.path(pathlib.Path(project) / 'force-app/main/default').mkdir(parents=True, exist_ok=True)


def deploy(project, label, selection, expect_success=True):
    result = command(project, label, ['project', 'deploy', 'start', *selection,
                     '--api-version', '68.0', '--test-level', 'NoTestRun', '--wait', '2'],
                     expect_success)
    assert result['result']['checkOnly'] is False
    return result


def object_xml(override):
    actions = ''.join(
        f'<actionOverrides><actionName>View</actionName>'
        f'{"<content>" + PAGE + "</content>" if override else ""}'
        f'<formFactor>{factor}</formFactor><type>{"Flexipage" if override else "Default"}</type></actionOverrides>'
        for factor in ['Large', 'Small'])
    return f'<CustomObject xmlns="{NS}">{actions}<deploymentStatus>Deployed</deploymentStatus><label>SD Mixed Aura</label><nameField><label>Name</label><type>Text</type></nameField><pluralLabel>SD Mixed Aura</pluralLabel><sharingModel>ReadWrite</sharingModel></CustomObject>'


def cold_init():
    init('cold')
    write('cold', f'force-app/main/default/objects/{OBJECT}/{OBJECT}.object-meta.xml', object_xml(True))
    write('cold', f'force-app/main/default/objects/{OBJECT}/fields/Probe__c.field-meta.xml', f'<CustomField xmlns="{NS}"><fullName>Probe__c</fullName><label>Probe</label><length>40</length><type>Text</type></CustomField>')
    write('cold', f'force-app/main/default/classes/{APEX}.cls', f'''public with sharing class {APEX} {{
    @AuraEnabled(cacheable=true)
    public static String readProbe(Id recordId) {{
        List<{OBJECT}> rows = [SELECT Probe__c FROM {OBJECT} WHERE Id = :recordId LIMIT 1];
        return rows.isEmpty() ? null : rows[0].Probe__c;
    }}
}}
''')
    write('cold', f'force-app/main/default/classes/{APEX}.cls-meta.xml', f'<ApexClass xmlns="{NS}"><apiVersion>68.0</apiVersion><status>Active</status></ApexClass>')
    write('cold', f'force-app/main/default/aura/{AURA}/{AURA}.cmp', f'<aura:component controller="{APEX}" implements="flexipage:availableForRecordHome,force:hasRecordId" access="global"><aura:attribute name="probe" type="String"/><lightning:formattedText value="{{!v.probe}}"/></aura:component>')
    write('cold', f'force-app/main/default/aura/{AURA}/{AURA}.cmp-meta.xml', f'<AuraDefinitionBundle xmlns="{NS}"><apiVersion>68.0</apiVersion><description>Bounded cycle probe</description></AuraDefinitionBundle>')
    write('cold', f'force-app/main/default/flexipages/{PAGE}.flexipage-meta.xml', f'<FlexiPage xmlns="{NS}"><flexiPageRegions><itemInstances><componentInstance><componentName>{AURA}</componentName><identifier>{AURA}</identifier></componentInstance></itemInstances><name>header</name><type>Region</type></flexiPageRegions><masterLabel>SD Mixed Aura</masterLabel><sobjectType>{OBJECT}</sobjectType><template><name>flexipage:recordHomeTemplateDesktop</name></template><type>RecordPage</type></FlexiPage>')
    write('cold', 'cleanup/package.xml', f'<Package xmlns="{NS}"><version>68.0</version></Package>')
    types = [('ApexClass', APEX), ('AuraDefinitionBundle', AURA), ('FlexiPage', PAGE), ('CustomObject', OBJECT)]
    body = ''.join(f'<types><members>{name}</members><name>{kind}</name></types>' for kind, name in types)
    write('cold', 'cleanup/destructiveChanges.xml', f'<Package xmlns="{NS}">{body}<version>68.0</version></Package>')


def check_absence(label):
    queries = [('object', f"SELECT QualifiedApiName FROM EntityDefinition WHERE QualifiedApiName = '{OBJECT}'", False),
               ('apex', f"SELECT Id FROM ApexClass WHERE Name = '{APEX}'", True),
               ('aura', f"SELECT Id FROM AuraDefinitionBundle WHERE DeveloperName = '{AURA}'", True),
               ('page', f"SELECT Id FROM FlexiPage WHERE DeveloperName = '{PAGE}'", True)]
    for kind, query, tooling in queries:
        args = ['data', 'query', '--query', query]
        if tooling:
            args.append('--use-tooling-api')
        result = command('cold', f'{label}-{kind}', args)
        assert result['result']['totalSize'] == 0


def source_hashes():
    for file in (ROOT / 'real' / 'force-app').rglob('*'):
        GUARD.path(file.relative_to(ROOT))
    return {str(file.relative_to(ROOT / 'real')): hashlib.sha256(file.read_bytes()).hexdigest()
            for file in sorted((ROOT / 'real' / 'force-app').rglob('*')) if file.is_file()}


if stage == 'real-retrieve':
    init('real')
    args = ['project', 'retrieve', 'start', '--api-version', '68.0', '--wait', '2']
    members = json.loads(os.environ['SD_REAL_METADATA'])
    if not isinstance(members, list) or not members or not all(isinstance(item, str) and ':' in item and '*' not in item for item in members):
        raise RuntimeError('SD_REAL_METADATA must explicitly list metadata identities as a JSON array')
    for member in members:
        args += ['--metadata', member]
    command('real', 'retrieve', args)
    GUARD.state['realHashes'] = source_hashes()
    if not GUARD.state['realHashes']:
        raise RuntimeError('Retrieved source is empty')
    GUARD.save()
    write('real', 'evidence/source-hashes-before.json', json.dumps(GUARD.state['realHashes'], indent=2))
elif stage == 'real-deploy':
    before = GUARD.state.get('realHashes')
    if not before or source_hashes() != before:
        raise RuntimeError('Real metadata changed since the pinned retrieval')
    deploy('real', 'redeploy-unchanged', ['--source-dir', 'force-app'])
    after = source_hashes()
    if after != before:
        raise RuntimeError('Real metadata changed during deployment')
    write('real', 'evidence/source-hashes-after.json', json.dumps(after, indent=2))
elif stage == 'cold-init':
    cold_init()
elif stage == 'cold-preflight':
    GUARD.ensure_absence()
    check_absence('initial-absence')
elif stage == 'cold-negative':
    result = deploy('cold', 'object-without-page', ['--metadata', f'CustomObject:{OBJECT}'], False)
    failures = json.dumps(result['result']['details']['componentFailures'])
    assert PAGE in failures and 'valid override for action View' in failures
    check_absence('after-negative-absence')
elif stage == 'cold-combined':
    deploy('cold', 'combined', ['--source-dir', 'force-app'])
elif stage == 'cold-cleanup':
    GUARD.require_cleanup()
    write('cold', f'force-app/main/default/objects/{OBJECT}/{OBJECT}.object-meta.xml', object_xml(False))
    deploy('cold', 'deactivate-override', ['--metadata', f'CustomObject:{OBJECT}'])
    deploy('cold', 'delete-fixtures', ['--metadata-dir', 'cleanup'])
    check_absence('final-absence')
else:
    raise ValueError(stage)

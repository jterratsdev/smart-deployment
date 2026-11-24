"""Real-deploy research fixture; use only an explicitly authorized disposable org.

Required environment: SF_TARGET_ORG and SD_GRAPH_PROBE_DIR (an isolated directory).
Stages: init, negative, combined, cleanup, baseline, update, cleanup.
Archive evidence between scenarios because cleanup labels are reused.
No stage runs automatically; every invocation performs just the requested stage.
The API version stays fixed; each run owns randomized fixture names.
The init directory must not exist and must be directly inside the system temp directory.
"""

import json
import os
import pathlib
import subprocess
import sys
import xml.etree.ElementTree as ET

from probe_guard import ProbeGuard

stage = sys.argv[1]
ORG = os.environ['SF_TARGET_ORG']
GUARD = ProbeGuard(os.environ['SD_GRAPH_PROBE_DIR'], ORG, create=stage == 'init')
ROOT = GUARD.root
SUFFIX = GUARD.state['nonce']
OBJECT = f'SDGraph_{SUFFIX}__c'
PAGE = f'SDGraph_{SUFFIX}_Page'
APEX = f'SDGraph_{SUFFIX}Controller'
TEST = f'SDGraph_{SUFFIX}Test'
LWC = f'sdGraph{SUFFIX}'
PERMS = f'SDGraph_{SUFFIX}Access'
GUARD.members = {'CustomObject': [OBJECT], 'FlexiPage': [PAGE], 'ApexClass': [APEX, TEST], 'LightningComponentBundle': [LWC], 'PermissionSet': [PERMS]}
NS = 'http://soap.sforce.com/2006/04/metadata'

def write(path, value):
    GUARD.write(path, value)

def command(label, args, expect_success=True):
    GUARD.authorize(args)
    result = subprocess.run(['sf', *args, '--target-org', ORG, '--json'], cwd=ROOT, capture_output=True, text=True)
    write(f'evidence/{label}.json', result.stdout)
    write(f'evidence/{label}.stderr', result.stderr)
    payload = json.loads(result.stdout)
    detail = payload.get('result', {})
    print(json.dumps({'case': label, 'exit': result.returncode, 'status': detail.get('status'), 'id': detail.get('id'), 'errors': detail.get('numberComponentErrors'), 'totalSize': detail.get('totalSize')}), flush=True)
    failures = detail.get('details', {}).get('componentFailures', [])
    if isinstance(failures, dict):
        failures = [failures]
    for failure in failures:
        print(json.dumps({'component': failure.get('fullName'), 'problem': failure.get('problem')}), flush=True)
    if expect_success and (result.returncode or detail.get('success') is False):
        raise RuntimeError(f'{label} failed; inspect evidence')
    if not expect_success and result.returncode == 0:
        raise RuntimeError(f'{label} unexpectedly succeeded; inspect evidence')
    return payload

def object_xml(override):
    actions = ''.join(f'<actionOverrides><actionName>View</actionName>{f"<content>{PAGE}</content>" if override else ""}<formFactor>{factor}</formFactor><type>{"Flexipage" if override else "Default"}</type></actionOverrides>' for factor in ['Large', 'Small'])
    return f'<CustomObject xmlns="{NS}">{actions}<deploymentStatus>Deployed</deploymentStatus><label>SD Graph Expanded</label><nameField><label>Name</label><type>Text</type></nameField><pluralLabel>SD Graph Expanded</pluralLabel><sharingModel>ReadWrite</sharingModel></CustomObject>'

def fixtures():
    write('sfdx-project.json', json.dumps({'packageDirectories': [{'path': 'force-app', 'default': True}], 'sourceApiVersion': '67.0'}))
    write(f'force-app/main/default/objects/{OBJECT}/{OBJECT}.object-meta.xml', object_xml(True))
    for field in ['Probe__c', 'Sentinel__c']:
        write(f'force-app/main/default/objects/{OBJECT}/fields/{field}.field-meta.xml', f'<CustomField xmlns="{NS}"><fullName>{field}</fullName><label>{field[:-3]}</label><length>40</length><type>Text</type></CustomField>')
    write(f'force-app/main/default/classes/{APEX}.cls', f'''public with sharing class {APEX} {{
    @AuraEnabled(cacheable=true)
    public static String readProbe(Id recordId) {{
        List<{OBJECT}> rows = [SELECT Probe__c FROM {OBJECT} WHERE Id = :recordId LIMIT 1];
        return rows.isEmpty() ? null : rows[0].Probe__c;
    }}
}}
''')
    write(f'force-app/main/default/classes/{TEST}.cls', f'''@IsTest private class {TEST} {{
    @IsTest static void readsPersistedProbe() {{
        PermissionSet access = [SELECT Id FROM PermissionSet WHERE Name = '{PERMS}' WITH SYSTEM_MODE LIMIT 1];
        Id currentUserId = UserInfo.getUserId();
        if ([SELECT COUNT() FROM PermissionSetAssignment WHERE AssigneeId = :currentUserId AND PermissionSetId = :access.Id WITH SYSTEM_MODE] == 0) {{
            insert as system new PermissionSetAssignment(AssigneeId=currentUserId, PermissionSetId=access.Id);
        }}
        System.runAs(new User(Id=UserInfo.getUserId())) {{
        {OBJECT} row = new {OBJECT}(Name='graph-test', Probe__c='probe-value', Sentinel__c='sentinel');
        insert row;
        System.assertEquals('probe-value', {APEX}.readProbe(row.Id));
        System.assertEquals(null, {APEX}.readProbe(null));
        }}
    }}
}}
''')
    for name in [APEX, TEST]:
        write(f'force-app/main/default/classes/{name}.cls-meta.xml', f'<ApexClass xmlns="{NS}"><apiVersion>67.0</apiVersion><status>Active</status></ApexClass>')
    write(f'force-app/main/default/lwc/{LWC}/{LWC}.js', f'''import {{ LightningElement, api, wire }} from 'lwc';
import readProbe from '@salesforce/apex/{APEX}.readProbe';
import PROBE_FIELD from '@salesforce/schema/{OBJECT}.Probe__c';
export default class SdGraphExpanded04 extends LightningElement {{
    @api recordId;
    probeField = PROBE_FIELD;
    @wire(readProbe, {{ recordId: '$recordId' }}) probe;
}}
''')
    write(f'force-app/main/default/lwc/{LWC}/{LWC}.html', '<template><lightning-card title="Graph probe"><p>{probe.data}</p></lightning-card></template>')
    write(f'force-app/main/default/lwc/{LWC}/{LWC}.js-meta.xml', f'<LightningComponentBundle xmlns="{NS}"><apiVersion>67.0</apiVersion><isExposed>true</isExposed><targets><target>lightning__RecordPage</target></targets><targetConfigs><targetConfig targets="lightning__RecordPage"><supportedFormFactors><supportedFormFactor type="Large"/><supportedFormFactor type="Small"/></supportedFormFactors></targetConfig></targetConfigs></LightningComponentBundle>')
    write(f'force-app/main/default/flexipages/{PAGE}.flexipage-meta.xml', f'<FlexiPage xmlns="{NS}"><flexiPageRegions><itemInstances><componentInstance><componentName>{LWC}</componentName><identifier>{LWC}</identifier></componentInstance></itemInstances><name>header</name><type>Region</type></flexiPageRegions><masterLabel>SD Graph Expanded</masterLabel><sobjectType>{OBJECT}</sobjectType><template><name>flexipage:recordHomeTemplateDesktop</name></template><type>RecordPage</type></FlexiPage>')
    write('cleanup/package.xml', f'<Package xmlns="{NS}"><version>67.0</version></Package>')
    permission_fixture(True)
    members = [('PermissionSet', [PERMS]), ('ApexClass', [TEST, APEX]), ('LightningComponentBundle', [LWC]), ('FlexiPage', [PAGE]), ('CustomObject', [OBJECT])]
    write('cleanup/destructiveChanges.xml', f'<Package xmlns="{NS}">'+''.join('<types>'+''.join(f'<members>{name}</members>' for name in names)+f'<name>{kind}</name></types>' for kind, names in members)+'<version>67.0</version></Package>')

def permission_fixture(include_apex):
    apex = f'<classAccesses><apexClass>{APEX}</apexClass><enabled>true</enabled></classAccesses>' if include_apex else ''
    fields = ''.join(f'<fieldPermissions><editable>true</editable><field>{OBJECT}.{field}</field><readable>true</readable></fieldPermissions>' for field in ['Probe__c', 'Sentinel__c'])
    write(f'force-app/main/default/permissionsets/{PERMS}.permissionset-meta.xml', f'<PermissionSet xmlns="{NS}">{apex}{fields}<label>SD Graph Expanded Access</label><objectPermissions><allowCreate>true</allowCreate><allowDelete>true</allowDelete><allowEdit>true</allowEdit><allowRead>true</allowRead><modifyAllRecords>false</modifyAllRecords><object>{OBJECT}</object><viewAllRecords>false</viewAllRecords></objectPermissions></PermissionSet>')

def deploy(label, selection, tests=False, expect_success=True):
    args = ['project', 'deploy', 'start', *selection, '--api-version', '67.0', '--test-level', 'RunSpecifiedTests' if tests else 'NoTestRun', '--wait', '10']
    if tests:
        args += ['--tests', TEST]
    result = command(label, args, expect_success)
    assert result['result']['checkOnly'] is False
    if tests and expect_success:
        assert result['result']['numberTestErrors'] == 0
        assert result['result']['numberTestsCompleted'] > 0
    return result

def retrieve(label):
    result = command(label, ['project', 'retrieve', 'start', '--metadata', f'CustomObject:{OBJECT}', '--metadata', f'FlexiPage:{PAGE}', '--api-version', '67.0', '--wait', '10'])
    object_source = (ROOT / f'force-app/main/default/objects/{OBJECT}/{OBJECT}.object-meta.xml').read_text()
    page_source = (ROOT / f'force-app/main/default/flexipages/{PAGE}.flexipage-meta.xml').read_text()
    write(f'evidence/{label}-object.xml', object_source)
    write(f'evidence/{label}-page.xml', page_source)
    namespaces = {'m': NS}
    overrides = ET.fromstring(object_source).findall('m:actionOverrides', namespaces)
    actual = {node.findtext('m:formFactor', namespaces=namespaces): node.findtext('m:content', namespaces=namespaces) for node in overrides if node.findtext('m:actionName', namespaces=namespaces) == 'View' and node.findtext('m:type', namespaces=namespaces) == 'Flexipage'}
    assert actual == {'Large': PAGE, 'Small': PAGE}, actual
    page = ET.fromstring(page_source)
    assert page.findtext('m:sobjectType', namespaces=namespaces) == OBJECT
    assert LWC in [node.text for node in page.findall('.//m:componentName', namespaces)]
    write(f'evidence/{label}-assertions.json', json.dumps({'viewOverrides': actual, 'pageObject': OBJECT, 'pageLwc': LWC}))
    return result

if stage == 'init':
    fixtures()
elif stage == 'negative':
    result = command('initial-object-absence', ['data', 'query', '--query', f"SELECT QualifiedApiName FROM EntityDefinition WHERE QualifiedApiName = '{OBJECT}'"])
    assert result['result']['totalSize'] == 0
    for label, metadata, problem in [('apex-without-schema', f'ApexClass:{APEX}', 'Invalid type'), ('lwc-without-apex-schema', f'LightningComponentBundle:{LWC}', 'Unable to find Apex action'), ('page-without-object-lwc', f'FlexiPage:{PAGE}', 'object type')]:
        result = deploy(label, ['--metadata', metadata], expect_success=False)
        assert problem in json.dumps(result['result']['details']['componentFailures'])
elif stage == 'combined':
    deploy('combined-new-real', ['--source-dir', 'force-app'], tests=True)
    retrieve('combined-new-retrieve')
elif stage == 'verify':
    retrieve('combined-new-retrieve')
elif stage == 'baseline':
    write(f'force-app/main/default/objects/{OBJECT}/{OBJECT}.object-meta.xml', object_xml(False))
    permission_fixture(False)
    deploy('existing-baseline', ['--metadata', f'CustomObject:{OBJECT}', '--metadata', f'PermissionSet:{PERMS}'])
    command('assign-permissions', ['org', 'assign', 'permset', '--name', PERMS])
    command('existing-record-created', ['data', 'create', 'record', '--sobject', OBJECT, '--values', "Name=graph-sentinel Probe__c=before-update Sentinel__c=must-survive"])
elif stage == 'update':
    fixtures()
    GUARD.path(f'force-app/main/default/objects/{OBJECT}/fields/Sentinel__c.field-meta.xml').unlink()
    deploy('existing-apex-stage', ['--metadata', f'ApexClass:{APEX}', '--metadata', f'ApexClass:{TEST}'], tests=True)
    deploy('existing-lwc-stage', ['--metadata', f'LightningComponentBundle:{LWC}'])
    deploy('existing-page-stage', ['--metadata', f'FlexiPage:{PAGE}'])
    deploy('existing-object-update-real', ['--metadata', f'CustomObject:{OBJECT}', '--metadata', f'PermissionSet:{PERMS}'], tests=True)
    retrieve('existing-object-update-retrieve')
    row_id = json.loads((ROOT / 'evidence/existing-record-created.json').read_text())['result']['id']
    result = command('existing-record-after-update', ['data', 'query', '--query', f"SELECT Id, Name, Probe__c, Sentinel__c FROM {OBJECT} WHERE Id = '{row_id}'"])
    row = result['result']['records'][0]
    assert row['Probe__c'] == 'before-update' and row['Sentinel__c'] == 'must-survive'
elif stage == 'cleanup':
    GUARD.require_cleanup()
    assignments = command('cleanup-assignments', ['data', 'query', '--query', f"SELECT Id FROM PermissionSetAssignment WHERE PermissionSet.Name = '{PERMS}'"])
    for assignment in assignments['result']['records']:
        command('remove-assignment-' + assignment['Id'], ['data', 'delete', 'record', '--sobject', 'PermissionSetAssignment', '--record-id', assignment['Id']])
    write(f'force-app/main/default/objects/{OBJECT}/{OBJECT}.object-meta.xml', object_xml(False))
    deploy('deactivate', ['--metadata', f'CustomObject:{OBJECT}'])
    deploy('cleanup', ['--metadata-dir', 'cleanup'])
    result = command('final-object-absence', ['data', 'query', '--query', f"SELECT QualifiedApiName FROM EntityDefinition WHERE QualifiedApiName = '{OBJECT}'"])
    assert result['result']['totalSize'] == 0
    for label, query, tooling in [
        ('page', f"SELECT Id FROM FlexiPage WHERE DeveloperName = '{PAGE}'", True),
        ('lwc', f"SELECT Id FROM LightningComponentBundle WHERE DeveloperName = '{LWC}'", True),
        ('apex', f"SELECT Id FROM ApexClass WHERE Name IN ('{APEX}', '{TEST}')", True),
        ('permissions', f"SELECT Id FROM PermissionSet WHERE Name = '{PERMS}'", False),
    ]:
        args = ['data', 'query', '--query', query]
        if tooling:
            args += ['--use-tooling-api']
        result = command(f'final-{label}-absence', args)
        assert result['result']['totalSize'] == 0
else:
    raise ValueError(stage)

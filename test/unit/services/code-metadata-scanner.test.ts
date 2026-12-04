import { access, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect } from 'chai';
import { afterEach, describe, it } from 'mocha';
import { DependencyGraphBuilder } from '../../../src/dependencies/dependency-graph-builder.js';
import { WaveBuilder } from '../../../src/waves/wave-builder.js';
import { WaveValidator } from '../../../src/waves/wave-validator.js';
import {
  parseApexClassComponent,
  parseApexTriggerComponent,
  parseAuraComponent,
  parseLwcComponent,
  type ScannerContext,
} from '../../../src/services/scanners/code-metadata-scanner.js';

describe('code-metadata-scanner', () => {
  const tempDirectories: string[] = [];

  it('binds explicit Aura resources by type and preserves unsupported declarations', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'aura-declarations-'));
    tempDirectories.push(root);
    const bundle = path.join(root, 'Application');
    await mkdir(bundle);
    await writeFile(
      path.join(bundle, 'Application.app'),
      `<aura:application>
      <aura:dependency resource="c:demoAdapter"/>
      <aura:dependency resource="markup://c:changeEvent" type="EVENT"/>
      <aura:dependency resource="c:widget" type="MODULE"/>
      <aura:dependency resource="c:base" type="INTERFACE, APPLICATION"/>
      <aura:dependency resource="siteforce:registerQueryEventMap" type="EVENT"/>
      <aura:dependency resource="c:*" type="COMPONENT"/>
      <aura:dependency resource="c:unknown" type="UNKNOWN"/>
      <aura:dependency resource="c:empty" type=""/>
      <aura:dependency resource="unknown://c:widget" type="MODULE"/>
      <aura:dependency type="EVENT"/>
      <!-- <aura:dependency resource="c:commented"/> -->
    </aura:application>`
    );
    const component = await parseAuraComponent(bundle, createContext([]));
    expect([...component!.dependencies]).to.have.members([
      'AuraDefinitionBundle:demoAdapter',
      'AuraDefinitionBundle:changeEvent',
      'LightningComponentBundle:widget',
      'AuraDefinitionBundle:base',
      'siteforce:registerQueryEventMap',
      'AuraDeclaredResource:Application:COMPONENT:c%3A*',
      'AuraDeclaredResource:Application:UNKNOWN:c%3Aunknown',
      'AuraDeclaredResource:Application::c%3Aempty',
      'AuraDeclaredResource:Application:MODULE:unknown%3A%2F%2Fc%3Awidget',
      'AuraDeclaredResource:Application:EVENT:',
    ]);
  });

  function createContext(errors: string[]): ScannerContext {
    return {
      fileExists: async (filePath: string) => {
        try {
          await access(filePath);
          return true;
        } catch {
          return false;
        }
      },
      shouldIgnore: () => false,
      readFile,
      errors,
    };
  }

  it('resolves trigger object references and preserves qualified handler identities', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'trigger-identities-'));
    tempDirectories.push(root);
    await Promise.all([mkdir(path.join(root, 'classes')), mkdir(path.join(root, 'triggers'))]);
    await writeFile(path.join(root, 'classes', 'Owner.cls'), 'public class Owner {}');
    await mkdir(path.join(root, 'objects', 'Account'), { recursive: true });
    await writeFile(path.join(root, 'objects', 'Account', 'Account.object-meta.xml'), '<CustomObject/>');
    const trigger = path.join(root, 'triggers', 'Example.trigger');
    await writeFile(
      trigger,
      `trigger Example on Account (before insert) {
      Account account;
      User user;
      PermissionSet permission;
      PermissionSetAssignment assignment;
      Owner.Inner.run();
      vendor.Handler.run();
      pkg__Handler.run();
    }`
    );
    const errors: string[] = [];
    const component = await parseApexTriggerComponent(trigger, createContext(errors));
    expect(errors).to.deep.equal([]);
    expect([...component!.dependencies]).to.have.members([
      'CustomObject:Account',
      'CustomObject:User',
      'CustomObject:PermissionSet',
      'CustomObject:PermissionSetAssignment',
      'ApexClass:Owner',
      'ApexClass:vendor.Handler',
      'ApexClass:pkg__Handler',
    ]);
  });

  afterEach(async () => {
    await Promise.all(
      tempDirectories.splice(0).map((tempDirectory) => rm(tempDirectory, { recursive: true, force: true }))
    );
  });

  for (const [extension, parse] of [
    ['cmp', parseAuraComponent],
    ['app', parseAuraComponent],
    ['intf', parseAuraComponent],
    ['evt', parseAuraComponent],
    ['tokens', parseAuraComponent],
    ['js', parseLwcComponent],
    ['ts', parseLwcComponent],
  ] as const) {
    it(`does not read or inventory an ignored ${extension} primary bundle source`, async () => {
      const directory = path.join('/project', 'Example');
      const source = path.join(directory, `Example.${extension}`);
      let reads = 0;
      const errors: string[] = [];
      const context: ScannerContext = {
        fileExists: async (file) => file === source,
        shouldIgnore: (file) => file === source,
        readFile: async () => {
          reads++;
          throw new Error('Ignored primary source must not be read');
        },
        errors,
      };
      expect(await parse(directory, context)).to.equal(undefined);
      expect(reads).to.equal(0);
      expect(errors).to.deep.equal([]);
    });
  }

  it('inventories token bundles and preserves their local or external base', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'aura-token-bundles-'));
    tempDirectories.push(root);
    const cases = [
      ['local', 'c:base', 'AuraDefinitionBundle:base'],
      ['standard', 'forceCommunity:base', 'forceCommunity:base'],
      ['external', 'vendor:base', 'vendor:base'],
    ];
    const results = await Promise.all(
      cases.map(async ([name, base, expected]) => {
        const directory = path.join(root, name);
        await mkdir(directory);
        const source = path.join(directory, `${name}.tokens`);
        await writeFile(source, `<aura:tokens extends="${base}"><aura:token name="space" value="4px"/></aura:tokens>`);
        const result = await parseAuraComponent(directory, createContext([]));
        expect(result?.filePath).to.equal(source);
        expect(result?.type).to.equal('AuraDefinitionBundle');
        expect([...result!.dependencies]).to.deep.equal([expected]);
        return result;
      })
    );
    expect(results).to.have.length(3);
  });

  it('inventories Aura interfaces and events and retains their dependency chain', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'aura-interface-chain-'));
    tempDirectories.push(root);
    const sources = [
      ['panel', 'intf', '<aura:interface><aura:registerEvent name="render" type="c:renderPanel"/></aura:interface>'],
      ['renderPanel', 'evt', '<aura:event type="COMPONENT"/>'],
      [
        'consumer',
        'cmp',
        '<aura:component implements="c:panel"><aura:handler event="pkg:externalEvent" action="{!c.handle}"/></aura:component>',
      ],
    ];
    await Promise.all(
      sources.map(async ([name, extension, content]) => {
        await mkdir(path.join(root, name));
        await writeFile(path.join(root, name, `${name}.${extension}`), content);
      })
    );
    const errors: string[] = [];
    const components = await Promise.all(
      sources.map(([name]) => parseAuraComponent(path.join(root, name), createContext(errors)))
    );
    expect(errors).to.deep.equal([]);
    expect(components.every(Boolean)).to.equal(true);
    expect([...components[0]!.dependencies]).to.have.members(['AuraDefinitionBundle:renderPanel']);
    expect([...components[1]!.dependencies]).to.deep.equal([]);
    expect([...components[2]!.dependencies]).to.have.members(['AuraDefinitionBundle:panel', 'pkg:externalEvent']);
    const builder = new DependencyGraphBuilder();
    components.forEach((component) => builder.addComponent(component!));
    const analysis = builder.build();
    expect(analysis.graph.get('AuraDefinitionBundle:panel')!.has('AuraDefinitionBundle:renderPanel')).to.equal(true);
    expect(analysis.components.get('AuraDefinitionBundle:renderPanel')!.filePath).to.equal(
      path.join(root, 'renderPanel', 'renderPanel.evt')
    );
    const ignored = createContext([]);
    ignored.shouldIgnore = (file) => file.endsWith('.intf');
    expect(await parseAuraComponent(path.join(root, 'panel'), ignored)).to.equal(undefined);
    const consumer = await parseAuraComponent(path.join(root, 'consumer'), ignored);
    expect([...consumer!.dependencies]).to.include('AuraDefinitionBundle:panel');
  });

  it('does not use TypeScript as fallback when an existing JavaScript primary source is ignored', async () => {
    const directory = path.join('/project', 'Example');
    let reads = 0;
    const errors: string[] = [];
    expect(
      await parseLwcComponent(directory, {
        fileExists: async () => true,
        shouldIgnore: (file) => file.endsWith('.js'),
        readFile: async () => {
          reads++;
          throw new Error('No alternate source should be read');
        },
        errors,
      })
    ).to.equal(undefined);
    expect(reads).to.equal(0);
    expect(errors).to.deep.equal([]);
  });

  it('skips an ignored bundle directory before probing its primary files', async () => {
    const context: ScannerContext = {
      fileExists: async () => {
        throw new Error('Ignored directory must not be probed');
      },
      shouldIgnore: () => true,
      readFile,
      errors: [],
    };
    expect(await parseAuraComponent('/project/Example', context)).to.equal(undefined);
    expect(await parseLwcComponent('/project/Example', context)).to.equal(undefined);
  });

  it('keeps nonignored TypeScript and Aura application primary source support', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'code-bundle-fallback-'));
    tempDirectories.push(root);
    const lwc = path.join(root, 'typed');
    const aura = path.join(root, 'app');
    await Promise.all([mkdir(lwc), mkdir(aura)]);
    await Promise.all([
      writeFile(
        path.join(lwc, 'typed.ts'),
        "import { LightningElement } from 'lwc'; export default class Typed extends LightningElement {}"
      ),
      writeFile(path.join(aura, 'app.app'), '<aura:application controller="AppController"/>'),
    ]);
    expect((await parseLwcComponent(lwc, createContext([])))?.filePath).to.equal(path.join(lwc, 'typed.ts'));
    const app = await parseAuraComponent(aura, createContext([]));
    expect(app?.filePath).to.equal(path.join(aura, 'app.app'));
    expect([...app!.dependencies]).to.include('ApexClass:AppController');
  });

  it('carries mutual class reference semantics from source through graph planning and validation', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'apex-compilation-source-'));
    tempDirectories.push(root);
    const first = path.join(root, 'First.cls');
    const second = path.join(root, 'Second.cls');
    await Promise.all([
      writeFile(first, 'public class First { public Second peer; }'),
      writeFile(second, 'public class Second { public First peer; }'),
    ]);
    const components = await Promise.all(
      [first, second].map(async (file) => parseApexClassComponent(file, createContext([])))
    );
    const builder = new DependencyGraphBuilder();
    builder.addComponents(components.map((component) => component!));
    const { graph, edges } = builder.build();
    expect(edges).to.have.length(2);
    expect(edges.every((edge) => edge.executionConstraint === 'same-transaction-allowed')).to.equal(true);
    const result = new WaveBuilder({ dependencyEdges: edges }).generateWaves(graph);
    expect(result.unplacedComponents).to.be.empty;
    expect(result.waves).to.have.length(1);
    expect(new WaveValidator().validateWaves(result.waves, graph, edges).isValid).to.equal(true);
  });

  it('marks apex test classes from content instead of only naming', async () => {
    const projectRoot = await mkdtemp(path.join(os.tmpdir(), 'code-scanner-apex-'));
    tempDirectories.push(projectRoot);

    const classPath = path.join(projectRoot, 'ServiceValidationSpec.cls');
    await writeFile(
      classPath,
      `@IsTest
private class ServiceValidationSpec {
  @IsTest
  static void validates_service() {}
}`
    );

    const component = await parseApexClassComponent(classPath, createContext([]));

    expect(component).to.exist;
    expect(component).to.include({ name: 'ServiceValidationSpec', type: 'ApexClass' });
    expect((component as { isTest?: boolean }).isTest).to.equal(true);
  });

  it('resolves a qualified nested exception to the local enclosing class', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'apex-nested-owner-'));
    tempDirectories.push(root);
    await writeFile(
      path.join(root, 'Mocks.cls'),
      'public class Mocks { public class MockException extends Exception {} }'
    );
    const caller = path.join(root, 'Caller.cls');
    await writeFile(caller, 'public class Caller { public void fail() { throw new Mocks.MockException(); } }');
    const result = await parseApexClassComponent(caller, createContext([]));
    expect([...result!.dependencies]).to.include('ApexClass:Mocks');
    expect([...result!.dependencies]).not.to.include('ApexClass:MockException');
  });

  it('preserves platform Aura references and leaves local child types for inventory resolution', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'aura-identities-'));
    tempDirectories.push(root);
    const bundle = path.join(root, 'Parent');
    await mkdir(bundle);
    await writeFile(
      path.join(bundle, 'Parent.cmp'),
      '<aura:component controller="Service" implements="force:hasRecordId"><c:Child/><lightning:button/></aura:component>'
    );
    const result = await parseAuraComponent(bundle, createContext([]));
    expect([...result!.dependencies]).to.include.members([
      'ApexClass:Service',
      'LightningComponent:c:Child',
      'force:hasRecordId',
    ]);
    expect([...result!.dependencies]).not.to.include('c:c:Child');
  });

  it('adds dynamic SOQL field references as Apex class dependencies', async () => {
    const projectRoot = await mkdtemp(path.join(os.tmpdir(), 'code-scanner-apex-dq-'));
    tempDirectories.push(projectRoot);

    const classPath = path.join(projectRoot, 'AccountQueryService.cls');
    await writeFile(
      classPath,
      `public class AccountQueryService {
  public void load() {
    Database.query('SELECT Id, External_Id__c FROM Account');
  }
}`
    );

    const component = await parseApexClassComponent(classPath, createContext([]));

    expect(component).to.exist;
    expect([...component!.dependencies]).to.include('CustomField:Account.External_Id__c');
    expect(component!.dependencyDetails).to.deep.include({
      nodeId: 'CustomField:Account.External_Id__c',
      kind: 'hard',
      source: 'parser',
      reason: 'Dynamic SOQL apex-string reference',
      confidence: 1,
    });
  });

  it('preserves declared Apex class dependencies when dynamic SOQL references are present', async () => {
    const projectRoot = await mkdtemp(path.join(os.tmpdir(), 'code-scanner-apex-dq-static-'));
    tempDirectories.push(projectRoot);

    const classPath = path.join(projectRoot, 'AccountQueryService.cls');
    await writeFile(
      classPath,
      `public class AccountQueryService {
  private Logger logger;
  public void load() {
    Database.query('SELECT Custom_Field__c FROM Account');
  }
}`
    );

    const component = await parseApexClassComponent(classPath, createContext([]));

    expect(component).to.exist;
    expect([...component!.dependencies]).to.include.members([
      'ApexClass:Logger',
      'CustomField:Account.Custom_Field__c',
    ]);
    expect(component!.dependencyDetails?.map((dependency) => dependency.nodeId)).to.include('ApexClass:Logger');
  });

  it('parses lwc bundles using metadata and code files together', async () => {
    const projectRoot = await mkdtemp(path.join(os.tmpdir(), 'code-scanner-lwc-'));
    tempDirectories.push(projectRoot);

    const lwcDir = path.join(projectRoot, 'accountCard');
    await mkdir(lwcDir, { recursive: true });
    await writeFile(
      path.join(lwcDir, 'accountCard.js'),
      `import { LightningElement } from 'lwc';
import loadName from '@salesforce/apex/AccountService.loadName';
import panel from 'c/sharedPanel';

export default class AccountCard extends LightningElement {
  connectedCallback() {
    void loadName();
    void panel;
  }
}`
    );
    await writeFile(
      path.join(lwcDir, 'accountCard.js-meta.xml'),
      `<?xml version="1.0" encoding="UTF-8"?>
<LightningComponentBundle xmlns="http://soap.sforce.com/2006/04/metadata">
  <apiVersion>61.0</apiVersion>
  <isExposed>true</isExposed>
</LightningComponentBundle>`
    );

    const component = await parseLwcComponent(lwcDir, createContext([]));

    expect(component).to.exist;
    expect(component).to.include({ name: 'accountCard', type: 'LightningComponentBundle' });
    expect([...component!.dependencies]).to.include.members([
      'ApexClass:AccountService',
      'LightningComponentBundle:sharedPanel',
    ]);
  });
});

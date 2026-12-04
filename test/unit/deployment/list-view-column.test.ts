import { expect } from 'chai';
import { describe, it } from 'mocha';
import { listViewColumnReference } from '../../../src/dependencies/list-view-column-reference.js';
import { SfTargetReferenceProvider } from '../../../src/deployment/sf-target-reference-provider.js';
import { createTargetListViewColumnObserver } from '../../../src/deployment/target-list-view-column-observer.js';
import type { TargetListView } from '../../../src/deployment/target-list-view-lookup.js';
import type { TargetObjectDescription } from '../../../src/deployment/target-object-schema.js';
import type { ReferenceEvidence } from '../../../src/types/reference-resolution.js';
import { buildExecutionProjection } from '../../../src/dependencies/reference-resolution.js';

describe('ListView column schema binding', () => {
  const ref = listViewColumnReference('Account.All', ['ACCOUNT.PHONE1'], 0);
  const evidence: ReferenceEvidence = {
    resolver: 'test',
    source: 'test',
    observedAt: '2026-12-04T12:00:00.000Z',
    apiVersion: '67.0',
    orgId: 'org',
    principal: 'user',
    completeness: 'positive-only',
  };
  const view: TargetListView = {
    fullName: 'Account.All',
    owner: 'Account',
    columns: ['ACCOUNT.PHONE1'],
    fields: ['Phone'],
  };
  const schema: TargetObjectDescription = { name: 'Account', fields: [{ name: 'Phone' }] };
  it('binds the observed column to its concrete schema prerequisite', async () => {
    const provider = new SfTargetReferenceProvider({
      connect: async () => ({
        identity: async () => ({ orgId: 'org', principal: 'user' }),
        describe: async () => ({ name: 'Account', fields: [{ name: 'Phone' }] }),
        listView: async () => ({
          fullName: 'Account.All',
          owner: 'Account',
          columns: ['ACCOUNT.PHONE1'],
          fields: ['Phone'],
        }),
        tabs: async () => [],
        matchingRules: async () => ({ records: [], done: true }),
      }),
    });
    const result = (await provider.resolve([ref], 'org', '67.0')).observations[0];
    expect(result.status).to.equal('target-present');
    expect(result.boundReferences).to.deep.equal(['CustomObject:Account', 'CustomField:Account.Phone']);
  });

  it('retains local schema edges and preserves the original source graph', async () => {
    const observation = await createTargetListViewColumnObserver(
      async () => schema,
      async () => view
    )(ref, evidence);
    const graph = new Map([
      ['ListView:Account.All', new Set([ref])],
      ['CustomField:Account.Phone', new Set<string>()],
    ]);
    const report = { target: { orgId: 'org', principal: 'user', apiVersion: '67.0' }, observations: [observation] };
    const result = buildExecutionProjection(graph, report, { target: report.target, now: evidence.observedAt });
    expect([...result.graph.get('ListView:Account.All')!]).to.deep.equal(['CustomField:Account.Phone']);
    expect([...graph.get('ListView:Account.All')!]).to.deep.equal([ref]);
  });

  const invalid: Array<[string, Partial<TargetListView>, Partial<TargetObjectDescription>]> = [
    ['wrong view', { fullName: 'Account.Other' }, {}],
    ['wrong owner', { owner: 'Lead' }, {}],
    ['changed columns', { columns: ['ACCOUNT.NAME'] }, {}],
    ['missing column path', { fields: [] }, {}],
    ['missing field', {}, { fields: [] }],
    ['wrong schema', {}, { name: 'Lead' }],
    ['expression instead of field', { fields: ['toLabel(Phone)'] }, {}],
  ];
  for (const [name, changedView, changedSchema] of invalid) {
    it(`does not resolve ${name}`, async () => {
      const result = await createTargetListViewColumnObserver(
        async () => ({ ...schema, ...changedSchema }),
        async () => ({ ...view, ...changedView })
      )(ref, evidence);
      expect(result.status).to.equal('target-unknown');
    });
  }

  it('keeps duplicate schema fields ambiguous', async () => {
    const result = await createTargetListViewColumnObserver(
      async () => ({ ...schema, fields: [{ name: 'Phone' }, { name: 'Phone' }] }),
      async () => view
    )(ref, evidence);
    expect(result.status).to.equal('ambiguous');
  });

  it('binds exact relationship paths and retains the lookup field', async () => {
    const schemas = new Map<string, TargetObjectDescription>([
      ['Account', { name: 'Account', fields: [{ name: 'OwnerId', relationshipName: 'Owner', referenceTo: ['User'] }] }],
      ['User', { name: 'User', fields: [{ name: 'Alias' }] }],
    ]);
    const result = await createTargetListViewColumnObserver(
      async (owner) => schemas.get(owner),
      async () => ({ ...view, fields: ['Owner.Alias'] })
    )(ref, evidence);
    expect(result.boundReferences).to.deep.equal([
      'CustomObject:Account',
      'CustomField:Account.OwnerId',
      'CustomObject:User',
      'CustomField:User.Alias',
    ]);
    schemas.get('Account')!.fields[0].referenceTo!.push('Group');
    const unresolved = await createTargetListViewColumnObserver(
      async (owner) => schemas.get(owner),
      async () => ({ ...view, fields: ['Owner.Alias'] })
    )(ref, evidence);
    expect(unresolved.status).to.equal('target-unknown');
  });

  it('retains compound parent fields and rejects missing parents', async () => {
    const fields = [{ name: 'BillingState', compoundFieldName: 'BillingAddress' }, { name: 'BillingAddress' }];
    const observe = createTargetListViewColumnObserver(
      async () => ({ ...schema, fields }),
      async () => ({ ...view, fields: ['BillingState'] })
    );
    expect((await observe(ref, evidence)).boundReferences).to.include('CustomField:Account.BillingAddress');
    fields.pop();
    expect((await observe(ref, evidence)).status).to.equal('target-unknown');
  });

  it('leaves unsupported reference syntax and missing transport unresolved', async () => {
    const observe = createTargetListViewColumnObserver(
      async () => schema,
      async () => view
    );
    const results = await Promise.all(
      ['ListViewField:Account:ACCOUNT.PHONE1', ref.replace('ACCOUNT.PHONE1', '%GG'), ref.replace(':0:', ':99:')].map(
        (reference) => observe(reference, evidence)
      )
    );
    expect(results.map((result) => result.status)).to.deep.equal([
      'target-unknown',
      'target-unknown',
      'target-unknown',
    ]);
    expect((await createTargetListViewColumnObserver(async () => schema)(ref, evidence)).status).to.equal(
      'target-unknown'
    );
  });
});

import { expect } from 'chai';
import { describe, it } from 'mocha';
import { createTargetListViewColumnObserver } from '../../../src/deployment/target-list-view-column-observer.js';
import { listViewColumnReference } from '../../../src/dependencies/list-view-column-reference.js';
import type { TargetObjectDescription } from '../../../src/deployment/target-object-schema.js';
import { buildExecutionProjection } from '../../../src/dependencies/reference-resolution.js';

describe('List view polymorphic owner display', () => {
  const reference = listViewColumnReference('Lead.ViewCustom2', ['CORE.USERS.ALIAS'], 0);
  const owner = {
    name: 'OwnerId',
    type: 'reference',
    relationshipName: 'Owner',
    referenceTo: ['Group', 'User'],
    namePointing: true,
  };
  const schemas = (): Map<string, TargetObjectDescription> =>
    new Map([
      ['Lead', { name: 'Lead', fields: [owner] }],
      ['Name', { name: 'Name', fields: [{ name: 'NameOrAlias', type: 'string' }] }],
      [
        'User',
        {
          name: 'User',
          fields: [
            { name: 'Alias', type: 'string' },
            { name: 'Name', type: 'string' },
          ],
        },
      ],
      ['Group', { name: 'Group', fields: [{ name: 'Name', type: 'string' }] }],
    ]);
  const observe = (schema = schemas(), path = 'Owner.NameOrAlias') =>
    createTargetListViewColumnObserver(
      async (name) => schema.get(name),
      async () => ({ fullName: 'Lead.ViewCustom2', owner: 'Lead', columns: ['CORE.USERS.ALIAS'], fields: [path] })
    )(reference, {
      resolver: 'test',
      source: 'test',
      observedAt: '2026-12-13T00:00:00Z',
      apiVersion: '67.0',
      orgId: 'org',
      principal: 'user',
      completeness: 'positive-only',
    });

  it('retains the owner lookup and concrete prerequisites of both owner types', async () => {
    const result = await observe();
    expect(result.status).to.equal('target-present');
    expect(result.boundReferences).to.have.members([
      'CustomObject:Lead',
      'CustomField:Lead.OwnerId',
      'CustomObject:User',
      'CustomField:User.Alias',
      'CustomField:User.Name',
      'CustomObject:Group',
      'CustomField:Group.Name',
    ]);
  });
  it('requires the platform field and every concrete schema field', async () => {
    for (const name of ['Name', 'User', 'Group']) {
      const schema = schemas();
      schema.get(name)!.fields = [];
      expect((await observe(schema)).status).to.equal('target-unknown');
    }
  });
  it('preserves local prerequisites from both owner branches in the execution graph', async () => {
    const observation = await observe();
    const prerequisites = ['CustomField:Lead.OwnerId', 'CustomField:User.Alias', 'CustomField:Group.Name'];
    const graph = new Map([
      ['ListView:Lead.ViewCustom2', new Set([reference])],
      ...prerequisites.map((key): [string, Set<string>] => [key, new Set<string>()]),
    ]);
    const target = { orgId: 'org', principal: 'user', apiVersion: '67.0' };
    const result = buildExecutionProjection(
      graph,
      { target, observations: [observation] },
      {
        target,
        now: '2026-12-13T00:00:00Z',
      }
    );
    expect([...result.graph.get('ListView:Lead.ViewCustom2')!]).to.have.members(prerequisites);
    expect([...graph.get('ListView:Lead.ViewCustom2')!]).to.deep.equal([reference]);
  });
  it('rejects unverified, duplicate or different owner targets', async () => {
    for (const changed of [
      { ...owner, namePointing: false },
      { ...owner, type: 'string' },
      { ...owner, referenceTo: ['User'] },
      { ...owner, referenceTo: ['User', 'User'] },
      { ...owner, referenceTo: ['User', 'Group', 'Account'] },
    ]) {
      const schema = schemas();
      schema.get('Lead')!.fields = [changed];
      expect((await observe(schema)).status).to.equal('target-unknown');
    }
  });
  it('does not generalize to arbitrary polymorphic fields or relationship paths', async () => {
    for (const path of ['Owner.Alias', 'Owner.Unknown', 'Who.NameOrAlias', 'Owner.NameOrAlias.Other'])
      expect((await observe(schemas(), path)).status).to.equal('target-unknown');
  });
  it('rejects duplicate schema fields and incorrect describe identity', async () => {
    for (const name of ['Lead', 'Name', 'User', 'Group']) {
      const schema = schemas();
      schema.get(name)!.fields.push(schema.get(name)!.fields[0]);
      expect((await observe(schema)).status).not.to.equal('target-present');
      const wrong = schemas();
      wrong.get(name)!.name = 'Other';
      expect((await observe(wrong)).status).to.equal('target-unknown');
    }
  });
});

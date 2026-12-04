import { expect } from 'chai';
import { describe, it } from 'mocha';
import { parseUiDefinition } from '../../../src/parsers/ui-definition-parser.js';
import { SfTargetReferenceProvider } from '../../../src/deployment/sf-target-reference-provider.js';
import type { TargetObjectDescription } from '../../../src/deployment/target-object-schema.js';

describe('Quick action parent relationship', () => {
  const ref = 'QuickActionParentField:Task:What';
  const field = { name: 'WhatId', relationshipName: 'What', referenceTo: ['Case', 'Account'] };
  const resolve = async (fields: TargetObjectDescription['fields'], reference = ref) => {
    const provider = new SfTargetReferenceProvider({
      connect: async () => ({
        identity: async () => ({ orgId: 'org', principal: 'user' }),
        describe: async () => ({ name: 'Task', fields }),
        tabs: async () => [],
        matchingRules: async () => ({ records: [], done: true }),
      }),
    });
    return (await provider.resolve([reference], 'org', '67.0')).observations[0];
  };
  it('preserves relationship context instead of inventing a field API name', () => {
    expect([
      ...parseUiDefinition(
        'QuickAction',
        'Case.LogACall',
        '<QuickAction><targetObject>Task</targetObject><targetParentField>What</targetParentField></QuickAction>'
      ),
    ]).to.have.members(['CustomObject:Case', 'CustomObject:Task', ref]);
  });
  it('binds an exact relationship name and retains its concrete field prerequisite', async () => {
    const result = await resolve([field]);
    expect(result.status).to.equal('target-present');
    expect(result.boundReferences).to.deep.equal(['CustomObject:Task', 'CustomField:Task.WhatId']);
  });
  it('does not widen generic field resolution to accept relationship aliases', async () => {
    expect((await resolve([field], 'CustomField:Task.What')).status).to.equal('target-unknown');
  });
  it('keeps ambiguous and unproven parent references unresolved', async () => {
    const results = await Promise.all([
      resolve([]),
      resolve([field, { ...field, name: 'OtherId' }]),
      resolve([{ name: 'What', referenceTo: [] }]),
    ]);
    expect(results.map((result) => result.status)).to.deep.equal(['target-unknown', 'ambiguous', 'target-unknown']);
  });
});

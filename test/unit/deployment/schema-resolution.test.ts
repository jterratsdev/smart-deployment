import { expect } from 'chai';
import { describe, it } from 'mocha';
import { bindReportFieldPath } from '../../../src/deployment/target-report-field-path.js';
import { bindReportTable } from '../../../src/deployment/target-report-relationship.js';
import { findJoinFields } from '../../../src/deployment/target-schema-relationships.js';
import type { TargetDescribe } from '../../../src/deployment/target-object-schema.js';

describe('Schema-driven relationships', () => {
  const schema =
    (fault = ''): TargetDescribe =>
    async (name) => {
      const edge = { relationshipName: 'Entries__r', childSObject: 'vendor__Entry__c', field: 'Ledger__c' };
      if (name === 'Ledger__c')
        return { name, fields: [], childRelationships: fault === 'duplicate' ? [edge, edge] : [edge] };
      if (name === 'vendor__Entry__c')
        return {
          name,
          fields: [
            {
              name: 'Ledger__c',
              relationshipName: 'Ledger__r',
              referenceTo: [fault === 'wrong' ? 'Other__c' : 'Ledger__c'],
            },
            { name: 'Recipient__c', relationshipName: 'Recipient__r', referenceTo: ['Person__c'] },
            { name: 'Total__c' },
          ],
        };
      if (name === 'Person__c') return { name, fields: [{ name: 'Code__c', nameField: true }] };
      return undefined;
    };
  it('follows described child and lookup names and retains the concrete source keys', async () => {
    const binding = await bindReportFieldPath('Ledger__c.Entries__r.Recipient__r.Name', 'Person__c.Name', schema());
    expect(binding.status).to.equal('target-present');
    if (binding.status === 'target-present')
      expect(binding.boundReferences).to.include.members([
        'CustomField:vendor__Entry__c.Ledger__c',
        'CustomField:vendor__Entry__c.Recipient__c',
        'CustomField:Person__c.Code__c',
      ]);
    const table = await bindReportTable('Ledger__c.Entries__r', schema());
    expect(table.status).to.equal('target-present');
  });
  it('binds child entity paths without a registry of object pairs', async () => {
    const lookup: TargetDescribe = async (name) =>
      name === 'Depot'
        ? {
            name,
            fields: [],
            childRelationships: [{ relationshipName: 'StockMovements', childSObject: 'Movement', field: 'DepotId' }],
          }
        : {
            name,
            fields: [{ name: 'DepotId', relationshipName: 'Depot', referenceTo: ['Depot'] }, { name: 'Quantity' }],
          };
    expect((await bindReportFieldPath('Depot.Movement.Quantity', 'Movement.Quantity', lookup)).status).to.equal(
      'target-present'
    );
  });
  it('requires a unique inverse edge and matching target', async () => {
    await Promise.all(
      ['duplicate', 'wrong'].map(async (fault) => {
        const status = fault === 'duplicate' ? 'ambiguous' : 'target-unknown';
        expect(
          (await bindReportFieldPath('Ledger__c.Entries__r.Total__c', 'vendor__Entry__c.Total__c', schema(fault)))
            .status
        ).to.equal(status);
        expect((await bindReportTable('Ledger__c.Entries__r', schema(fault))).status).to.equal(status);
      })
    );
  });
  it('requires a unique matching target for a lookup without a relationship name', async () => {
    const link = { name: 'VisitorId', referenceTo: ['Visitor'] };
    const lookup: TargetDescribe = async (name) => ({
      name,
      fields: name === 'Schedule' ? [link] : [{ name: 'Name' }],
    });
    expect((await bindReportFieldPath('Schedule.Visitor.Name', 'Visitor.Name', lookup)).status).to.equal(
      'target-present'
    );
    expect(findJoinFields({ name: 'Schedule', fields: [link] }, 'Visitor')).to.deep.equal([link]);
    expect(findJoinFields({ name: 'Schedule', fields: [{ ...link, referenceTo: ['Other'] }] }, 'Visitor')).to.be.empty;
    expect(findJoinFields({ name: 'Schedule', fields: [{ ...link, referenceTo: ['Visitor', 'Other'] }] }, 'Visitor')).to
      .be.empty;
  });
});

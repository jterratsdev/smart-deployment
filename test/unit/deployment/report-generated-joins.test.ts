import { expect } from 'chai';
import { describe, it } from 'mocha';
import { createTargetReportSchemaObserver } from '../../../src/deployment/target-report-schema-observer.js';
import type { ReferenceEvidence } from '../../../src/types/reference-resolution.js';

const evidence: ReferenceEvidence = {
  orgId: '00D123',
  principal: '005123',
  apiVersion: '67.0',
  resolver: 'test',
  source: 'test',
  observedAt: '2026-12-03T00:00:00.000Z',
  completeness: 'positive-only',
};

describe('Generated report lookup joins', () => {
  it('proves the root, exact lookup field and destination, retaining each local prerequisite', async () => {
    await Promise.all(
      ['valid', 'polymorphic', 'duplicate', 'missing-target', 'wrong-column'].map(async (mode) => {
        const observer = createTargetReportSchemaObserver(
          async (name) => ({
            attributes: { reportType: name },
            reportMetadata: { reportType: { type: name } },
            reportTypeMetadata: {
              objectRelationships: [{ primaryEntityField: 'CUST_ID' }],
              categories: [
                {
                  columns: {
                    CUST_ID: { entityColumnName: 'Property__c.Id', fullyQualifiedName: 'Property__c.Id' },
                    FK_NAME: {
                      entityColumnName: mode === 'wrong-column' ? 'Other__c.Name' : 'Property__c.Broker__c.Name',
                      fullyQualifiedName: 'Property__c.Broker__c.Name',
                    },
                  },
                },
              ],
            },
          }),
          async (name) => {
            if (mode === 'missing-target' && name === 'Broker__c') return undefined;
            const link = {
              name: 'Broker__c',
              relationshipName: 'Broker__r',
              referenceTo: mode === 'polymorphic' ? ['Broker__c', 'User'] : ['Broker__c'],
            };
            return {
              name,
              fields:
                name === 'Property__c'
                  ? [{ name: 'Id' }, link, ...(mode === 'duplicate' ? [link] : [])]
                  : [{ name: 'Id' }, { name: 'Name' }],
            };
          }
        );
        const type = encodeURIComponent('CustomEntity$Property__c@Property__c.Broker__c');
        const schema = await observer(`ReportSchema:${type}`, evidence);
        const column = await observer(`ReportColumn:${type}:FK_NAME`, evidence);
        expect(schema.status, mode).to.equal(
          ['valid', 'wrong-column'].includes(mode)
            ? 'target-present'
            : mode === 'duplicate'
            ? 'ambiguous'
            : 'target-unknown'
        );
        expect(column.status, mode).to.equal(
          mode === 'valid' ? 'target-present' : mode === 'duplicate' ? 'ambiguous' : 'target-unknown'
        );
        if (mode === 'valid')
          expect(column.boundReferences).to.have.members([
            'CustomObject:Property__c',
            'CustomField:Property__c.Id',
            'CustomField:Property__c.Broker__c',
            'CustomObject:Broker__c',
            'CustomField:Broker__c.Id',
            'CustomField:Broker__c.Name',
          ]);
      })
    );
  });
});

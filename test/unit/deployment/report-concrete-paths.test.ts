import { expect } from 'chai';
import { describe, it } from 'mocha';
import { bindReportFieldPath } from '../../../src/deployment/target-report-field-path.js';
import type { TargetDescribe } from '../../../src/deployment/target-object-schema.js';

describe('Analytics concrete child and activity paths', () => {
  const schema =
    (mode = 'valid'): TargetDescribe =>
    async (name) => {
      if (name === 'Campaign') {
        const child = {
          childSObject: 'CampaignMember',
          relationshipName: mode === 'alias' ? 'Wrong' : 'CampaignMembers',
          field: 'CampaignId',
        };
        return { name, fields: [], childRelationships: mode === 'duplicate' ? [child, child] : [child] };
      }
      if (name === 'CampaignMember')
        return {
          name,
          fields: [
            {
              name: 'CampaignId',
              relationshipName: 'Campaign',
              referenceTo: [mode === 'wrong' ? 'Other' : 'Campaign'],
            },
            { name: 'LeadId', relationshipName: 'Lead', referenceTo: ['Lead'] },
            { name: 'Status' },
          ],
        };
      if (name === 'Lead') return { name, fields: [{ name: 'Company' }] };
      if (name === 'User') return { name, fields: [{ name: 'Name' }] };
      if (name === 'Task' || name === 'Event')
        return {
          name,
          fields:
            mode === 'partial' && name === 'Task'
              ? []
              : [
                  { name: 'CreatedById', relationshipName: 'CreatedBy', referenceTo: ['User'] },
                  { name: 'CreatedDate' },
                  { name: 'Score__c' },
                ],
        };
      return undefined;
    };
  it('retains child foreign keys, lookup and terminal fields', async () => {
    const result = await bindReportFieldPath('Campaign.CampaignMember.Lead.Company', 'Lead.Company', schema());
    expect(result.status).to.equal('target-present');
    if (result.status === 'target-present')
      expect(result.boundReferences).to.include.members([
        'CustomObject:Campaign',
        'CustomField:CampaignMember.CampaignId',
        'CustomField:CampaignMember.LeadId',
        'CustomField:Lead.Company',
      ]);
    expect(
      (await bindReportFieldPath('Campaign.CampaignMember.Status', 'CampaignMember.Status', schema())).status
    ).to.equal('target-present');
  });
  it('does not infer a join from a similar object name', async () => {
    await Promise.all(
      ['alias', 'duplicate', 'wrong'].map(async (mode) =>
        expect(
          (
            await bindReportFieldPath('Campaign.CampaignMember.Lead.Company', 'Lead.Company', schema(mode))
          ).status
        ).not.to.equal('target-present')
      )
    );
    expect(
      (await bindReportFieldPath('Campaign.CampaignMember.Lead.Company', 'Contact.Company', schema())).status
    ).to.equal('target-unknown');
  });
  for (const [path, entity, key] of [
    ['CreatedBy.Name', 'User.Name', 'CreatedById'],
    ['CreatedDate', 'Activity.CreatedDate', 'CreatedDate'],
    ['Score__c', 'Activity.Score__c', 'Score__c'],
  ]) {
    it('requires both concrete owners for ' + path, async () => {
      const result = await bindReportFieldPath('Activity.' + path, entity, schema());
      expect(result.status).to.equal('target-present');
      if (result.status === 'target-present')
        expect(result.boundReferences).to.include.members([
          'CustomField:Activity.' + key,
          'CustomField:Task.' + key,
          'CustomField:Event.' + key,
        ]);
      expect((await bindReportFieldPath('Activity.' + path, entity, schema('partial'))).status).to.equal(
        'target-unknown'
      );
    });
  }
});

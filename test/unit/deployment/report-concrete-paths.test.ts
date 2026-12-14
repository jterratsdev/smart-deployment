import { expect } from 'chai';
import { describe, it } from 'mocha';
import { bindReportFieldPath } from '../../../src/deployment/target-report-field-path.js';
import type { TargetDescribe } from '../../../src/deployment/target-object-schema.js';

describe('Analytics concrete child and activity paths', () => {
  const ownerSchema =
    (mode = 'valid'): TargetDescribe =>
    async (name) => {
      if (name === 'User')
        return {
          name,
          fields: [
            { name: 'Name' },
            { name: 'Alias' },
            { name: 'UserRoleId', relationshipName: 'UserRole', referenceTo: ['UserRole'] },
          ],
        };
      if (name === 'UserRole')
        return { name, fields: mode === 'missing' ? [] : [{ name: 'Name' }, { name: 'RollupDescription' }] };
      if (name === 'Group' || name === 'Calendar' || name === 'Contact') return { name, fields: [{ name: 'Name' }] };
      if (name === 'Opportunity')
        return { name, fields: [{ name: 'ContactId', referenceTo: mode === 'wrong' ? ['Lead'] : ['Contact'] }] };
      return {
        name,
        fields: [
          {
            name: 'OwnerId',
            relationshipName: 'Owner',
            referenceTo: ['User', mode === 'wrong' ? 'Other' : name === 'Event' ? 'Calendar' : 'Group'],
          },
        ],
      };
    };
  for (const [path, entity, field] of [
    ['Lead.Owner.UserRole.Name', 'UserRole.Name', 'User.UserRoleId'],
    ['Building__c.Owner.UserRole.RollupDescription', 'UserRole.RollupDescription', 'UserRole.RollupDescription'],
    ['Activity.Owner.UserRole.Name', 'UserRole.Name', 'Event.OwnerId'],
    ['Activity.Owner.Alias', 'Owner.Alias', 'Task.OwnerId'],
    ['Building__c.Owner.Alias', 'Owner.Alias', 'User.Alias'],
    ['Opportunity.Contact.Name', 'Contact.Name', 'Opportunity.ContactId'],
  ]) {
    it('verifies concrete lookup targets for ' + path, async () => {
      const result = await bindReportFieldPath(path, entity, ownerSchema());
      expect(result.status).to.equal('target-present');
      if (result.status === 'target-present') expect(result.boundReferences).to.include('CustomField:' + field);
      expect((await bindReportFieldPath(path, entity, ownerSchema('wrong'))).status).to.equal('target-unknown');
      if (path.includes('UserRole'))
        expect((await bindReportFieldPath(path, entity, ownerSchema('missing'))).status).to.equal('target-unknown');
    });
  }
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
      ['duplicate', 'wrong'].map(async (mode) =>
        expect(
          (
            await bindReportFieldPath('Campaign.CampaignMember.Lead.Company', 'Lead.Company', schema(mode))
          ).status
        ).not.to.equal('target-present')
      )
    );
    expect(
      (await bindReportFieldPath('Campaign.CampaignMembers.Lead.Company', 'Lead.Company', schema('alias'))).status
    ).to.equal('target-unknown');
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

import type { TargetDescribe, TargetObjectDescription } from './target-object-schema.js';
import type { TargetReportDescription } from './target-report-projection.js';
import type { ReportFieldBinding } from './target-report-field-path.js';

/** Primary partner is an OpportunityPartner selection, not Opportunity.PartnerAccountId. */
export async function bindReportPrimaryPartner(
  opportunity: TargetObjectDescription,
  prefix: string,
  report: TargetReportDescription,
  describe: TargetDescribe
): Promise<ReportFieldBinding> {
  const unknown: ReportFieldBinding = { status: 'target-unknown' };
  if (opportunity.name !== 'Opportunity') return unknown;
  const identity = `${prefix}.PrimaryPartnerAccount.Name`;
  const columns = report.reportTypeMetadata.categories.flatMap((category) =>
    Object.entries(category.columns).filter(([key]) => key === identity)
  );
  if (columns.length !== 1) return { status: columns.length > 1 ? 'ambiguous' : 'target-unknown' };
  const column = columns[0][1];
  if (!isPrimaryPartnerColumn(column, identity)) return unknown;
  const edges =
    opportunity.childRelationships?.filter(
      (edge) => edge.childSObject === 'OpportunityPartner' && edge.field === 'OpportunityId'
    ) ?? [];
  if (edges.length !== 1) return { status: edges.length > 1 ? 'ambiguous' : 'target-unknown' };
  const [partner, account] = await Promise.all([describe('OpportunityPartner'), describe('Account')]);
  if (partner?.name !== 'OpportunityPartner' || account?.name !== 'Account') return unknown;
  const keys = ['OpportunityId', 'AccountToId', 'IsPrimary'].map((name) =>
    partner.fields.filter((field) => field.name === name)
  );
  const names = account.fields.filter((field) => field.name === 'Name' && field.nameField === true);
  const counts = [...keys.map((fields) => fields.length), names.length];
  if (counts.some((count) => count > 1)) return { status: 'ambiguous' };
  if (counts.some((count) => count !== 1)) return unknown;
  if (
    keys[0][0].referenceTo?.length !== 1 ||
    keys[0][0].referenceTo[0] !== 'Opportunity' ||
    keys[1][0].referenceTo?.length !== 1 ||
    keys[1][0].referenceTo[0] !== 'Account'
  )
    return unknown;
  return {
    status: 'target-present',
    owners: ['Opportunity', 'OpportunityPartner', 'Account'],
    boundReferences: [
      'CustomObject:OpportunityPartner',
      'CustomObject:Account',
      'CustomField:Account.Name',
      'CustomField:Opportunity.PrimaryPartnerAccount',
      'CustomField:Opportunity.PrimaryPartnerAccountId',
      ...keys.map(([field]) => `CustomField:OpportunityPartner.${field.name}`),
    ],
  };
}

function isPrimaryPartnerColumn(
  column: TargetReportDescription['reportTypeMetadata']['categories'][number]['columns'][string],
  identity: string
): boolean {
  return !(
    column.fullyQualifiedName !== identity ||
    column.entityColumnName !== 'Account.Name' ||
    column.lookupParentEntity !== 'Account' ||
    column.isCustom !== false ||
    column.isLookup !== true ||
    column.dataType !== 'string'
  );
}

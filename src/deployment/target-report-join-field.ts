import type { TargetObjectDescription } from './target-object-schema.js';

// Analytics names this join User, while Data API exposes UserId without a relationshipName.
const REPORT_JOIN_FIELDS = new Map([['LoginHistory:User', 'UserId']]);

export function findReportJoinFields(
  schema: TargetObjectDescription,
  foreignKey: string
): TargetObjectDescription['fields'] {
  const exact = schema.fields.filter((field) => field.name === foreignKey || field.relationshipName === foreignKey);
  if (exact.length) return exact;
  const alias = REPORT_JOIN_FIELDS.get(`${schema.name}:${foreignKey}`);
  return alias ? schema.fields.filter((field) => field.name === alias) : [];
}

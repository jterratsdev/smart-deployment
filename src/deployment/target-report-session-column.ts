import type { TargetDescribe, TargetObjectDescription } from './target-object-schema.js';
import { bindReportFieldPath, type ReportFieldBinding } from './target-report-field-path.js';
import { bindReportChild } from './target-report-relationship.js';

/** Analytics flattens bot definition and session metric fields onto the session report root. */
export async function bindReportSessionColumn(
  root: TargetObjectDescription,
  field: string,
  entityColumn: string,
  describe: TargetDescribe
): Promise<ReportFieldBinding> {
  if (root.name !== 'ConversationDefinitionSession') return { status: 'target-unknown' };
  if (field === 'MasterLabel' && entityColumn === 'BotDefinition.MasterLabel')
    return bindReportFieldPath(`${root.name}.ConversationDefinition.BotDefinition.MasterLabel`, entityColumn, describe);
  if (entityColumn !== `ConvDefSessionMetric.${field}`) return { status: 'target-unknown' };
  const child = await bindReportChild(root, 'ConvDefSessionMetrics', describe, {
    childObject: 'ConvDefSessionMetric',
    foreignKey: 'ParentId',
  });
  if (child.status !== 'target-present') return child;
  const terminal = await bindReportFieldPath(entityColumn, entityColumn, describe);
  if (terminal.status !== 'target-present') return terminal;
  return {
    status: 'target-present',
    owners: [...new Set([...child.owners, ...terminal.owners])],
    boundReferences: [...new Set([...child.boundReferences, ...terminal.boundReferences])],
  };
}

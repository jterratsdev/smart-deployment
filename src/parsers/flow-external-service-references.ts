import type { FlowActionCall } from '../types/salesforce/flow/actions.js';
import type { FlowDependency } from './flow-parser.js';

type ActionIdentity = Pick<FlowActionCall, 'actionType' | 'actionName'>;

export function extractExternalServiceReferences(
  actionCalls: ActionIdentity | ActionIdentity[] | null | undefined
): FlowDependency[] {
  const actions = Array.isArray(actionCalls) ? actionCalls : actionCalls ? [actionCalls] : [];
  const references = new Map<string, FlowDependency>();
  for (const action of actions) {
    if (action.actionType !== 'externalService') continue;
    if (typeof action.actionName !== 'string' || !action.actionName.trim()) {
      throw new Error('External service action requires an actionName.');
    }
    const name = action.actionName.trim();
    const registration = /^([A-Za-z]\w*)\.[A-Za-z]\w*$/.exec(name)?.[1];
    references.set(name, {
      type: 'external_service_action',
      name,
      ...(registration ? { reference: registration } : {}),
    });
  }
  return [...references.values()];
}

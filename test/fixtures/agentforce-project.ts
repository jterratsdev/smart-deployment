/** Synthetic parser fixtures only; these do not certify org deployability or API support. */
export const AGENTFORCE_FIXTURE_API_VERSIONS = ['66.0', '67.0', '68.0'] as const;
export type AgentforceFixtureApiVersion = (typeof AGENTFORCE_FIXTURE_API_VERSIONS)[number];

export function agentforceProjectFiles(apiVersion: AgentforceFixtureApiVersion): Readonly<Record<string, string>> {
  const root = 'force-app/main/default';
  return {
    'sfdx-project.json': JSON.stringify({
      packageDirectories: [{ path: 'force-app', default: true }],
      sourceApiVersion: apiVersion,
    }),
    [`${root}/classes/SupportAction.cls`]:
      'public class SupportAction { @InvocableMethod public static List<String> invoke(List<String> requests) { return requests; } }',
    [`${root}/classes/SupportAction.cls-meta.xml`]: `<ApexClass xmlns="http://soap.sforce.com/2006/04/metadata"><apiVersion>${apiVersion}</apiVersion><status>Active</status></ApexClass>`,
    [`${root}/flows/SupportFlow.flow-meta.xml`]: `<Flow xmlns="http://soap.sforce.com/2006/04/metadata"><apiVersion>${apiVersion}</apiVersion><status>Active</status><actionCalls><name>InvokeSupport</name><actionName>SupportAction</actionName><actionType>apex</actionType></actionCalls></Flow>`,
    [`${root}/genaiPromptTemplates/SupportPrompt.genAiPromptTemplate-meta.xml`]:
      '<GenAiPromptTemplate xmlns="http://soap.sforce.com/2006/04/metadata"><developerName>SupportPrompt</developerName><masterLabel>Support Prompt</masterLabel><templateVersions><content>Summarize this support request.</content></templateVersions></GenAiPromptTemplate>',
    [`${root}/aiAuthoringBundles/SupportAgent/SupportAgent.agent`]:
      'target: apex://SupportAction\ntarget: flow://SupportFlow\ntarget: promptTemplate://SupportPrompt\ntarget: agent://ExternalSpecialist',
  };
}

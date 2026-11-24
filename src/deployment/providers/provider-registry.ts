import { CoreMetadataProvider } from './core-metadata-provider.js';
import { AgentforcePublishProvider } from './agentforce-publish-provider.js';
import { AgentforceActivationProvider } from './agentforce-activation-provider.js';
import { AiEvaluationProvider } from './ai-evaluation-provider.js';
import { CommunityPublishProvider } from './community-publish-provider.js';
import { OmniStudioVlocityProvider } from './omnistudio-provider.js';
import type { SpecialDeploymentProvider } from './provider-contract.js';

export function createSpecialDeploymentProviders(): readonly SpecialDeploymentProvider[] {
  return [
    new CoreMetadataProvider(),
    new AgentforcePublishProvider(),
    new AgentforceActivationProvider(),
    new AiEvaluationProvider(),
    new CommunityPublishProvider(),
    new OmniStudioVlocityProvider(),
  ];
}

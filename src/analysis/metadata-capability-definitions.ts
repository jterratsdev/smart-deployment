import { DEPLOYMENT_ORDER } from '../constants/deployment-order.js';
import type {
  MetadataCapabilities,
  MetadataCapabilityDefinition,
  MetadataCapabilityEvidence,
  MetadataCapabilityEvidenceSource,
  MetadataCanonicalOwner,
  MetadataDeploymentChannel,
} from '../types/metadata-capability.js';

const API_67 = '67.0';
const REPOSITORY_SOURCE_ID = 'smart-deployment-repository';
const RESEARCH_SOURCE_ID = 'metadata-catalog-research';
const REPOSITORY_SOURCE: MetadataCapabilityEvidenceSource = {
  id: REPOSITORY_SOURCE_ID,
  kind: 'repository',
  locator: 'smart-deployment source and focused tests',
};
const RESEARCH_SOURCE: MetadataCapabilityEvidenceSource = {
  id: RESEARCH_SOURCE_ID,
  kind: 'repository',
  locator: 'docs/research/metadata-catalog',
  retrievedAt: '2026-07-23',
};
const SALESFORCE_COVERAGE_SOURCE: MetadataCapabilityEvidenceSource = {
  id: 'salesforce-metadata-coverage-67',
  kind: 'vendor-documentation',
  locator: 'https://developer.salesforce.com/docs/success/metadata-coverage-report/references/coverage-report/v67.0',
  retrievedAt: '2026-07-23',
};

const LEGACY_SCANNER_TYPES = [
  'ApexClass',
  'ApexTrigger',
  'AuraDefinitionBundle',
  'Bot',
  'BrandingSet',
  'CustomSite',
  'DigitalExperienceBundle',
  'EmailTemplate',
  'EmbeddedServiceConfig',
  'FlexiPage',
  'Layout',
  'LightningComponentBundle',
  'Network',
  'Profile',
  'Queue',
  'StandardValueSet',
  'QuickAction',
  'CustomTab',
  'RecordType',
  'BusinessProcess',
  'WebLink',
] as const;

const P0_DEFINITIONS: readonly MetadataCapabilityDefinition[] = [
  metadataDefinition('ExternalServiceRegistration', 'ExternalServiceRegistration', 'C1', '39.0', {
    discovery: proven('Inventories canonical registration files by exact metadata identity.'),
    parsing: partial(
      'Validates XML envelope, label, status and named credential identities; preserves schema and operations for native validation.'
    ),
    dependencies: partial(
      'Retains both declared credential names. ID bindings, catalog assets and unsupported providers fail closed. Registration does not prove action availability.'
    ),
    ordering: partial(
      'Credential prerequisites precede registrations and local Flow consumers retain registration edges.'
    ),
    lifecycle: notApplicable('Does not rewrite activation, schemas, credentials or runtime versions.'),
    fixtures: proven(
      'Scanner tests cover manifests, unchanged source, credential references, ignores and unsupported bindings.'
    ),
  }),
  metadataDefinition('ListView', 'ListView', 'C1', '61.0', {
    discovery: proven('Inventories object-qualified decomposed list views, including standard-object views.'),
    parsing: partial(
      'Checks identity and required envelope; filter operators and runtime visibility remain native-validated.'
    ),
    dependencies: partial(
      'Preserves objects, custom fields, queues and principals. Columns and simple scalar filters bind via exact native identity, configuration digest and schema paths; ambiguous predicates, transformed values and unsupported sharing identities remain unresolved.'
    ),
    ordering: partial(
      'Hard edges preserve declared prerequisites; unresolved display aliases block dependent views and pages.'
    ),
    lifecycle: notApplicable('Preserves retrieved filters, sharing and queue configuration without rewriting.'),
    fixtures: proven(
      'Tests cover manifests, aliases, principals, ignores, native identity, configuration drift, column-count mismatches, predicate ambiguity, unsupported value conversions, schema and retained local prerequisites.'
    ),
  }),
  ...(['KeywordList', 'UserCriteria', 'ModerationRule'] as const).map((type) =>
    metadataDefinition(type, type, 'C1', '61.0', {
      discovery: proven('Inventories exact site-qualified moderation and userCriteria source identities.'),
      parsing: partial(
        'Validates root, label and rule reference shapes; moderation selectors, limits and keyword content remain target-validated.'
      ),
      dependencies: partial(
        'Preserves Network ownership, Profile criteria and exact KeywordList/UserCriteria references. Moderation-specific selectors are not ordinary API fields.'
      ),
      ordering: partial(
        'Hard prerequisite edges preserve local ownership and criteria ordering; runtime moderation behavior remains target-validated.'
      ),
      lifecycle: notApplicable(
        'Preserves original active flags, moderation actions, keywords and member criteria without rewriting.'
      ),
      fixtures: proven(
        'Scanner tests cover qualified identities, reference edges, manifests, inactive rules, malformed definitions and ignores.'
      ),
    })
  ),
  ...['DigitalExperienceBundle', 'DigitalExperience', 'DigitalExperienceConfig'].map((type) =>
    metadataDefinition(type, type, 'C1', '61.0', {
      discovery: proven('Native workspace and individual content descriptors are inventoried separately.'),
      parsing: partial(
        'Descriptor identities, workspace labels and config space are validated; component-specific content remains guarded.'
      ),
      dependencies: partial(
        'Content and config retain workspace edges; unverified workspace, content and site configuration blocks execution.'
      ),
      ordering: proven('Workspace dependencies preserve prerequisite ordering regardless of type priority.'),
      lifecycle: partial('Inventory does not prove site readiness or publication.'),
      fixtures: proven(
        'Tests cover native identities, source selection, rollback boundaries, descriptor mismatch and partial ignores.'
      ),
    })
  ),
  metadataDefinition('Document', 'Document', 'C1', '61.0', {
    discovery: proven(
      'Folder-qualified document descriptors and uniquely matched content files are inventoried together.'
    ),
    parsing: partial('Public and internal-use flags are validated; source document contents and labels are preserved.'),
    dependencies: proven('Documents retain exact DocumentFolder prerequisites.'),
    ordering: proven('Folder edges require local folders before documents.'),
    lifecycle: notApplicable(),
    fixtures: proven('Document tests cover native manifest names, source pairing, conflicting flags and orphan files.'),
  }),
  metadataDefinition('DocumentFolder', 'DocumentFolder', 'C1', '61.0', {
    discovery: partial(
      'Top-level DocumentFolder descriptors are inventoried; nested folders are explicitly unsupported.'
    ),
    parsing: partial('Labels and access flags are validated without changing source permissions.'),
    dependencies: partial('Explicit sharing and Shared access retain unresolved DocumentFolderSharing guards.'),
    ordering: proven(
      'Documents depend on their folder definitions; manifests serialize folder members under Document.'
    ),
    lifecycle: notApplicable(),
    fixtures: proven('Folder scanner tests cover public inventory, native manifests and unresolved sharing.'),
  }),
  metadataDefinition('ContentAsset', 'ContentAsset', 'C1', '61.0', {
    discovery: proven(
      'Content asset binaries and XML descriptors are inventoried as one component; missing companions are errors.'
    ),
    parsing: partial(
      'Single Original versions, labels, language and access flags are validated; version archives are unsupported.'
    ),
    dependencies: partial(
      'Network identities retain local prerequisites. The built-in asset library resolves through exact target DeveloperName and ID; other named links remain unresolved.'
    ),
    ordering: partial(
      'Unverified ContentAssetLink references block placement; inventory does not prove target sharing readiness.'
    ),
    lifecycle: partial(
      'Source visibility and sharing configuration are preserved; target permissions are not inferred.'
    ),
    fixtures: proven(
      'Asset tests cover manifests, binary source selection, link dependencies and incomplete or ignored pairs.'
    ),
  }),
  metadataDefinition('RemoteSiteSetting', 'RemoteSiteSetting', 'C1', '61.0', {
    discovery: proven('Source remoteSiteSettings definitions are inventoried by exact file identity.'),
    parsing: proven(
      'Single XML root, activation and protocol flags and HTTP/HTTPS URL are validated without rewriting source.'
    ),
    dependencies: notApplicable('Remote site definitions reference endpoint URLs rather than deployable metadata.'),
    ordering: partial(
      'Uses the security foundation priority; endpoint availability and callout dependencies are not inferred.'
    ),
    lifecycle: notApplicable('Activation and protocol-security configuration are preserved from source.'),
    fixtures: proven(
      'Remote site scanner tests cover active and inactive settings, manifests, invalid definitions and ignores.'
    ),
  }),
  ...(['CorsWhitelistOrigin', 'CspTrustedSite'] as const).map((type) =>
    metadataDefinition(type, type, 'C1', '61.0', {
      discovery: proven('Source CORS and CSP definitions are inventoried by exact file identity.'),
      parsing: partial(
        'Validates a single XML root, required origin text and CSP boolean flags; vendor URL syntax and directive semantics remain target-validated.'
      ),
      dependencies: notApplicable('Origin patterns reference external endpoints rather than deployable metadata.'),
      ordering: partial(
        'Uses security foundation priority; network reachability and runtime permissions are not inferred.'
      ),
      lifecycle: notApplicable(
        'Original origins, activation flags, contexts and directives are preserved without rewriting.'
      ),
      fixtures: proven(
        'Scanner tests cover wildcard and extension origins, inactive CSP, exact manifests, malformed roots and ignores.'
      ),
    })
  ),
  metadataDefinition('GlobalValueSet', 'GlobalValueSet', 'C1', '61.0', {
    discovery: proven('Source globalValueSets definitions are discovered with exact file identities.'),
    parsing: partial(
      'Required label, sort flag and custom value identities are validated; all source values are preserved.'
    ),
    dependencies: notApplicable('Global value set definitions contain values rather than external references.'),
    ordering: proven('Decomposed CustomField valueSetName references constrain fields after their global value sets.'),
    lifecycle: partial(
      'Source values are preserved; target value migration and inactivation effects are not inferred.'
    ),
    fixtures: proven(
      'Global value set scanner fixtures cover inventory, manifest members, field prerequisites and invalid references.'
    ),
  }),
  metadataDefinition('Group', 'Group', 'C1', '61.0', {
    discovery: proven('policy-metadata-scanner.ts discovers public group definitions.'),
    parsing: proven('Group label, optional fullName and hierarchy flag are validated; source values are preserved.'),
    dependencies: notApplicable(
      'Group metadata has no member assignments; runtime memberships are outside metadata inventory.'
    ),
    ordering: proven('Group uses its declared metadata deployment priority.'),
    lifecycle: notApplicable(),
    fixtures: proven('Policy parser and security group scanner fixtures cover definitions and manifests.'),
  }),
  metadataDefinition('PermissionSetGroup', 'PermissionSetGroup', 'C1', '61.0', {
    discovery: proven('policy-metadata-scanner.ts discovers permission set group definitions.'),
    parsing: proven('Label, optional identity, activation flag, status and permission set references are validated.'),
    dependencies: proven('PermissionSet and MutingPermissionSet references are retained without changing assignments.'),
    ordering: proven('Member permission sets constrain placement before the group.'),
    lifecycle: partial('Source status is retained; target recalculation readiness is not inferred.'),
    fixtures: proven('Policy parser and security group scanner fixtures cover member references and malformed source.'),
  }),
  metadataDefinition('ExperienceBundle', 'ExperienceBundle', 'C1', '61.0', {
    discovery: proven('experience-bundle-scanner.ts discovers descriptors and complete resource directories.'),
    parsing: partial(
      'Descriptor identity, JSON components and internal links are parsed; component attributes remain uninterpreted.'
    ),
    dependencies: partial(
      'Component descriptors, site context and configuration remain explicit unresolved prerequisites.'
    ),
    ordering: partial(
      'Unverified site context and configuration block execution; inventory is not deployment readiness.'
    ),
    lifecycle: notApplicable(),
    fixtures: proven(
      'Experience bundle fixtures cover manifests, missing companions, invalid links and partial ignores.'
    ),
  }),
  metadataDefinition('TopicsForObjects', 'TopicsForObjects', 'C1', '61.0', {
    discovery: proven('policy-metadata-scanner.ts discovers object topic settings.'),
    parsing: proven('Source identity, entityApiName and enableTopics are validated; configuration is preserved.'),
    dependencies: proven(
      'The configured object is retained as an explicit prerequisite, including disabled topic settings.'
    ),
    ordering: proven('Object dependencies constrain placement after local object definitions.'),
    lifecycle: notApplicable(),
    fixtures: proven(
      'Policy parser and scanner tests cover object identity, boolean values, ignored and malformed source.'
    ),
  }),
  metadataDefinition('Dashboard', 'Dashboard', 'C1', '61.0', {
    discovery: proven('dashboard-scanner.ts discovers folder-qualified dashboard definitions.'),
    parsing: partial('Classic and grid report components retain explicit columns, users and navigation URLs.'),
    dependencies: partial(
      'Report and folder edges are retained. Exact active deployment users and columns bound through exact saved report identity and verified schema fields resolve. Other users, formulas, buckets and navigation remain unresolved.'
    ),
    ordering: partial(
      'Local report and folder prerequisites constrain placement; unresolved references block execution.'
    ),
    lifecycle: notApplicable(),
    fixtures: proven('Dashboard inventory tests cover identities, prerequisites, ignores and malformed source.'),
  }),
  metadataDefinition('DashboardFolder', 'DashboardFolder', 'C1', '61.0', {
    discovery: proven('dashboard-scanner.ts discovers explicit dashboard folder descriptors.'),
    parsing: partial('Parent folders and explicit sharing principals are retained.'),
    dependencies: partial(
      'Parent folder edges are retained; exact active User principals resolve from target lookup. Other sharing principal types remain unresolved.'
    ),
    ordering: partial('Parent folders constrain placement; sharing readiness remains unresolved.'),
    lifecycle: notApplicable(),
    fixtures: proven('Dashboard inventory tests cover nested folders and principal references.'),
  }),
  metadataDefinition('Report', 'Report', 'C1', '61.0', {
    discovery: proven('report-scanner.ts discovers folder-qualified report definitions.'),
    parsing: partial(
      'Report schemas, columns and formulas are retained; arithmetic SUM/RowCount summary formulas expose their column dependencies.'
    ),
    dependencies: partial(
      'Local folder, schema and field prerequisites are retained. Exact Analytics columns resolve through verified standard lookup paths; generated schemas, ambiguous/custom paths and unsupported formulas remain unresolved.'
    ),
    ordering: partial(
      'Folder and custom schema prerequisites constrain placement; unresolved references block execution.'
    ),
    lifecycle: notApplicable(),
    fixtures: proven('Report scanner tests cover folder identities, ignored files and unresolved prerequisites.'),
  }),
  metadataDefinition('ReportFolder', 'ReportFolder', 'C1', '61.0', {
    discovery: proven('report-scanner.ts discovers explicit report folder descriptors.'),
    parsing: partial('Parent folder and explicit sharing principals are retained.'),
    dependencies: partial(
      'Exact active User principals resolve from target lookup; other sharing principal types remain unresolved.'
    ),
    ordering: partial('Parent folder prerequisites constrain placement; sharing readiness remains unresolved.'),
    lifecycle: notApplicable(),
    fixtures: proven('Report scanner tests cover nested folders and principal references.'),
  }),
  metadataDefinition('ReportType', 'ReportType', 'C1', '61.0', {
    discovery: proven('additional-metadata-scanner.ts discovers custom report type definitions.'),
    parsing: partial('Base object, column references and recursive join paths are parsed.'),
    dependencies: partial(
      'Local fields retain edges; joined columns require matching Analytics and schema evidence. Junction projections retain intermediate keys; ambiguous links, custom paths and lookup traversals remain unresolved.'
    ),
    ordering: partial('Object and field prerequisites constrain placement; relationship binding remains incomplete.'),
    lifecycle: notApplicable(),
    fixtures: proven('Parser and scanner fixtures cover direct fields, nested joins and ignored sources.'),
  }),
  metadataDefinition('CustomObjectTranslation', 'ObjectTranslation', 'C1', '61.0', {
    discovery: proven('object-translation-scanner.ts discovers translation containers and decomposed fields.'),
    parsing: partial('Explicit translated definition identities are parsed; translated text is preserved.'),
    dependencies: partial(
      'Object, custom fields and named definitions are bound; standard field aliases remain unresolved.'
    ),
    ordering: partial('Explicit prerequisites constrain translation placement after their definitions.'),
    lifecycle: notApplicable(),
    fixtures: proven('Parser and scanner regression fixtures cover decomposed field references and ignored sources.'),
  }),
  metadataDefinition('Role', 'Role', 'C1', '61.0', {
    discovery: proven('policy-metadata-scanner.ts discovers Role source files.'),
    parsing: partial('Role root and explicit parentRole are parsed; remaining settings are passed through.'),
    dependencies: partial(
      'Explicit parentRole dependencies are retained; external hierarchy requires target evidence.'
    ),
    ordering: proven('Role priority and parentRole graph dependencies determine local order.'),
    lifecycle: notApplicable(),
    fixtures: proven('Scoped metadata and policy parser regression fixtures exist.'),
  }),
  metadataDefinition('ValidationRule', 'ValidationRule', 'C1', '61.0', {
    discovery: proven('policy-metadata-scanner.ts discovers decomposed ValidationRule source files.'),
    parsing: partial('Root, source identity and errorConditionFormula references are parsed.'),
    dependencies: partial(
      'Owning object, direct custom fields and custom permissions are retained; relationship formulas require schema resolution.'
    ),
    ordering: partial('Typed prerequisites order local definitions; formula coverage is bounded.'),
    lifecycle: notApplicable(),
    fixtures: proven('Scoped metadata and policy parser regression fixtures exist.'),
  }),
  metadataDefinition('ApexComponent', 'VisualforceComponent', 'C1', '61.0', {
    discovery: proven('code-metadata-scanner.ts CODE_FILE_SCANNERS discovers Visualforce components.'),
    parsing: proven('experience-metadata-scanner.ts parses Visualforce components.'),
    dependencies: proven('Visualforce component dependency extraction is implemented.'),
    ordering: proven('VisualforceComponent is present in DEPLOYMENT_ORDER.'),
    lifecycle: notApplicable(),
    fixtures: proven('Focused Visualforce scanner fixtures exist.'),
  }),
  metadataDefinition('ApexPage', 'VisualforcePage', 'C1', '61.0', {
    discovery: proven('code-metadata-scanner.ts CODE_FILE_SCANNERS discovers Visualforce pages.'),
    parsing: proven('experience-metadata-scanner.ts parses Visualforce pages.'),
    dependencies: proven('Visualforce page dependency extraction is implemented.'),
    ordering: proven('VisualforcePage is present in DEPLOYMENT_ORDER.'),
    lifecycle: notApplicable(),
    fixtures: proven('Focused Visualforce scanner fixtures exist.'),
  }),
  metadataDefinition('CustomApplication', 'LightningApp', 'C1', '61.0', {
    discovery: proven('ui-definition-scanner.ts discovers application source files.'),
    parsing: partial('ui-definition-parser.ts extracts explicit tab, utility bar and override references.'),
    dependencies: partial('Typed UI references are extracted; other application semantics remain unsupported.'),
    ordering: partial('Type priority and typed graph edges exist; target readiness still requires verification.'),
    lifecycle: notApplicable(),
    fixtures: proven('UI scanner and manifest alias regression fixtures exist.'),
  }),
  metadataDefinition('CustomMetadata', 'CustomMetadataRecord', 'C1', '61.0', {
    discovery: proven('data-metadata-scanner.ts discovers custom metadata records.'),
    parsing: proven('parseCustomMetadataComponents parses custom metadata records.'),
    dependencies: proven('Custom metadata dependency extraction is implemented.'),
    ordering: proven('CustomMetadataRecord is present in DEPLOYMENT_ORDER.'),
    lifecycle: notApplicable(),
    fixtures: proven('Focused custom metadata fixtures exist.'),
  }),
  metadataDefinition('CustomObject', 'CustomObject', 'C1', '61.0', {
    discovery: proven('data-metadata-scanner.ts discovers CustomObject components.'),
    parsing: proven('custom-object-parser.ts parses CustomObject metadata.'),
    dependencies: partial('Only a subset of parsed object references reaches typed graph edges.'),
    ordering: proven('CustomObject is present in DEPLOYMENT_ORDER.'),
    lifecycle: notApplicable(),
    fixtures: proven('Focused CustomObject parser and scanner fixtures exist.'),
  }),
  metadataDefinition('Flow', 'Flow', 'C1', '61.0', {
    discovery: proven('automation-ai-metadata-scanner.ts discovers Flow components.'),
    parsing: proven('flow-parser.ts parses Flow metadata.'),
    dependencies: partial('Scanner assembly retains only part of the parsed Flow dependency set.'),
    ordering: proven('Flow is present in DEPLOYMENT_ORDER.'),
    lifecycle: notApplicable(),
    fixtures: proven('Focused Flow parser and scanner fixtures exist.'),
  }),
  metadataDefinition('MatchingRules', 'MatchingRules', 'C1', '61.0', {
    discovery: proven('data-quality-rule-scanner.ts and gap analysis discover matchingRule container source files.'),
    parsing: proven('matching-rules-parser.ts parses container rules, fields, and active state.'),
    dependencies: partial('target-unknown references to non-local objects/fields are facts, not edges.'),
    ordering: partial('DEPLOYMENT_ORDER carries a type-priority hint only, not a proven ordering contract.'),
    lifecycle: absent('Activation and readiness behavior require target-org evidence (AC-004).'),
    fixtures: proven('Focused parser, scanner, and gap-analysis fixtures exist (positive and negative).'),
  }),
  metadataDefinition('DuplicateRule', 'DuplicateRule', 'C1', '61.0', {
    discovery: proven('data-quality-rule-scanner.ts and gap analysis discover duplicateRule source files.'),
    parsing: proven('duplicate-rule-parser.ts parses matching, filter, and active-state references.'),
    dependencies: partial('target-unknown references to non-local objects/fields/rules are facts, not edges.'),
    ordering: partial('DEPLOYMENT_ORDER carries a type-priority hint only, not a proven ordering contract.'),
    lifecycle: absent('Activation and readiness behavior require target-org evidence (AC-004).'),
    fixtures: proven('Focused parser, scanner, and gap-analysis fixtures exist (positive and negative).'),
  }),
  metadataDefinition('PermissionSet', 'PermissionSet', 'C1', '61.0', {
    discovery: proven('security-metadata-scanner.ts discovers PermissionSet components.'),
    parsing: proven('permission-set-parser.ts parses PermissionSet metadata.'),
    dependencies: partial('Several security references are not consistently normalized to typed node IDs.'),
    ordering: proven('PermissionSet is present in DEPLOYMENT_ORDER.'),
    lifecycle: notApplicable(),
    fixtures: proven('Focused PermissionSet parser and scanner fixtures exist.'),
  }),
  metadataDefinition('SharingRules', 'SharingRules', 'C1', '61.0', {
    discovery: proven('security-metadata-scanner.ts discovers standalone SharingRules metadata.'),
    parsing: proven('sharing-rules-parser.ts parses criteria fields and principals.'),
    dependencies: proven(
      'Owning objects, custom criteria fields, and deployable principals produce typed dependencies.'
    ),
    ordering: proven('SharingRules is present in DEPLOYMENT_ORDER and OWD barriers isolate changed objects.'),
    lifecycle: partial('Internal sharing-model propagation is observed through a resumable org postcondition.'),
    fixtures: proven('Focused parser, scanner, planner, poller, runner, and command fixtures exist.'),
  }),
  metadataDefinition('OrderManagementSettings', 'OrderManagementSettings', 'C1', '67.0', {
    discovery: partial('Manifest discovery preserves the vendor type; source inference remains generic.'),
    parsing: absent('No OrderManagementSettings parser is registered.'),
    dependencies: absent('No dependency extraction is registered.'),
    ordering: absent('No validated deployment order exists.'),
    lifecycle: absent('Enablement and rollback behavior require licensed-org evidence.'),
    fixtures: absent('No licensed-org fixture or CLI contract exists.'),
  }),
  metadataDefinition(
    'AiAuthoringBundle',
    'AiAuthoringBundle',
    'C2',
    '66.0',
    {
      discovery: proven('automation-ai-metadata-scanner.ts discovers AiAuthoringBundle source.'),
      parsing: partial(
        'Agent Script action targets are parsed; non-action bundle semantics remain intentionally unsupported.'
      ),
      dependencies: partial('Deterministic Flow, Apex, prompt, and nested agent targets are emitted.'),
      ordering: proven('AiAuthoringBundle has explicit special deployment ordering.'),
      lifecycle: proven('special-deployment executor publishes and optionally activates authoring bundles.'),
      fixtures: proven('API 66 authoring bundle and special deployment fixtures exist.'),
    },
    'source-format-composite'
  ),
  metadataDefinition('GenAiPlannerBundle', 'GenAiPlannerBundle', 'C2', '66.0', {
    discovery: proven('automation-ai-metadata-scanner.ts discovers planner bundles.'),
    parsing: partial('Planner parsing covers actions and references but not all provenance.'),
    dependencies: proven('Flow, Apex, and prompt references are extracted.'),
    ordering: proven('GenAiPlannerBundle is present in DEPLOYMENT_ORDER.'),
    lifecycle: partial('Generated-versus-owned publish provenance is not persisted.'),
    fixtures: proven('API 66 planner bundle dependency fixtures exist.'),
  }),
  metadataDefinition('GenAiPromptTemplate', 'GenAiPromptTemplate', 'C2', '66.0', {
    discovery: proven('automation-ai-metadata-scanner.ts discovers prompt templates.'),
    parsing: proven('genai-prompt-parser.ts parses prompt metadata.'),
    dependencies: partial('Model, field, and provider facts are not fully projected into graph edges.'),
    ordering: proven('GenAiPromptTemplate is present in DEPLOYMENT_ORDER.'),
    lifecycle: partial('Activation is separate and not fully modeled.'),
    fixtures: proven('Focused prompt-template parser fixtures exist.'),
  }),
  metadataDefinition('AiEvaluationDefinition', 'AiEvaluationDefinition', 'C2', '67.0', {
    discovery: proven('Canonical AiEvaluationDefinition source files are scanned deterministically.'),
    parsing: proven('Required agent subject fields are parsed and validated.'),
    dependencies: proven('The schema-proven Bot subject reference is emitted as a hard parser dependency.'),
    ordering: proven('Evaluations are excluded from core deployment and owned by the ordered special phase.'),
    lifecycle: partial('Connect API execution is separate from metadata deployment.'),
    fixtures: proven('Evaluation definition validation fixtures exist.'),
  }),
  metadataDefinition('DataSourceObject', 'DataSourceObject', 'C2', '50.0', {
    discovery: proven('additional-metadata-scanner.ts discovers dataSourceObjects source files.'),
    parsing: partial('The component identity is parsed; Data Source lifecycle fields are not yet projected.'),
    dependencies: absent('No schema-proven DataSource dependency is emitted yet.'),
    ordering: proven('DataSourceObject is present in DEPLOYMENT_ORDER and wave priority uses that registry.'),
    lifecycle: partial('Target connections and authorization can require post-deployment operations.'),
    fixtures: proven('Focused API 66 source-format DataSourceObject fixtures exist.'),
  }),
  metadataDefinition('DataPackageKitDefinition', 'DataPackageKitDefinition', 'C2', '53.0', {
    discovery: proven('additional-metadata-scanner.ts discovers dataPackageKitDefinitions source files.'),
    parsing: partial('Definition identity is parsed; publishing sequence and lifecycle fields are not yet projected.'),
    dependencies: absent('No external Data Kit definition dependency is emitted.'),
    ordering: proven('DataPackageKitDefinition is present in DEPLOYMENT_ORDER and wave priority uses that registry.'),
    lifecycle: partial('Data Kit deployment can require post-install deployment and activation operations.'),
    fixtures: proven('Focused source-format DataPackageKitDefinition fixtures exist.'),
  }),
  metadataDefinition('DataPackageKitObject', 'DataPackageKitObject', 'C2', '53.0', {
    discovery: proven('additional-metadata-scanner.ts discovers DataPackageKitObjects source files.'),
    parsing: proven('The parent Data Kit relationship is parsed from source metadata.'),
    dependencies: proven('parentDataPackageKitDefinitionName is emitted as a hard parser dependency.'),
    ordering: proven('The parent dependency places the Data Kit definition in an earlier wave.'),
    lifecycle: partial('Contained Data Cloud component activation remains an explicit post-deployment concern.'),
    fixtures: proven('Focused source-format DataPackageKitObject dependency fixtures exist.'),
  }),
  externalDefinition('BotVersion', 'BotVersion', 'C2', 'provider-lifecycle', {
    discovery: absent('No independent BotVersion scanner exists.'),
    parsing: absent('No independent BotVersion parser exists.'),
    dependencies: absent('No independent BotVersion dependency extraction exists.'),
    ordering: absent('A generic order entry does not prove provider lifecycle ordering.'),
    lifecycle: partial('Bot version lifecycle is provider-managed and only partially represented.'),
    fixtures: absent('No independent BotVersion lifecycle fixture exists.'),
  }),
  metadataDefinition('SlackApp', 'SlackApp', 'C1', '67.0', absentCapabilities()),
  externalDefinition('SlackAppManifest', 'SlackAppManifest', 'C1', 'external-provider', {
    discovery: absent('No Slack provider adapter is registered.'),
    parsing: notApplicable(),
    dependencies: notApplicable(),
    ordering: notApplicable(),
    lifecycle: absent('No Slack install or reinstall lifecycle is registered.'),
    fixtures: absent('No secret-safe Slack manifest fixture exists.'),
  }),
  externalDefinition('FSLManagedConfiguration', 'FSLManagedConfiguration', 'C1', 'managed-package-data', {
    discovery: absent('No package-aware FSL configuration data adapter is registered.'),
    parsing: notApplicable(),
    dependencies: notApplicable(),
    ordering: notApplicable(),
    lifecycle: absent('No package-version-aware data lifecycle is registered.'),
    fixtures: absent('No licensed FSL configuration fixture exists.'),
  }),
  externalDefinition('FieldServiceOperationalRecords', 'FieldServiceOperationalRecords', 'C1', 'managed-package-data', {
    discovery: notApplicable('Operational records are deliberately excluded from metadata discovery.'),
    parsing: notApplicable(),
    dependencies: notApplicable(),
    ordering: notApplicable(),
    lifecycle: absent('Operational data migration is outside smart-deployment.'),
    fixtures: absent('No operational data fixture belongs in this plugin.'),
  }),
];

export const METADATA_CAPABILITY_DEFINITIONS: readonly MetadataCapabilityDefinition[] = [
  ...Object.keys(DEPLOYMENT_ORDER)
    .filter((metadataType) => !isExplicitlyDefined(metadataType) && !isLegacyScannerType(metadataType))
    .map((metadataType) => orderedDefinition(metadataType)),
  ...LEGACY_SCANNER_TYPES.filter((metadataType) => !isExplicitlyDefined(metadataType)).map((metadataType) =>
    scannerDefinition(metadataType)
  ),
  ...P0_DEFINITIONS,
];

function metadataDefinition(
  vendorType: string,
  canonicalType: string,
  canonicalOwner: MetadataCanonicalOwner,
  minimumApiVersion: string,
  capabilities: MetadataCapabilities,
  deploymentChannel: MetadataDeploymentChannel = 'metadata-api'
): MetadataCapabilityDefinition {
  return definition(
    vendorType,
    canonicalType,
    canonicalOwner,
    API_67,
    minimumApiVersion,
    deploymentChannel,
    capabilities
  );
}

function externalDefinition(
  vendorType: string,
  canonicalType: string,
  canonicalOwner: MetadataCanonicalOwner,
  deploymentChannel: MetadataDeploymentChannel,
  capabilities: MetadataCapabilities
): MetadataCapabilityDefinition {
  return definition(vendorType, canonicalType, canonicalOwner, 'n/a', 'n/a', deploymentChannel, capabilities);
}

function scannerDefinition(metadataType: string): MetadataCapabilityDefinition {
  return metadataDefinition(metadataType, metadataType, 'legacy-repository', '61.0', {
    discovery: proven('Existing metadata scanner coverage.'),
    parsing: partial('Parser depth varies by metadata family.'),
    dependencies: partial('Dependency evidence varies by metadata family.'),
    ordering: Object.hasOwn(DEPLOYMENT_ORDER, metadataType)
      ? proven(`${metadataType} is present in DEPLOYMENT_ORDER.`)
      : absent(`${metadataType} is absent from DEPLOYMENT_ORDER.`),
    lifecycle: notApplicable(),
    fixtures: partial('Focused fixture coverage varies by metadata family.'),
  });
}

function orderedDefinition(metadataType: string): MetadataCapabilityDefinition {
  return metadataDefinition(metadataType, metadataType, 'legacy-repository', '61.0', {
    discovery: absent(`No scanner is registered for ordered type ${metadataType}.`),
    parsing: absent(`No parser is registered for ordered type ${metadataType}.`),
    dependencies: absent(`No dependency extractor is registered for ordered type ${metadataType}.`),
    ordering: proven(`${metadataType} is present in DEPLOYMENT_ORDER.`),
    lifecycle: notApplicable(),
    fixtures: absent(`No focused fixture proves support for ordered-only type ${metadataType}.`),
  });
}

function definition(
  vendorType: string,
  canonicalType: string,
  canonicalOwner: MetadataCanonicalOwner,
  apiVersion: string,
  minimumApiVersion: string,
  deploymentChannel: MetadataDeploymentChannel,
  capabilities: MetadataCapabilities
): MetadataCapabilityDefinition {
  return {
    apiVersion,
    minimumApiVersion,
    deploymentChannel,
    vendorType,
    canonicalType,
    internalAliases: [],
    canonicalOwner,
    capabilities,
    evidenceSources:
      apiVersion === 'n/a'
        ? [REPOSITORY_SOURCE, RESEARCH_SOURCE]
        : [REPOSITORY_SOURCE, RESEARCH_SOURCE, SALESFORCE_COVERAGE_SOURCE],
  };
}

function isExplicitlyDefined(metadataType: string): boolean {
  return P0_DEFINITIONS.some((entry) => entry.vendorType === metadataType || entry.canonicalType === metadataType);
}

function isLegacyScannerType(metadataType: string): boolean {
  return LEGACY_SCANNER_TYPES.includes(metadataType as (typeof LEGACY_SCANNER_TYPES)[number]);
}

function absentCapabilities(): MetadataCapabilities {
  return {
    discovery: absent('No deterministic discovery is registered.'),
    parsing: absent('No semantic parser is registered.'),
    dependencies: absent('No dependency extraction is registered.'),
    ordering: absent('No deployment ordering is registered.'),
    lifecycle: absent('No deployment or provider lifecycle is registered.'),
    fixtures: absent('No deterministic fixture or CLI evidence is registered.'),
  };
}

function proven(detail: string): MetadataCapabilityEvidence {
  return evidence('proven', REPOSITORY_SOURCE_ID, detail);
}

function partial(detail: string): MetadataCapabilityEvidence {
  return evidence('partial', REPOSITORY_SOURCE_ID, detail);
}

function absent(detail: string): MetadataCapabilityEvidence {
  return evidence('absent', RESEARCH_SOURCE_ID, detail);
}

function notApplicable(detail = 'Capability does not apply to this deployment channel.'): MetadataCapabilityEvidence {
  return evidence('not-applicable', RESEARCH_SOURCE_ID, detail);
}

function evidence(
  status: MetadataCapabilityEvidence['status'],
  sourceId: string,
  detail: string
): MetadataCapabilityEvidence {
  return { status, evidence: [{ sourceId, detail }] };
}

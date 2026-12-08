# Metadata capability evidence

Generated from the capability registry. Do not edit this table manually.
Regenerate after compiling: `node scripts/generate-capability-support.mjs`.

Catalog schema: 1.0. Salesforce API versions are tracked per entry.
Statuses describe repository evidence for each dimension independently. Proven parsing or ordering does not prove deployment, activation, target availability, or runtime behavior.
`absent` means no evidence is registered for that dimension; it does not mean the implementation is absent. The evidence catalog is incomplete and may lag existing scanners, parsers, or fixtures.
Partial and absent capabilities require explicit validation. Unknown types remain unresolved; this table is not the complete Salesforce metadata catalog.

<!-- prettier-ignore -->
| Type | API | Channel | Discovery | Parsing | Dependencies | Ordering | Lifecycle | Fixtures |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| AiEvaluationDefinition | 67.0 | metadata-api | proven | proven | proven | proven | partial | proven |
| ApexClass | 67.0 | metadata-api | proven | partial | partial | proven | not-applicable | partial |
| ApexComponent | 67.0 | metadata-api | proven | proven | proven | proven | not-applicable | proven |
| ApexPage | 67.0 | metadata-api | proven | proven | proven | proven | not-applicable | proven |
| ApexTestSuite | 67.0 | metadata-api | absent | absent | absent | proven | not-applicable | absent |
| ApexTrigger | 67.0 | metadata-api | proven | partial | partial | proven | not-applicable | partial |
| AuraDefinitionBundle | 67.0 | metadata-api | proven | partial | partial | proven | not-applicable | partial |
| Bot | 67.0 | metadata-api | proven | partial | partial | proven | not-applicable | partial |
| BrandingSet | 67.0 | metadata-api | proven | partial | partial | proven | not-applicable | partial |
| BusinessProcess | 67.0 | metadata-api | proven | partial | partial | proven | not-applicable | partial |
| ChannelLayout | 67.0 | metadata-api | absent | absent | absent | proven | not-applicable | absent |
| CompactLayout | 67.0 | metadata-api | absent | absent | absent | proven | not-applicable | absent |
| ContentAsset | 67.0 | metadata-api | proven | partial | partial | partial | partial | proven |
| CorsWhitelistOrigin | 67.0 | metadata-api | proven | partial | not-applicable | partial | not-applicable | proven |
| CspTrustedSite | 67.0 | metadata-api | proven | partial | not-applicable | partial | not-applicable | proven |
| CustomApplication | 67.0 | metadata-api | proven | partial | partial | partial | not-applicable | proven |
| CustomField | 67.0 | metadata-api | absent | absent | absent | proven | not-applicable | absent |
| CustomLabels | 67.0 | metadata-api | absent | absent | absent | proven | not-applicable | absent |
| CustomMetadata | 67.0 | metadata-api | proven | proven | proven | proven | not-applicable | proven |
| CustomNotificationType | 67.0 | metadata-api | absent | absent | absent | proven | not-applicable | absent |
| CustomObject | 67.0 | metadata-api | proven | proven | partial | proven | not-applicable | proven |
| CustomObjectTranslation | 67.0 | metadata-api | proven | partial | partial | partial | not-applicable | proven |
| CustomPermission | 67.0 | metadata-api | absent | absent | absent | proven | not-applicable | absent |
| CustomSetting | 67.0 | metadata-api | absent | absent | absent | proven | not-applicable | absent |
| CustomSite | 67.0 | metadata-api | proven | partial | partial | proven | not-applicable | partial |
| CustomTab | 67.0 | metadata-api | proven | partial | partial | proven | not-applicable | partial |
| Dashboard | 67.0 | metadata-api | proven | partial | partial | partial | not-applicable | proven |
| DashboardFolder | 67.0 | metadata-api | proven | partial | partial | partial | not-applicable | proven |
| DataCategoryGroup | 67.0 | metadata-api | absent | absent | absent | proven | not-applicable | absent |
| DataPackageKitDefinition | 67.0 | metadata-api | proven | partial | absent | proven | partial | proven |
| DataPackageKitObject | 67.0 | metadata-api | proven | proven | proven | proven | partial | proven |
| DataSourceObject | 67.0 | metadata-api | proven | partial | absent | proven | partial | proven |
| DelegateGroup | 67.0 | metadata-api | absent | absent | absent | proven | not-applicable | absent |
| DigitalExperience | 67.0 | metadata-api | proven | partial | partial | proven | partial | proven |
| DigitalExperienceBundle | 67.0 | metadata-api | proven | partial | partial | proven | partial | proven |
| DigitalExperienceConfig | 67.0 | metadata-api | proven | partial | partial | proven | partial | proven |
| Document | 67.0 | metadata-api | proven | partial | proven | proven | not-applicable | proven |
| DocumentFolder | 67.0 | metadata-api | partial | partial | partial | proven | not-applicable | proven |
| DuplicateRule | 67.0 | metadata-api | proven | proven | partial | partial | absent | proven |
| EmailTemplate | 67.0 | metadata-api | proven | partial | partial | proven | not-applicable | partial |
| EmbeddedServiceConfig | 67.0 | metadata-api | proven | partial | partial | proven | not-applicable | partial |
| EntitlementProcess | 67.0 | metadata-api | absent | absent | absent | proven | not-applicable | absent |
| ExperienceBundle | 67.0 | metadata-api | proven | partial | partial | partial | not-applicable | proven |
| ExternalCredential | 67.0 | metadata-api | absent | absent | absent | proven | not-applicable | absent |
| ExternalServiceRegistration | 67.0 | metadata-api | proven | partial | partial | partial | not-applicable | proven |
| FlexiPage | 67.0 | metadata-api | proven | partial | partial | proven | not-applicable | partial |
| Flow | 67.0 | metadata-api | proven | proven | partial | proven | not-applicable | proven |
| GenAiFunction | 67.0 | metadata-api | absent | absent | absent | proven | not-applicable | absent |
| GenAiPlannerBundle | 67.0 | metadata-api | proven | partial | proven | proven | partial | proven |
| GenAiPlugin | 67.0 | metadata-api | absent | absent | absent | proven | not-applicable | absent |
| GenAiPromptTemplate | 67.0 | metadata-api | proven | proven | partial | proven | partial | proven |
| GlobalValueSet | 67.0 | metadata-api | proven | partial | not-applicable | proven | partial | proven |
| Group | 67.0 | metadata-api | proven | proven | not-applicable | proven | not-applicable | proven |
| KeywordList | 67.0 | metadata-api | proven | partial | partial | partial | not-applicable | proven |
| Layout | 67.0 | metadata-api | proven | partial | partial | proven | not-applicable | partial |
| LightningComponentBundle | 67.0 | metadata-api | proven | partial | partial | proven | not-applicable | partial |
| ListView | 67.0 | metadata-api | proven | partial | partial | partial | not-applicable | proven |
| MatchingRules | 67.0 | metadata-api | proven | proven | partial | partial | absent | proven |
| MessagingChannel | 67.0 | metadata-api | absent | absent | absent | proven | not-applicable | absent |
| MilestoneType | 67.0 | metadata-api | absent | absent | absent | proven | not-applicable | absent |
| ModerationRule | 67.0 | metadata-api | proven | partial | partial | partial | not-applicable | proven |
| MutingPermissionSet | 67.0 | metadata-api | absent | absent | absent | proven | not-applicable | absent |
| NamedCredential | 67.0 | metadata-api | absent | absent | absent | proven | not-applicable | absent |
| Network | 67.0 | metadata-api | proven | partial | partial | proven | not-applicable | partial |
| NetworkBranding | 67.0 | metadata-api | absent | absent | absent | proven | not-applicable | absent |
| OmniSupervisorConfig | 67.0 | metadata-api | absent | absent | absent | proven | not-applicable | absent |
| OrderManagementSettings | 67.0 | metadata-api | partial | absent | absent | absent | absent | absent |
| OrgSettings | 67.0 | metadata-api | absent | absent | absent | proven | not-applicable | absent |
| PathAssistant | 67.0 | metadata-api | absent | absent | absent | proven | not-applicable | absent |
| PermissionSet | 67.0 | metadata-api | proven | proven | partial | proven | not-applicable | proven |
| PermissionSetGroup | 67.0 | metadata-api | proven | proven | proven | proven | partial | proven |
| PresenceUserConfig | 67.0 | metadata-api | absent | absent | absent | proven | not-applicable | absent |
| Profile | 67.0 | metadata-api | proven | partial | partial | proven | not-applicable | partial |
| Queue | 67.0 | metadata-api | proven | partial | partial | proven | not-applicable | partial |
| QueueRoutingConfig | 67.0 | metadata-api | absent | absent | absent | proven | not-applicable | absent |
| QuickAction | 67.0 | metadata-api | proven | partial | partial | proven | not-applicable | partial |
| RecordType | 67.0 | metadata-api | proven | partial | partial | proven | not-applicable | partial |
| RemoteSiteSetting | 67.0 | metadata-api | proven | proven | not-applicable | partial | not-applicable | proven |
| Report | 67.0 | metadata-api | proven | partial | partial | partial | not-applicable | proven |
| ReportFolder | 67.0 | metadata-api | proven | partial | partial | partial | not-applicable | proven |
| ReportType | 67.0 | metadata-api | proven | partial | partial | partial | not-applicable | proven |
| Role | 67.0 | metadata-api | proven | partial | partial | proven | not-applicable | proven |
| SearchCustomization | 67.0 | metadata-api | absent | absent | absent | proven | not-applicable | absent |
| ServiceChannel | 67.0 | metadata-api | absent | absent | absent | proven | not-applicable | absent |
| ServicePresenceStatus | 67.0 | metadata-api | absent | absent | absent | proven | not-applicable | absent |
| SharingRules | 67.0 | metadata-api | proven | proven | proven | proven | partial | proven |
| Site | 67.0 | metadata-api | absent | absent | absent | proven | not-applicable | absent |
| SlackApp | 67.0 | metadata-api | absent | absent | absent | absent | absent | absent |
| StandardValueSet | 67.0 | metadata-api | proven | partial | partial | proven | not-applicable | partial |
| StandardValueSetTranslation | 67.0 | metadata-api | absent | absent | absent | proven | not-applicable | absent |
| StaticResource | 67.0 | metadata-api | absent | absent | absent | proven | not-applicable | absent |
| Territory2 | 67.0 | metadata-api | absent | absent | absent | proven | not-applicable | absent |
| TopicsForObjects | 67.0 | metadata-api | proven | proven | proven | proven | not-applicable | proven |
| Translations | 67.0 | metadata-api | absent | absent | absent | proven | not-applicable | absent |
| UserCriteria | 67.0 | metadata-api | proven | partial | partial | partial | not-applicable | proven |
| ValidationRule | 67.0 | metadata-api | proven | partial | partial | partial | not-applicable | proven |
| WebLink | 67.0 | metadata-api | proven | partial | partial | proven | not-applicable | partial |
| WorkflowRule | 67.0 | metadata-api | absent | absent | absent | proven | not-applicable | absent |
| AiAuthoringBundle | 67.0 | source-format-composite | proven | partial | partial | proven | proven | proven |
| SlackAppManifest | n/a | external-provider | absent | not-applicable | not-applicable | not-applicable | absent | absent |
| FSLManagedConfiguration | n/a | managed-package-data | absent | not-applicable | not-applicable | not-applicable | absent | absent |
| FieldServiceOperationalRecords | n/a | managed-package-data | not-applicable | not-applicable | not-applicable | not-applicable | absent | absent |
| BotVersion | n/a | provider-lifecycle | absent | absent | absent | absent | partial | absent |

import type { ReferenceEvidence, ReferenceResolution } from '../types/reference-resolution.js';

export type TargetObjectDescription = {
  name: string;
  fields: Array<{ name: string; relationshipName?: string | null }>;
};
type Describe = (name: string) => Promise<TargetObjectDescription | undefined>;

export function createTargetDescribeCache(describe: Describe): Describe {
  const descriptions = new Map<string, ReturnType<Describe>>();
  return (name) => {
    if (!descriptions.has(name))
      descriptions.set(
        name,
        describe(name).catch(() => undefined)
      );
    return descriptions.get(name)!;
  };
}

/** Only direct base columns: joined paths need a separate relationship binding. */
export function createTargetReportColumnObserver(
  describe: Describe
): (reference: string, evidence: ReferenceEvidence) => Promise<ReferenceResolution> {
  return async (reference: string, evidence: ReferenceEvidence): Promise<ReferenceResolution> => {
    const unknown = (): ReferenceResolution => ({
      reference,
      status: 'target-unknown',
      evidence,
      reason: 'Report column was not bound uniquely; schema visibility does not prove absence.',
    });
    const match = /^ReportTypeColumn:[A-Za-z][\w]*:([A-Za-z][\w]*):([A-Za-z][\w]*)$/.exec(reference);
    if (!match) return unknown();
    const [, owner, column] = match;
    const schema = await describe(owner);
    if (schema?.name !== owner || !Array.isArray(schema.fields)) return unknown();
    const matches = schema.fields.filter((field) => field.name === column || field.relationshipName === column);
    if (matches.length > 1)
      return { ...unknown(), status: 'ambiguous', reason: 'Report column matches multiple schema fields.' };
    // Custom fields must retain local deployment dependencies, including relationship aliases.
    if (matches.length !== 1 || matches[0].name.includes('__')) return unknown();
    return {
      reference,
      status: 'target-present',
      reason: `Report column binds to the observed standard field ${owner}.${matches[0].name}.`,
      evidence: { ...evidence, source: `/services/data/v${evidence.apiVersion}/sobjects/${owner}/describe` },
    };
  };
}

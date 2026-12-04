import type { ReferenceEvidence, ReferenceResolution } from '../types/reference-resolution.js';
import type { TargetDescribe } from './target-object-schema.js';

export type TargetLayoutDescription = {
  layouts: Array<{
    relatedLists: Array<{
      sobject: string;
      field: string;
      columns: Array<{ field: string; fieldApiName: string }>;
    }>;
  }>;
};
export type TargetLayoutDescribe = (owner: string) => Promise<TargetLayoutDescription>;

/** Resolve observed junction columns while retaining each traversed local prerequisite. */
export function createTargetLayoutColumnObserver(
  describe: TargetDescribe,
  layouts?: TargetLayoutDescribe
): (reference: string, evidence: ReferenceEvidence) => Promise<ReferenceResolution> {
  const cache = new Map<string, Promise<TargetLayoutDescription | undefined>>();
  return async (reference: string, evidence: ReferenceEvidence): Promise<ReferenceResolution> => {
    const unknown = (): ReferenceResolution => ({
      reference,
      status: 'target-unknown',
      evidence,
      reason: 'Related-list column could not be bound to an observed layout and exact schema path.',
    });
    const match =
      /^LayoutRelatedListColumn:([A-Za-z]\w*):([A-Za-z]\w*)\.([A-Za-z]\w*):([A-Za-z]\w*)\.([A-Za-z]\w*)$/.exec(
        reference
      );
    if (!match || !layouts) return unknown();
    const [, owner, child, parentField, lookup, column] = match;
    if (!cache.has(owner))
      cache.set(
        owner,
        layouts(owner).catch(() => undefined)
      );
    const result = await cache.get(owner);
    const nativeField = `${lookup}.${column === 'NAME' ? 'Name' : column}`;
    const paths = [
      ...new Set(
        result?.layouts.flatMap((layout) =>
          layout.relatedLists
            .filter((list) => list.sobject === child && list.field === parentField)
            .flatMap((list) =>
              list.columns.filter((item) => item.field === nativeField).map((item) => item.fieldApiName)
            )
        ) ?? []
      ),
    ];
    if (paths.length !== 1) return unknown();
    const [relationship, leaf, extra] = paths[0].split('.');
    if (extra || !relationship || !leaf) return unknown();
    const schema = await describe(child);
    if (schema?.name !== child) return unknown();
    const back = schema.fields.filter((field) => field.name === parentField);
    const forward = schema.fields.filter((field) => field.name === lookup && field.relationshipName === relationship);
    if (
      back.length !== 1 ||
      back[0].referenceTo?.length !== 1 ||
      back[0].referenceTo[0] !== owner ||
      forward.length !== 1 ||
      forward[0].referenceTo?.length !== 1
    )
      return unknown();
    const target = await describe(forward[0].referenceTo[0]);
    if (target?.name !== forward[0].referenceTo[0] || target.fields.filter((field) => field.name === leaf).length !== 1)
      return unknown();
    return {
      reference,
      status: 'target-present',
      evidence,
      reason: 'Observed layout column binds to exact junction and target fields; local prerequisites are retained.',
      boundReferences: [
        ...new Set([
          `CustomObject:${owner}`,
          `CustomObject:${child}`,
          `CustomField:${child}.${parentField}`,
          `CustomField:${child}.${lookup}`,
          `CustomObject:${target.name}`,
          `CustomField:${target.name}.${leaf}`,
        ]),
      ],
    };
  };
}

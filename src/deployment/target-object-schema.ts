export type TargetObjectDescription = {
  name: string;
  fields: Array<{
    name: string;
    custom?: boolean;
    type?: string;
    picklistValues?: Array<{ active: boolean; value: string }> | null;
    relationshipName?: string | null;
    referenceTo?: string[] | null;
    compoundFieldName?: string | null;
    nameField?: boolean;
    namePointing?: boolean;
  }>;
  childRelationships?: Array<{ relationshipName?: string | null; childSObject: string; field: string }>;
};
export type TargetDescribe = (name: string) => Promise<TargetObjectDescription | undefined>;

export function createTargetDescribeCache(describe: TargetDescribe): TargetDescribe {
  const descriptions = new Map<string, ReturnType<TargetDescribe>>();
  return (name) => {
    if (!descriptions.has(name))
      descriptions.set(
        name,
        describe(name).catch(() => undefined)
      );
    return descriptions.get(name)!;
  };
}

import type { ComponentInstance, FlexiPageRegion, UiFormulaRule } from '../types/salesforce/flexipage.js';

export type FlexiPageFieldReference = {
  raw: string;
  objectName?: string;
  fieldName?: string;
  unresolvedReason?: string;
};

export type FlexiPageListViewReference = { objectName?: string; name: string };

export function normalizeFlexiPageArray<T>(value: T | T[] | undefined): T[] {
  return value === undefined ? [] : Array.isArray(value) ? value : [value];
}

function recordTypeFilters(rule: UiFormulaRule | undefined): string[] {
  return normalizeFlexiPageArray(rule?.criteria).flatMap((criterion) => {
    const left = typeof criterion.leftValue === 'string' ? criterion.leftValue : '';
    const right = typeof criterion.rightValue === 'string' ? criterion.rightValue : '';
    if (!left.includes('RecordType') && !right.includes('RecordType')) return [];
    const candidate = right.includes('RecordType') ? left : right;
    return candidate && !candidate.includes('RecordType') ? [candidate] : [];
  });
}

function fieldReference(raw: string, sobjectType?: string): FlexiPageFieldReference {
  const [owner, ...segments] = raw.split('.');
  if (!segments.length) return { raw, unresolvedReason: 'Field reference requires an owning object context.' };
  const objectName = owner === 'Record' ? sobjectType : owner;
  if (!objectName || (owner === 'Record' && !sobjectType)) {
    return { raw, unresolvedReason: 'Record field requires the FlexiPage sobjectType context.' };
  }
  if (segments.length !== 1 || !segments[0]) {
    return { raw, objectName, unresolvedReason: 'Field path requires explicit relationship schema resolution.' };
  }
  return { raw, objectName, fieldName: segments[0] };
}

function recentItemsObjects(component: ComponentInstance): string[] {
  if (component.componentName !== 'flexipage:recentItems') return [];
  return normalizeFlexiPageArray(component.componentInstanceProperties)
    .filter((property) => property.name === 'entityNames')
    .flatMap((property) => {
      const values = property.valueList
        ? normalizeFlexiPageArray(property.valueList.valueListItems).map((item) => item.value)
        : (property.value ?? '').split(',');
      return values.map((value) => value.trim()).filter(Boolean);
    });
}

function listViewFacts(component: ComponentInstance): { objectName?: string; listView?: FlexiPageListViewReference } {
  if (component.componentName !== 'flexipage:filterListCard') return {};
  const properties = normalizeFlexiPageArray(component.componentInstanceProperties);
  const objectName = properties.find((property) => property.name === 'entityName')?.value;
  const name = properties.find((property) => property.name === 'filterName')?.value;
  return { objectName, ...(name ? { listView: { objectName, name } } : {}) };
}

/** XML carries component names, not Aura/LWC ownership; inventory resolution follows scanning. */
export function extractFlexiPageReferenceFacts(
  regions: readonly FlexiPageRegion[],
  sobjectType?: string
): {
  components: string[];
  fields: FlexiPageFieldReference[];
  objects: string[];
  recordTypes: string[];
  listViews: FlexiPageListViewReference[];
} {
  const components = new Set<string>();
  const fields = new Map<string, FlexiPageFieldReference>();
  const recordTypes = new Set<string>();
  const objects = new Set<string>();
  const listViews: FlexiPageListViewReference[] = [];
  for (const region of regions) {
    for (const item of normalizeFlexiPageArray(region.itemInstances)) {
      if (item.componentInstance) {
        components.add(item.componentInstance.componentName);
        recentItemsObjects(item.componentInstance).forEach((name) => objects.add(name));
        const list = listViewFacts(item.componentInstance);
        if (list.objectName) objects.add(list.objectName);
        if (list.listView) listViews.push(list.listView);
        recordTypeFilters(item.componentInstance.visibilityRule).forEach((name) => recordTypes.add(name));
      }
      if (item.fieldInstance?.fieldItem) {
        const raw = item.fieldInstance.fieldItem;
        fields.set(raw, fieldReference(raw, sobjectType));
        recordTypeFilters(item.fieldInstance.visibilityRule).forEach((name) => recordTypes.add(name));
      }
    }
  }
  fields.forEach((field) => {
    if (field.objectName) objects.add(field.objectName);
  });
  return {
    components: [...components],
    fields: [...fields.values()],
    objects: [...objects],
    recordTypes: [...recordTypes],
    listViews,
  };
}

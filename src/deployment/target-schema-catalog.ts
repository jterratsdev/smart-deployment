import { Org } from '@salesforce/core';

type SchemaCatalogConnection = {
  describeGlobal(): Promise<{ sobjects: Array<{ name: string }> }>;
};
type SchemaCatalogConnector = (targetOrg: string, apiVersion: string) => Promise<SchemaCatalogConnection>;

async function connect(targetOrg: string, apiVersion: string): Promise<SchemaCatalogConnection> {
  return (await Org.create({ aliasOrUsername: targetOrg })).getConnection(apiVersion);
}

/** Positive symbol identities for one scan; readiness is verified separately. */
export async function loadTargetSchemaObjectNames(
  targetOrg: string,
  apiVersion: string,
  connector: SchemaCatalogConnector = connect
): Promise<ReadonlySet<string>> {
  if (!targetOrg.trim() || !/^\d+\.0$/.test(apiVersion)) throw new Error('Invalid target schema context');
  const catalog = await (await connector(targetOrg, apiVersion)).describeGlobal();
  if (
    !Array.isArray(catalog.sobjects) ||
    catalog.sobjects.some((item) => typeof item?.name !== 'string' || !/^[A-Za-z][\w]*$/.test(item.name))
  ) {
    throw new Error('Invalid target schema catalog');
  }
  return new Set(catalog.sobjects.map((item) => item.name));
}

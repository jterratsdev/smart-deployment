import type { Connection } from '@salesforce/core';
import type { TargetPermissionFieldLookup } from './target-permission-field-observer.js';

type Definition = { QualifiedApiName: string; EntityDefinition: { QualifiedApiName: string } };
type Grant = { Field: string; SobjectType: string; PermissionsRead: boolean; PermissionsEdit: boolean };

export function createTargetPermissionFieldLookup(connection: Connection): TargetPermissionFieldLookup {
  return async (owner, field) => {
    if (!/^[A-Za-z]\w*$/.test(owner) || !/^[A-Za-z]\w*$/.test(field)) return undefined;
    const identity = `${owner}.${field}`;
    const [definitions, grants] = await Promise.all([
      connection.tooling.query<Definition>(
        `SELECT QualifiedApiName, EntityDefinition.QualifiedApiName FROM FieldDefinition WHERE EntityDefinition.QualifiedApiName = '${owner}' AND QualifiedApiName = '${field}' LIMIT 2`
      ),
      connection.query<Grant>(
        `SELECT Field, SobjectType, PermissionsRead, PermissionsEdit FROM FieldPermissions WHERE SobjectType = '${owner}' AND Field = '${identity}' AND (PermissionsRead = true OR PermissionsEdit = true) LIMIT 1`
      ),
    ]);
    return {
      owner,
      field,
      hasDefinition:
        definitions.done &&
        definitions.records.length === 1 &&
        definitions.records[0].QualifiedApiName === field &&
        definitions.records[0].EntityDefinition?.QualifiedApiName === owner,
      hasGrant:
        grants.done &&
        grants.records.some(
          (grant) =>
            grant.Field === identity &&
            grant.SobjectType === owner &&
            (grant.PermissionsRead === true || grant.PermissionsEdit === true)
        ),
    };
  };
}

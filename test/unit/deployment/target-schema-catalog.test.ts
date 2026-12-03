import { expect } from 'chai';
import { describe, it } from 'mocha';
import { loadTargetSchemaObjectNames } from '../../../src/deployment/target-schema-catalog.js';

describe('target schema catalog', () => {
  it('loads exact names with the requested target and version without caching across calls', async () => {
    const requests: string[][] = [];
    const connector = async (org: string, version: string) => {
      requests.push([org, version]);
      return {
        describeGlobal: async () => ({ sobjects: [{ name: org === 'one' ? 'AsyncApexJob' : 'Organization' }] }),
      };
    };
    expect([...(await loadTargetSchemaObjectNames('one', '67.0', connector))]).to.deep.equal(['AsyncApexJob']);
    expect([...(await loadTargetSchemaObjectNames('two', '66.0', connector))]).to.deep.equal(['Organization']);
    expect(requests).to.deep.equal([
      ['one', '67.0'],
      ['two', '66.0'],
    ]);
  });

  it('rejects unavailable or malformed catalogs instead of inventing names', async () => {
    await Promise.all(
      [
        async () => {
          throw new Error('offline');
        },
        async () => ({ sobjects: [{ name: 'Invalid.Name' }] }),
      ].map(async (describeGlobal) => {
        let error: unknown;
        try {
          await loadTargetSchemaObjectNames('one', '67.0', async () => ({ describeGlobal }));
        } catch (failure) {
          error = failure;
        }
        expect(error).to.be.instanceOf(Error);
      })
    );
  });
});

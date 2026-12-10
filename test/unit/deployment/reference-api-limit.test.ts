import { expect } from 'chai';
import { describe, it } from 'mocha';
import { SfTargetReferenceProvider } from '../../../src/deployment/sf-target-reference-provider.js';
import { NativePageReferenceProvider } from '../../../src/deployment/native-page-reference-provider.js';

describe('Reference resolution API limit diagnostics', () => {
  for (const phase of ['connect', 'identity'])
    it(`stops ${phase} quota failures before native validation without exposing server details`, async () => {
      let validations = 0;
      let descriptions = 0;
      const failure = Object.assign(new Error('secret token, local path and server details'), {
        errorCode: 'REQUEST_LIMIT_EXCEEDED',
      });
      const base = new SfTargetReferenceProvider({
        connect: async () => {
          if (phase === 'connect') throw failure;
          return {
            identity: async () => {
              throw failure;
            },
            describe: async (name) => {
              descriptions++;
              return { name, fields: [] };
            },
            tabs: async () => [],
            matchingRules: async () => ({ records: [], done: true }),
          };
        },
      });
      const provider = new NativePageReferenceProvider([], base, async () => {
        validations++;
        return { succeeded: true, jobId: 'job' };
      });
      let caught: unknown;
      try {
        await provider.resolve(['CustomObject:Account'], 'org', '67.0');
      } catch (error) {
        caught = error;
      }
      expect(caught)
        .to.be.instanceOf(Error)
        .with.property(
          'message',
          'Salesforce API request limit reached (REQUEST_LIMIT_EXCEEDED). Retry when API capacity is available.'
        );
      expect(descriptions).to.equal(0);
      expect(validations).to.equal(0);
    });
});

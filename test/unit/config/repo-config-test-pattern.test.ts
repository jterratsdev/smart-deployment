import { expect } from 'chai';
import { describe, it } from 'mocha';
import { validateRepoConfig } from '../../../src/config/repo-config.js';

describe('testClassPattern repository setting', () => {
  it('accepts an Apex class name template containing the component name', () => {
    expect(() => validateRepoConfig({ testClassPattern: '{name}_Test' })).not.to.throw();
    expect(() => validateRepoConfig({ testClassPattern: 'Verify_{name}' })).not.to.throw();
  });

  for (const testClassPattern of ['FixedName', '', '{name};command', '{name}.Other', '0{name}']) {
    it(`rejects invalid template ${JSON.stringify(testClassPattern)}`, () => {
      expect(() => validateRepoConfig({ testClassPattern })).to.throw('testClassPattern');
    });
  }
});

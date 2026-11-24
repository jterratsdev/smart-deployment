import { expect } from 'chai';
import { describe, it } from 'mocha';
import { normalizeLifecycleOrgId } from '../../../src/deployment/lifecycle-org-id.js';

describe('Lifecycle org identity normalization', () => {
  it('compares short and long identities consistently without discarding case-sensitive characters', () => {
    expect(normalizeLifecycleOrgId('00D000000000001')).to.equal('00D000000000001EAA');
    expect(normalizeLifecycleOrgId('00D000000000001EAA')).to.equal('00D000000000001EAA');
    expect(normalizeLifecycleOrgId('00DA00000000001')).not.to.equal(normalizeLifecycleOrgId('00Da00000000001'));
  });
  it('rejects aliases, missing identities and non-org records', () => {
    for (const value of ['release', '', '005000000000001', '../00D000000000001'])
      expect(() => normalizeLifecycleOrgId(value)).to.throw('identity is invalid');
  });
});

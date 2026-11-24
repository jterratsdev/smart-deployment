import { expect } from 'chai';
import { describe, it } from 'mocha';
import { findConfirmedPublishedVersion } from '../../../src/deployment/published-agent-version.js';

describe('Confirmed published version receipts', () => {
  it('accepts one consistent positive version from a successful result', () => {
    expect(findConfirmedPublishedVersion('{"status":0,"result":{"versionNumber":12,"agentVersion":"12"}}')).to.equal(
      '12'
    );
  });
  it('rejects conflicting, failed, malformed and invalid version responses', () => {
    for (const response of [
      '{"version":1,"result":{"versionNumber":12}}',
      '{"status":1,"result":{"version":12}}',
      '{"result":{"version":"0"}}',
      '{"result":{"version":12,"agentVersion":null}}',
      '{"result":{"version":"--latest"}}',
      '{"result":{"version":"1.5"}}',
      '{"result":{}}',
      'not json',
    ])
      expect(findConfirmedPublishedVersion(response), response).to.equal(undefined);
  });
});

import { expect } from 'chai';
import { describe, it } from 'mocha';
import { SfTargetReferenceProvider } from '../../../src/deployment/sf-target-reference-provider.js';
import { createTargetReportFolderShareObserver } from '../../../src/deployment/target-report-folder-share-observer.js';
import type { ReferenceEvidence } from '../../../src/types/reference-resolution.js';

const username = "reader'quoted@example.invalid";
const reference = `ReportFolderShare:User:${encodeURIComponent(username)}`;
const evidence: ReferenceEvidence = {
  orgId: '00D123',
  principal: '005123',
  apiVersion: '67.0',
  resolver: 'test',
  source: 'User lookup',
  observedAt: '2026-12-03T00:00:00.000Z',
  completeness: 'positive-only',
};

describe('Report folder sharing principals', () => {
  it('verifies dashboard folder users with the same exact identity checks without resolving dashboard execution users', async () => {
    const names: string[] = [];
    const resolver = new SfTargetReferenceProvider({
      connect: async () => ({
        identity: async () => ({ orgId: '00D123', principal: '005123' }),
        describe: async (name) => ({ name, fields: [] }),
        tabs: async () => [],
        matchingRules: async () => ({ records: [], done: true }),
        folderUser: async (name) => {
          names.push(name);
          return [{ Username: name, IsActive: name !== 'inactive' }];
        },
      }),
    });
    const dashboard = `DashboardFolderShare:User:${encodeURIComponent(username)}`;
    const unresolved = [
      'DashboardFolderShare:User:inactive',
      'DashboardFolderShare:Group:Staff',
      'DashboardFolderShare:User:%XX',
      'DashboardFolderShare:User:%20',
      `DashboardUser:${encodeURIComponent(username)}`,
    ];
    const result = await resolver.resolve([reference, dashboard, ...unresolved], 'one', '67.0');
    for (const ref of [reference, dashboard]) {
      expect(result.observations.find((item) => item.reference === ref)?.status).to.equal('target-present');
    }
    for (const ref of unresolved) {
      expect(result.observations.find((item) => item.reference === ref)?.status).to.equal('target-unknown');
    }
    expect(names).to.have.members([username, 'inactive']);
  });

  it('passes the literal username to the lookup and reuses positive evidence only within the observer', async () => {
    const names: string[] = [];
    const observe = createTargetReportFolderShareObserver(async (name) => {
      names.push(name);
      return [{ Username: name, IsActive: true }];
    });
    const results = await Promise.all([observe(reference, evidence), observe(reference, evidence)]);
    expect(names).to.deep.equal([username]);
    expect(results.every((result) => result.status === 'target-present')).to.equal(true);
    expect(results[0].evidence).to.deep.equal(evidence);
  });

  it('does not satisfy missing, inactive, mismatched or ambiguous principals', async () => {
    await Promise.all(
      ['missing', 'inactive', 'mismatched', 'ambiguous', 'unavailable'].map(async (mode) => {
        const observe = createTargetReportFolderShareObserver(async () => {
          if (mode === 'unavailable') throw new Error('not visible');
          const record = {
            Username: mode === 'mismatched' ? 'other@example.invalid' : username,
            IsActive: mode !== 'inactive',
          };
          return mode === 'missing' ? [] : mode === 'ambiguous' ? [record, record] : [record];
        });
        const results = await Promise.all(
          [reference, reference.replace('ReportFolderShare:', 'DashboardFolderShare:')].map((ref) =>
            observe(ref, evidence)
          )
        );
        for (const result of results) {
          expect(result.status, mode).to.equal(mode === 'ambiguous' ? 'ambiguous' : 'target-unknown');
        }
      })
    );
  });

  it('does not query unsupported sharing types or malformed encoded identities', async () => {
    let calls = 0;
    const observe = createTargetReportFolderShareObserver(async () => {
      calls++;
      return [];
    });
    const results = await Promise.all(
      ['ReportFolderShare:Group:Staff', 'ReportFolderShare:User:%XX', 'ReportFolderShare:User:%20'].map((ref) =>
        observe(ref, evidence)
      )
    );
    expect(results.every((result) => result.status === 'target-unknown')).to.equal(true);
    expect(calls).to.equal(0);
  });

  it('routes folder references through the provider and refreshes between target resolutions', async () => {
    let calls = 0;
    const resolver = new SfTargetReferenceProvider({
      connect: async () => ({
        identity: async () => ({ orgId: '00D123', principal: '005123' }),
        describe: async (name) => ({ name, fields: [] }),
        tabs: async () => [],
        matchingRules: async () => ({ records: [], done: true }),
        folderUser: async (name) => (++calls === 1 ? [{ Username: name, IsActive: true }] : []),
      }),
    });
    expect((await resolver.resolve([reference], 'one', '67.0')).observations[0].status).to.equal('target-present');
    expect((await resolver.resolve([reference], 'two', '67.0')).observations[0].status).to.equal('target-unknown');
    expect(calls).to.equal(2);
  });
});

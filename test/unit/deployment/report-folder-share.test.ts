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
  it('resolves a dashboard user only when its exact active identity is the deployment principal', async () => {
    const ref = `DashboardUser:${encodeURIComponent(username)}`;
    const modes = ['self', 'other', 'missing-id', 'inactive', 'mismatch', 'duplicate', 'unavailable'];
    await Promise.all(
      modes.map(async (mode) => {
        const observe = createTargetReportFolderShareObserver(async () => {
          if (mode === 'unavailable') throw new Error('User lookup unavailable');
          const user = {
            Id: mode === 'missing-id' ? undefined : mode === 'other' ? '005OTHER' : evidence.principal,
            Username: mode === 'mismatch' ? 'other' : username,
            IsActive: mode !== 'inactive',
          };
          return mode === 'duplicate' ? [user, user] : [user];
        });
        expect((await observe(ref, evidence)).status, mode).to.equal(
          mode === 'self' ? 'target-present' : mode === 'duplicate' ? 'ambiguous' : 'target-unknown'
        );
      })
    );
  });

  it('routes dashboard users and folder users through the same per-call identity lookup', async () => {
    const names: string[] = [];
    const resolver = new SfTargetReferenceProvider({
      connect: async () => ({
        identity: async () => ({ orgId: '00D123', principal: '005123' }),
        describe: async (name) => ({ name, fields: [] }),
        tabs: async () => [],
        matchingRules: async () => ({ records: [], done: true }),
        folderUser: async (name) => {
          names.push(name);
          return [{ Id: '005123', Username: name, IsActive: name !== 'inactive' }];
        },
      }),
    });
    const dashboard = `DashboardFolderShare:User:${encodeURIComponent(username)}`;
    const dashboardUser = `DashboardUser:${encodeURIComponent(username)}`;
    const unresolved = [
      'DashboardFolderShare:User:inactive',
      'DashboardFolderShare:Group:Staff',
      'DashboardFolderShare:User:%XX',
      'DashboardFolderShare:User:%20',
      'DashboardUser:inactive',
    ];
    const result = await resolver.resolve([reference, dashboard, dashboardUser, ...unresolved], 'one', '67.0');
    for (const ref of [reference, dashboard, dashboardUser]) {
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

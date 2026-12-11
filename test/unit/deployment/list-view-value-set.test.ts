import { expect } from 'chai';
import { describe, it } from 'mocha';
import { matchListViewPredicate } from '../../../src/deployment/list-view-predicate-matcher.js';
import type { ListViewCondition } from '../../../src/deployment/target-list-view-snapshot.js';

describe('List view comma-separated equality values', () => {
  const filter = {
    field: 'OPPORTUNITY.STAGE_NAME',
    operation: 'equals',
    value: 'Proposal/Price Quote,Negotiation/Review',
  };
  const conditions = ['Negotiation/Review', 'Proposal/Price Quote'].map((value) => ({
    field: 'StageName',
    operator: 'equals',
    values: [`'${value}'`],
  }));
  const group: ListViewCondition = { conjunction: 'or', conditions };
  it('binds an exact native OR group independently of value order and unrelated conditions', () => {
    expect(
      matchListViewPredicate([filter], 0, {
        conjunction: 'and',
        conditions: [group, { field: 'Probability', operator: 'greaterThanOrEqualTo', values: ['50'] }],
      })
    ).to.deep.equal({ status: 'matched', field: 'StageName' });
  });
  it('rejects incomplete, extra, mixed-field, AND, duplicate and changed native values', () => {
    const variants: ListViewCondition[] = [
      { conjunction: 'and', conditions },
      { conjunction: 'or', conditions: conditions.slice(0, 1) },
      { conjunction: 'or', conditions: [...conditions, { ...conditions[0], values: ["'Other'"] }] },
      { conjunction: 'or', conditions: [conditions[0], { ...conditions[1], field: 'OtherField' }] },
      { conjunction: 'or', conditions: [conditions[0], conditions[0]] },
      { conjunction: 'or', conditions: [conditions[0], { ...conditions[1], values: ['Proposal/Price Quote'] }] },
    ];
    for (const where of variants) expect(matchListViewPredicate([filter], 0, where).status).to.equal('target-unknown');
  });
  it('retains ambiguity across matching groups and aliases', () => {
    expect(matchListViewPredicate([filter], 0, { conjunction: 'and', conditions: [group, group] }).status).to.equal(
      'ambiguous'
    );
    expect(matchListViewPredicate([filter, { ...filter, field: 'OTHER' }], 0, group).status).to.equal('ambiguous');
  });
  it('rejects unsupported source operations, escapes, empty values and duplicate alternatives', () => {
    for (const changed of [
      { ...filter, operation: 'contains' },
      { ...filter, value: 'A,,B' },
      { ...filter, value: 'A,O\u0027Brien' },
      { ...filter, value: 'A,A' },
    ])
      expect(matchListViewPredicate([changed], 0, group).status).to.equal('target-unknown');
  });
});

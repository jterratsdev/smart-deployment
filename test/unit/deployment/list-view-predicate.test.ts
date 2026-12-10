import { expect } from 'chai';
import { describe, it } from 'mocha';
import { matchListViewPredicate } from '../../../src/deployment/list-view-predicate-matcher.js';
import type { ListViewCondition } from '../../../src/deployment/target-list-view-snapshot.js';

describe('ListView predicate matching', () => {
  const filter = { field: 'ACCOUNT.CREATED_DATE', operation: 'equals', value: 'THIS_WEEK' };
  const predicate = { field: 'CreatedDate', operator: 'equals', values: ['THIS_WEEK'] };

  it('does not rely on predicate order and tolerates distinct implicit conditions', () => {
    const where: ListViewCondition = {
      conjunction: 'and',
      conditions: [{ field: 'IsConverted', operator: 'equals', values: ['false'] }, predicate],
    };
    expect(matchListViewPredicate([filter], 0, where)).to.deep.equal({ status: 'matched', field: 'CreatedDate' });
  });

  for (const [operation, value, nativeOperator, nativeValue] of [
    ['notContain', 'closed', 'notLike', "'%closed%'"],
    ['contains', 'open', 'like', "'%open%'"],
    ['startsWith', 'open', 'like', "'open%'"],
    ['equals', 'en_US', 'equals', "'en_US'"],
    ['greaterOrEqual', '50', 'greaterThanOrEqualTo', '50'],
  ]) {
    it(`matches the exact ${operation} scalar form`, () => {
      expect(
        matchListViewPredicate([{ field: 'ALIAS', operation, value }], 0, {
          field: 'Actual',
          operator: nativeOperator,
          values: [nativeValue],
        })
      ).to.deep.equal({ status: 'matched', field: 'Actual' });
    });
  }

  for (const [operation, value, nativeOperator, nativeValue] of [
    ['equals', '1', 'equals', 'true'],
    ['equals', 'D', 'equals', "'Draft'"],
    ['equals', 'A,B', 'equals', "'A'"],
    ['contains', 'a_b', 'like', "'%a_b%'"],
    ['contains', 'a%b', 'like', "'%a%b%'"],
    ['equals', "O'Brien", 'equals', "'O\\'Brien'"],
    ['equals', 'null', 'equals', 'null'],
    ['equals', 'false', 'equals', 'false'],
    ['includes', 'A', 'includes', "'A'"],
    ['equals', '', 'equals', "''"],
  ]) {
    it(`leaves unsupported conversion ${operation}/${value} unresolved`, () => {
      expect(
        matchListViewPredicate([{ field: 'ALIAS', operation, value }], 0, {
          field: 'Actual',
          operator: nativeOperator,
          values: [nativeValue],
        }).status
      ).to.equal('target-unknown');
    });
  }

  it('rejects ambiguous native predicates and indistinguishable source filters', () => {
    expect(
      matchListViewPredicate([filter], 0, {
        conjunction: 'or',
        conditions: [predicate, { ...predicate, field: 'OtherDate' }],
      }).status
    ).to.equal('ambiguous');
    expect(matchListViewPredicate([filter, { ...filter, field: 'OTHER_DATE' }], 0, predicate).status).to.equal(
      'ambiguous'
    );
  });

  it('keeps boolean conversions ambiguous when another numeric predicate or source filter matches', () => {
    const filters = [{ field: 'ACTIVE', operation: 'equals', value: '1' }];
    const active = { field: 'IsActive', operator: 'equals', values: ['true'] };
    const fields = new Set(['IsActive']);
    expect(
      matchListViewPredicate(
        filters,
        0,
        { conjunction: 'and', conditions: [active, { field: 'Count', operator: 'equals', values: ['1'] }] },
        fields
      ).status
    ).to.equal('ambiguous');
    expect(
      matchListViewPredicate([...filters, { field: 'OTHER', operation: 'equals', value: 'true' }], 0, active, fields)
        .status
    ).to.equal('ambiguous');
    expect(matchListViewPredicate(filters, 0, { ...active, values: ["'true'"] }, fields).status).to.equal(
      'target-unknown'
    );
    expect(
      matchListViewPredicate(
        [{ ...filters[0], operation: 'notEqual' }],
        0,
        { ...active, operator: 'notEquals' },
        fields
      ).status
    ).to.equal('matched');
  });

  it('does not use a partial condition tree or missing condition', () => {
    const malformed = {
      conjunction: 'and',
      conditions: [predicate, { conjunction: 'xor', conditions: [] }],
    } as unknown as ListViewCondition;
    expect(matchListViewPredicate([filter], 0, malformed).status).to.equal('target-unknown');
    expect(matchListViewPredicate([filter], 0, undefined).status).to.equal('target-unknown');
    expect(matchListViewPredicate([filter], 3, predicate).status).to.equal('target-unknown');
  });
});

import { expect } from 'chai';
import { describe, it } from 'mocha';
import { parseReportSummaryFormula } from '../../../src/parsers/report-summary-formula-parser.js';

describe('Report summary formula dependencies', () => {
  it('extracts every summed column and deduplicates arithmetic expressions', () => {
    expect(parseReportSummaryFormula('(AMOUNT_WON:SUM-ACTUAL_COST:SUM) / ACTUAL_COST:SUM')).to.deep.equal([
      'AMOUNT_WON',
      'ACTUAL_COST',
    ]);
    expect(parseReportSummaryFormula('WON:SUM / CLOSED:SUM')).to.deep.equal(['WON', 'CLOSED']);
    expect(parseReportSummaryFormula('Root$Amount__c:SUM / RowCount * 100.0')).to.deep.equal(['Root$Amount__c']);
    expect(parseReportSummaryFormula('- (Object__c.Field__c:SUM + 3)')).to.deep.equal(['Object__c.Field__c']);
    expect(parseReportSummaryFormula('RowCount')).to.deep.equal([]);
  });

  it('rejects unsupported syntax rather than returning partial dependencies', () => {
    for (const formula of [
      '',
      ' ',
      'RowCountField',
      'WON:AVG',
      'WON:SUM + MISSING',
      'IF(RowCount > 0, WON:SUM / RowCount, 0)',
      'B1#AMOUNT:SUM',
      'FORMULA1:SUM + PARENTGROUPVAL(RowCount)',
      'WON:SUM /',
      '(WON:SUM',
      'WON:SUM)',
      '()',
      'WON:SUM RowCount',
      'RowCount(3)',
      '"WON:SUM"',
      'RowCount /* comment */',
      'WON:SUM;OTHER:SUM',
      '1..2',
      '++RowCount',
    ]) {
      expect(parseReportSummaryFormula(formula), formula).to.equal(undefined);
    }
  });
});

import { expect } from 'chai';
import { describe, it } from 'mocha';
import { parseReport } from '../../../src/parsers/report-parser.js';

describe('Report source facts', () => {
  it('retains every report column context without confusing filter values with fields', () => {
    const facts = parseReport(`<Report><reportType>Accounts__c</reportType>
      <columns><field>Account.Contacts$Level__c</field></columns>
      <columns><field>Account.Contacts$Level__c</field></columns>
      <groupingsDown><field>DOWN</field></groupingsDown>
      <groupingsAcross><field>ACROSS</field></groupingsAcross>
      <sortColumn>SORT</sortColumn><timeFrameFilter><dateColumn>DATE</dateColumn></timeFrameFilter>
      <filter><criteriaItems><column>FILTER</column><value>not a field</value></criteriaItems>
      <criteriaItems><column>LEFT</column><columnToColumn>true</columnToColumn><value>RIGHT</value></criteriaItems></filter>
      <chart><groupingColumn>CHART</groupingColumn><secondaryGroupingColumn>SECOND</secondaryGroupingColumn>
      <chartSummaries><column>SUM</column></chartSummaries></chart>
      <buckets><developerName>Bucket</developerName><sourceColumnName>BUCKET_SOURCE</sourceColumnName></buckets>
    </Report>`);
    expect(facts.reportTypes).to.deep.equal(['Accounts__c']);
    expect(facts.columns.map((column) => column.field)).to.have.members([
      'Account.Contacts$Level__c',
      'DOWN',
      'ACROSS',
      'SORT',
      'DATE',
      'FILTER',
      'LEFT',
      'RIGHT',
      'CHART',
      'SECOND',
      'SUM',
      'BUCKET_SOURCE',
    ]);
    expect(facts.columns.every((column) => column.reportType === 'Accounts__c')).to.equal(true);
  });

  it('keeps formulas explicit and distinguishes locally declared calculated columns', () => {
    const facts = parseReport(`<Report><reportType>Opportunity</reportType>
      <aggregates><developerName>FORMULA1</developerName><calculatedFormula>AMOUNT:SUM / RowCount</calculatedFormula></aggregates>
      <columns><field>FORMULA1</field></columns><columns><field>FORMULA2</field></columns>
      <chart><chartSummaries><column>RowCount</column></chartSummaries></chart>
      <buckets><developerName>Bucket1</developerName><sourceColumnName>AMOUNT</sourceColumnName></buckets>
      <groupingsDown><field>Bucket1</field></groupingsDown>
    </Report>`);
    expect(facts.columns.map((column) => column.field)).to.have.members(['FORMULA2', 'AMOUNT']);
    expect(facts.formulas).to.deep.equal([
      { reportType: 'Opportunity', name: 'FORMULA1', expression: 'AMOUNT:SUM / RowCount', kind: 'summary' },
    ]);
  });

  it('does not combine field identities from different report blocks', () => {
    const facts = parseReport(`<Report><reportType>AccountList</reportType><columns><field>NAME</field></columns>
      <blocks><reportType>Opportunity</reportType><columns><field>NAME</field></columns></blocks>
    </Report>`);
    expect(facts.columns).to.have.deep.members([
      { reportType: 'AccountList', field: 'NAME' },
      { reportType: 'Opportunity', field: 'NAME' },
    ]);
  });

  it('rejects malformed roots and incomplete field or formula identities', () => {
    for (const xml of [
      '<Report>',
      '<Other/>',
      '<Report/><Report/>',
      '<Report/>',
      '<Report><reportType>Opportunity</reportType><columns/></Report>',
      '<Report><reportType>Opportunity</reportType><aggregates><developerName>FORMULA1</developerName></aggregates></Report>',
    ]) {
      expect(() => parseReport(xml)).to.throw();
    }
  });
});

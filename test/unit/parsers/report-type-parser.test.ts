import { expect } from 'chai';
import { describe, it } from 'mocha';
import { parseReportTypeDependencies } from '../../../src/parsers/report-type-parser.js';

describe('report type dependencies', () => {
  it('binds direct base fields and retains nested relationship contexts', () => {
    const dependencies = parseReportTypeDependencies(
      'Accounts',
      `<ReportType>
      <baseObject>Account</baseObject>
      <join><relationship>Contacts</relationship><join><relationship>Cases</relationship></join></join>
      <sections><columns><table>Account</table><field>Industry</field></columns>
      <columns><table>Account.Contacts</table><field>Score__c</field></columns>
      <columns><table>Account</table><field>Owner.Name</field></columns></sections>
    </ReportType>`
    );
    expect([...dependencies]).to.have.members([
      'CustomObject:Account',
      'ReportTypeColumn:Accounts:Account:Industry',
      'ReportTypeRelationship:Accounts:Account.Contacts',
      'ReportTypeRelationship:Accounts:Account.Contacts.Cases',
      'ReportTypeColumn:Accounts:Account.Contacts:Score__c',
      'ReportTypeColumn:Accounts:Account:Owner.Name',
    ]);
    expect([...dependencies]).not.to.include('CustomField:Account.Score__c');
  });

  it('rejects invalid XML and incomplete reference identities', () => {
    expect(() => parseReportTypeDependencies('Bad', '<ReportType>')).to.throw('Invalid');
    expect(() => parseReportTypeDependencies('Bad', '<Other/>')).to.throw('baseObject');
    expect(() =>
      parseReportTypeDependencies(
        'Bad',
        '<ReportType><baseObject>Account</baseObject><join><outerJoin>true</outerJoin></join></ReportType>'
      )
    ).to.throw('relationship');
    expect(() =>
      parseReportTypeDependencies(
        'Bad',
        '<ReportType><baseObject>Account</baseObject><sections><columns><field>Name</field></columns></sections></ReportType>'
      )
    ).to.throw('table and field');
  });
});

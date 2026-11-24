import { expect } from 'chai';
import { describe, it } from 'mocha';
import { parseApexClass } from '../../../src/parsers/apex-class-parser.js';

describe('Apex test metadata', () => {
  it('extracts class-level testFor targets, including namespaced components', () => {
    const result = parseApexClass(
      'BehaviorSpec.cls',
      `
      @IsTest(SeeAllData=false testFor='ApexClass:Service, ApexTrigger:AccountTrigger,ApexClass:ns.Other,Invalid')
      private class BehaviorSpec { @IsTest static void verify() {} }
    `
    );
    expect(result.testMetadata?.isTestClass).to.equal(true);
    expect(result.testMetadata?.testFor).to.deep.equal([
      'ApexClass:Service',
      'ApexTrigger:AccountTrigger',
      'ApexClass:ns.Other',
    ]);
  });

  it('does not interpret annotation-looking strings or comments as tests', () => {
    const result = parseApexClass(
      'LatestService.cls',
      `
      /* @IsTest(testFor='ApexClass:Service') */
      public class LatestService { String sample = '@IsTest'; String legacy = 'testMethod'; }
    `
    );
    expect(result.testMetadata?.isTestClass).to.equal(false);
    expect(result.testMetadata?.testFor).to.deep.equal([]);
  });

  it('does not accept method-level testFor as class linkage', () => {
    const result = parseApexClass(
      'BehaviorSpec.cls',
      `
      @IsTest private class BehaviorSpec {
        @IsTest(testFor='ApexClass:Service') static void verify() {}
      }
    `
    );
    expect(result.testMetadata?.testFor).to.deep.equal([]);
  });

  it('recognizes legacy testMethod syntax', () => {
    expect(
      parseApexClass('Legacy.cls', 'private class Legacy { static testMethod void verify() {} }').testMetadata
        ?.isTestClass
    ).to.equal(true);
  });
});

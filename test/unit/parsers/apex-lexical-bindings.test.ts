import { expect } from 'chai';
import { describe, it } from 'mocha';
import { parseApexClass } from '../../../src/parsers/apex-class-parser.js';

function references(code: string): string[] {
  return parseApexClass('Example.cls', code).dependencies.map((dependency) =>
    dependency.namespace ? `${dependency.namespace}.${dependency.className}` : dependency.className
  );
}

describe('Apex lexical dependency bindings', () => {
  it('does not treat members after indexed receivers as static classes', () => {
    const result = references(`public class Example {
      void run(List<Opportunity> opps) {
        opps[0].OpportunityLineItems.size();
        opps [ 1 ] . OpportunityLineItems . size();
        opps[0]?.OpportunityLineItems.size();
        opps[0].Children[1].Grandchildren.size();
        RealService.run();
      }
    }`);
    expect(result).not.to.include.members(['OpportunityLineItems', 'Grandchildren']);
    expect(result).to.include('RealService');
  });

  it('does not treat chained call or parenthesized result members as static classes', () => {
    const result = references(`public class Example {
      void run() {
        Factory.create().Children.size();
        Factory.create() . Children . size();
        (Factory.create()).Children.size();
        Factory.create()?.Children.size();
        OtherFactory.create().Grandchildren.size();
      }
    }`);
    expect(result).not.to.include.members(['Children', 'Grandchildren']);
    expect(result).to.include.members(['Factory', 'OtherFactory']);
  });

  it('keeps actual namespaced calls with whitespace and calls inside index expressions', () => {
    const result = references(`public class Example {
      void run(List<Opportunity> opps) {
        opps[IndexProvider.next()].OpportunityLineItems.size();
        vendor . RealService . run();
        vendor.OtherService.run();
        UnknownService.run();
      }
    }`);
    expect(result).not.to.include('OpportunityLineItems');
    expect(result).to.include.members(['IndexProvider', 'vendor.RealService', 'vendor.OtherService', 'UnknownService']);
  });

  it('binds each generic parameter without consuming later parameter declarations', () => {
    const result = references(`public class Example {
      void assertEvents(List<String> expectedEvents, List<String> actualEvents,
        Set<Schema.SObjectType> expectedTypes, Set<Schema.SObjectType> actualTypes) {
        expectedEvents.size(); actualEvents.size(); expectedTypes.size(); actualTypes.size();
      }
    }`);
    expect(result).to.deep.equal([]);
  });

  it('keeps nested generic parameters visible only in their declaring method', () => {
    const firstMethod = `
      void first(Map<String,List<Foo>> records, Map<String,Map<String,List<Foo>>> candidates,
        List<Account> accountsToInsert) {
        records.clear(); candidates.clear(); accountsToInsert.clear();
        RealWorker.run();
      }
    `;
    expect(references(`public class Example { ${firstMethod} }`)).not.to.include.members([
      'records',
      'candidates',
      'accountsToInsert',
    ]);
    const result = parseApexClass(
      'Example.cls',
      `public class Example { ${firstMethod}
      void second() { records.run(); candidates.run(); accountsToInsert.run(); }
    }`
    );
    const calls = result.dependencies.filter((dependency) => dependency.type === 'static_method');
    expect(calls.map((dependency) => dependency.className)).to.deep.equal([
      'RealWorker',
      'records',
      'candidates',
      'accountsToInsert',
    ]);
  });

  it('binds comma-separated declarations past constructor and collection initializers', () => {
    const result = references(`public class Example {
      void run() {
        String[] addresses = new String[]{}, subjects = new String[]{}, messages = new String[]{};
        Account acct1 = new Account(Name = 'One', Site = 'Here'), acct2 = new Account(Name = 'Two');
        subjects.clear(); messages.clear(); acct2.clone();
      }
    }`);
    expect(result.filter((name) => ['subjects', 'messages', 'acct2'].includes(name))).to.deep.equal([]);
  });

  it('keeps initializer commas separate from declarations and respects method/block scope', () => {
    const result = parseApexClass(
      'Example.cls',
      `public class Example {
      void first() {
        Worker first = Factory.make(1, UnknownFactory.make()), second, third = new Worker();
        Map<String,Worker> values = new Map<String,Worker>(), otherValues = new Map<String,Worker>();
        second.run(); third.run(); otherValues.clear();
        { Worker nestedFirst, nestedSecond; nestedSecond.run(); }
        nestedSecond.run();
      }
      void other() { second.run(); third.run(); otherValues.run(); }
    }`
    );
    const calls = result.dependencies.filter((dependency) => dependency.type === 'static_method');
    expect(calls.map((dependency) => dependency.className)).to.deep.equal([
      'Factory',
      'UnknownFactory',
      'nestedSecond',
      'second',
      'third',
      'otherValues',
    ]);
    expect(result.dependencies.some((dependency) => dependency.className === 'Worker')).to.equal(true);
  });

  it('does not bind an initializer argument as a declared variable', () => {
    const result = references(`public class Example {
      void run() {
        Worker first = Factory.make(1, LooksLikeVariable);
        LooksLikeVariable.run();
      }
    }`);
    expect(result).to.include('LooksLikeVariable');
  });

  it('keeps DML and switch syntax out of declaration types', () => {
    const result = references(`public class Example {
      void run() {
        customService service;
        insert rows; update rows; upsert rows; delete rows; undelete rows;
        merge mainAccount duplicateAccount; upsert rows ExternalKey__c;
        switch on gradeText { when 'A' { service.run(); } }
      }
    }`);
    expect(result).not.to.include.members([
      'insert',
      'update',
      'upsert',
      'delete',
      'undelete',
      'merge',
      'on',
      'mainAccount',
      'rows',
    ]);
    expect(result).to.include('customService');
  });

  it('binds generic protected fields inherited from another local type', () => {
    const result = references(`public class Example {
      private abstract class NamespacedAttributeMap { protected Map<String,Object> values; }
      public class FieldsMap extends NamespacedAttributeMap {
        public List<Schema.SObjectField> values() {
          return (List<Schema.SObjectField>) values.values();
        }
      }
    }`);
    expect(result).not.to.include('values');
  });

  it('does not share inherited fields with unrelated classes or use inaccessible private fields', () => {
    const result = references(`public class Example {
      class Base { protected Map<String,Object> shared; private String secret; }
      class Child extends Base { void run() { shared.clear(); secret.run(); } }
      class Unrelated { void run() { shared.run(); } }
    }`);
    expect(result).to.include.members(['shared', 'secret']);
  });

  it('bounds nested foreach variables to unbraced body statements', () => {
    const body = `
      void run(List<Schema.FieldSet> fieldSets) {
        for(Schema.FieldSet fieldSet : fieldSets)
          for(Schema.FieldSetMember fieldSetMember : fieldSet.getFields())
            add(fieldSetMember.getFieldPath());
      }`;
    expect(references(`public class Example { ${body} }`)).not.to.include.members(['fieldSet', 'fieldSetMember']);
    const result = parseApexClass(
      'Example.cls',
      `public class Example { ${body}
      void other() { fieldSet.run(); fieldSetMember.run(); }
    }`
    );
    const calls = result.dependencies.filter((dependency) => dependency.type === 'static_method');
    expect(calls.map((dependency) => dependency.className)).to.deep.equal(['fieldSet', 'fieldSetMember']);
  });
  it('does not parse inline SOQL WHERE as a variable type, while retaining Apex bind calls', () => {
    const result = references(`public class Example {
      public void run() {
        Opportunity opp = [SELECT Id FROM Opportunity WHERE isClosed=false AND Name=:CustomFilter.name()];
        RealService service;
      }
    }`);
    expect(result).not.to.include('WHERE');
    expect(result).to.include.members(['CustomFilter', 'RealService', 'Opportunity']);
  });

  it('binds array parameters and uppercase fields used by real retrieve sources', () => {
    const result = references(`public class Example {
      private static final fflib_ApexMocks MY_MOCKS = new fflib_ApexMocks();
      public static void sendMail(String [] addresses, String[] subjects) {
        Integer count = addresses.size();
        subjects.clear();
        MY_MOCKS.startStubbing();
        UnknownService.run();
      }
    }`);
    expect(result).not.to.include.members(['addresses', 'subjects', 'MY_MOCKS']);
    expect(result).to.include.members(['fflib_ApexMocks', 'UnknownService']);
  });

  it('limits variable visibility to its declaring method or block', () => {
    const result = parseApexClass(
      'Example.cls',
      `public class Example {
      void first(String[] SharedName) { SharedName.clear(); }
      void second() { SharedName.run(); }
      void third() { { String NestedName; NestedName.trim(); } NestedName.run(); }
    }`
    );
    const calls = result.dependencies.filter((dependency) => dependency.type === 'static_method');
    expect(calls.map((dependency) => dependency.className)).to.deep.equal(['SharedName', 'NestedName']);
  });

  it('retains custom type prerequisites when uppercase and parameter receivers bind as instances', () => {
    const result = references(`public class Example {
      private lowerCaseService SERVICE;
      void run(CustomWorker[] workers) { SERVICE.run(); workers.clear(); }
    }`);
    expect(result).to.include.members(['lowerCaseService', 'CustomWorker']);
    expect(result).not.to.include.members(['SERVICE', 'workers']);
  });

  it('recognizes implicit value only within a property setter', () => {
    const result = parseApexClass(
      'Example.cls',
      `public class Example {
      public String name { get; set { String trimmed = value.trim(); } }
      void run() { value.customOperation(); }
    }`
    );
    expect(result.dependencies.filter((dependency) => dependency.type === 'static_method')).to.have.lengthOf(1);
    expect(result.dependencies[0].className).to.equal('value');
  });

  it('keeps nested interface references local, including type-literal receivers', () => {
    const result = references(`public class Example {
      private interface JSONParserEvents {}
      public interface IContactService {}
      public class Parser implements JSONParserEvents {}
      void run() {
        IContactService.class.getName();
        ExternalContract.class.getName();
        External.IContactService.class.getName();
      }
    }`);
    expect(result).not.to.include.members(['JSONParserEvents', 'IContactService', 'IContactService.class']);
    expect(result).to.include.members(['ExternalContract', 'External.IContactService']);
  });

  it('does not extract types from literal strings and preserves Type.forName dependencies', () => {
    const result = references(`public class Example {
      void run() {
        String text = 'new FakeClass(); FakeType x; class FakeInner {}';
        Type.forName('DynamicWorker');
        new ActualWorker();
      }
    }`);
    expect(result).not.to.include.members(['FakeClass', 'FakeType']);
    expect(result).to.include.members(['DynamicWorker', 'ActualWorker']);
  });

  it('recognizes documented platform symbols without trusting arbitrary namespace members', () => {
    const result = references(`public class Example implements Queueable {
      void execute(System.QueueableContext context) {
        RestRequest request = new RestRequest();
        Cache.Org.getPartition('local');
        Cache.UnknownThing.run();
        CustomNamespace.RestRequest.run();
        CustomNamespace.Queueable.run();
      }
    }`);
    expect(result).not.to.include.members(['RestRequest', 'Queueable', 'Cache.Org']);
    expect(result).to.include.members([
      'Cache.UnknownThing',
      'CustomNamespace.RestRequest',
      'CustomNamespace.Queueable',
    ]);
  });
});

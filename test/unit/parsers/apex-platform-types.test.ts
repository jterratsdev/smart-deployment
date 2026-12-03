import { expect } from 'chai';
import { describe, it } from 'mocha';
import { isStandardClass } from '../../../src/parsers/apex-class-names.js';
import { parseApexClass } from '../../../src/parsers/apex-class-parser.js';

const platformTypes = [
  'AggregateResult',
  'EventBus.ChangeEventHeader',
  'AccessLevel',
  'Continuation',
  'InstallHandler',
  'JSONToken',
  'Network',
  'QueueableContext',
  'RestContext',
  'Schedulable',
  'Security',
  'SObjectAccessDecision',
  'StaticResourceCalloutMock',
  'URL',
  'UUID',
  'WebServiceCallout',
  'EventBus',
  'InstallContext',
  'Iterator',
  'Savepoint',
  'IllegalArgumentException',
  'JSONException',
  'NoAccessException',
  'SecurityException',
  'ChildRelationship',
  'Auth.AuthConfiguration',
  'Dom.Document',
  'Dom.XmlNode',
  'ConnectApi.NavigationMenu',
  'ConnectApi.NavigationMenuItem',
  'ConnectApi.NavigationMenuItemCollection',
];

describe('exact Apex platform types', () => {
  it('does not treat qualified constructors as calls on a namespace receiver', () => {
    const result = parseApexClass(
      'Example.cls',
      `public class Example {
      void run() {
        Object auth = new Auth.AuthConfiguration();
        Object document = new Dom.Document();
        Object custom = new vendor.CustomService();
        Object spaced = new vendor . SpacedService();
        Object uppercase = NEW vendor.UpperService();
      }
    }`
    );
    expect(result.dependencies.map((dependency) => `${dependency.namespace}.${dependency.className}`)).to.deep.equal([
      'vendor.CustomService',
      'vendor.SpacedService',
      'vendor.UpperService',
    ]);
  });
  for (const typeName of platformTypes) {
    it(`recognizes ${typeName} without suppressing custom namespace types`, () => {
      expect(isStandardClass(typeName)).to.equal(true);
      expect(isStandardClass(typeName.toLowerCase())).to.equal(true);
      expect(isStandardClass(`vendor.${typeName}`)).to.equal(false);
      const result = parseApexClass(
        'Example.cls',
        `public class Example { ${typeName} platformValue; vendor.${typeName} customValue; }`
      );
      expect(result.dependencies.map((dependency) => `${dependency.namespace}.${dependency.className}`)).to.deep.equal([
        `vendor.${typeName}`,
      ]);
    });
  }

  it('recognizes RestContext-owned property receivers without suppressing custom namespaces', () => {
    const result = parseApexClass(
      'Example.cls',
      `public class Example {
      void run() {
        RestContext.request.params.get('key');
        System.RestContext.request.params.get('key');
        vendor.RestContext.request.params.get('key');
        UnknownService.run();
      }
    }`
    );
    expect(
      result.dependencies.map((dependency) =>
        dependency.namespace ? `${dependency.namespace}.${dependency.className}` : dependency.className
      )
    ).to.deep.equal(['vendor.RestContext.request.params', 'UnknownService']);
  });

  it('does not authorize arbitrary members of platform namespaces or similarly named types', () => {
    for (const name of [
      'Auth',
      'Dom',
      'ConnectApi',
      'Auth.UnknownType',
      'EventBus.UnknownType',
      'AggregateResultHelper',
      'ChangeEventHeader',
      'Dom.UnknownType',
      'ConnectApi.UnknownType',
      'RestContextHelper',
      'pkg__Handler',
    ]) {
      expect(isStandardClass(name), name).to.equal(false);
    }
  });
});

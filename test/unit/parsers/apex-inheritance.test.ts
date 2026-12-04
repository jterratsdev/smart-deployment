import { expect } from 'chai';
import { describe, it } from 'mocha';
import { parseApexClass } from '../../../src/parsers/apex-class-parser.js';

describe('Apex nested inheritance', () => {
  it('retains every external superclass without attributing nested inheritance to the outer class', () => {
    const parsed = parseApexClass(
      'Outer.cls',
      'public class Outer { private class First extends Parent {} private class Second extends OtherParent {} }'
    );
    expect(parsed.extends).to.equal(undefined);
    expect(
      parsed.dependencies
        .filter((dependency) => dependency.type === 'extends')
        .map((dependency) => dependency.className)
    ).to.have.members(['Parent', 'OtherParent']);
  });

  it('preserves outer inheritance and filters locally declared parents', () => {
    const parsed = parseApexClass(
      'Outer.cls',
      'public class Outer extends Base { private virtual class Local {} private class First extends Local {} private class Second extends External {} }'
    );
    expect(parsed.extends).to.equal('Base');
    expect(
      parsed.dependencies
        .filter((dependency) => dependency.type === 'extends')
        .map((dependency) => dependency.className)
    ).to.have.members(['Base', 'External']);
  });
});

import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { expect } from 'chai';
import { afterEach, beforeEach, describe, it } from 'mocha';
import { parseApexClassComponent } from '../../../src/services/scanners/code-metadata-scanner.js';

describe('Inherited Apex nested types', () => {
  let root: string;
  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'apex-inherited-'));
  });
  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  async function scan(source: string, parent = 'public virtual class Parent { public interface IDML {} }') {
    await fs.writeFile(path.join(root, 'Outer.cls'), source);
    await fs.writeFile(path.join(root, 'Parent.cls'), parent);
    const errors: string[] = [];
    const result = await parseApexClassComponent(path.join(root, 'Outer.cls'), {
      readFile: fs.readFile,
      fileExists: async (file) =>
        fs.stat(file).then(
          () => true,
          () => false
        ),
      shouldIgnore: () => false,
      errors,
    });
    expect(errors).to.deep.equal([]);
    return result!;
  }

  it('binds an inherited interface to its source owner and keeps strict inheritance ordering', async () => {
    const result = await scan(
      'public class Outer { private class Derived extends Parent { public Derived(IDML dml) {} } }'
    );
    expect([...result.dependencies]).to.deep.equal(['ApexClass:Parent']);
    expect(result.dependencyDetails?.[0].executionConstraint).to.equal('must-exist-before');
  });

  it('retains the external reference when the same name is also used outside the subclass', async () => {
    const result = await scan(
      'public class Outer { IDML externalValue; private class Derived extends Parent { public Derived(IDML dml) {} } }'
    );
    expect([...result.dependencies]).to.have.members(['ApexClass:Parent', 'ApexClass:IDML']);
  });

  for (const parent of [
    'public virtual class Parent { private interface IDML {} }',
    'public virtual class Parent { public class Container { public interface IDML {} } }',
  ]) {
    it(`does not bind inaccessible declarations in ${parent}`, async () => {
      const result = await scan('public class Outer extends Parent { IDML value; }', parent);
      expect([...result.dependencies]).to.have.members(['ApexClass:Parent', 'ApexClass:IDML']);
    });
  }

  it('does not mistake a local superclass for an unrelated file with the same name', async () => {
    const result = await scan(
      'public class Outer { private virtual class Parent {} private class Derived extends Parent { IDML value; } }'
    );
    expect([...result.dependencies]).to.deep.equal(['ApexClass:IDML']);
  });
});

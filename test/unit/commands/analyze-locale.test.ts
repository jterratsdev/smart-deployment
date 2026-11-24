import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { expect } from 'chai';
import { afterEach, beforeEach, describe, it } from 'mocha';
import Analyze from '../../../src/commands/analyze.js';
import { resolveCommandLocale } from '../../../src/i18n/command-locale.js';

describe('Analyze localized command output', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'sd-locale-'));
    await mkdir(path.join(root, 'force-app/main/default/classes'), { recursive: true });
    await writeFile(
      path.join(root, 'sfdx-project.json'),
      JSON.stringify({
        packageDirectories: [{ path: 'force-app', default: true }],
        sourceApiVersion: '67.0',
      })
    );
    await writeFile(path.join(root, 'force-app/main/default/classes/Hello.cls'), 'public class Hello {}');
    await writeFile(path.join(root, '.smart-deployment.json'), JSON.stringify({ locale: 'es-MX' }));
  });
  afterEach(async () => rm(root, { recursive: true, force: true }));

  async function run(locale: string) {
    const command = new Analyze([], {} as never);
    const output: string[] = [];
    const io = command as unknown as {
      parse: () => Promise<unknown>;
      log: (message: string) => void;
      warn: (message: string) => void;
    };
    io.parse = async () => ({ flags: { locale, 'source-path': root } });
    io.log = (message) => output.push(message);
    io.warn = (message) => output.push(message);
    return { result: await command.run(), output };
  }

  it('changes human output but preserves the command JSON result', async () => {
    const english = await run('en');
    const spanish = await run('es');
    expect(english.output.join('\n')).to.include('Analyzing metadata');
    expect(spanish.output.join('\n')).to.include('Analizando metadatos');
    expect(spanish.output.join('\n')).to.include('Se encontraron 1 componentes');
    expect(JSON.stringify(spanish.result)).to.equal(JSON.stringify(english.result));
  });

  it('finds project locale when invoked from a nested source directory', async () => {
    expect(await resolveCommandLocale(undefined, path.join(root, 'force-app/main/default/classes'))).to.equal('es');
    expect(await resolveCommandLocale('de', root)).to.equal('de');
  });
});

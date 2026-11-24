import { expect } from 'chai';
import { describe, it } from 'mocha';
import { CATALOGS, ENGLISH_MESSAGES } from '../../../src/i18n/catalogs.js';
import { createTranslator, resolveLocale } from '../../../src/i18n/messages.js';

describe('Offline message catalogs', () => {
  it('resolves explicit, project and POSIX environment precedence without lower-priority override', () => {
    const environment = { LC_ALL: 'fr_FR.UTF-8', LC_MESSAGES: 'de_DE', LANG: 'ja_JP' };
    expect(resolveLocale({ explicit: 'es_MX.UTF-8', project: 'pt-BR', environment })).to.equal('es');
    expect(resolveLocale({ project: 'pt-BR', environment })).to.equal('pt');
    expect(resolveLocale({ environment })).to.equal('fr');
    expect(resolveLocale({ environment: { ...environment, LC_ALL: '' } })).to.equal('de');
    expect(resolveLocale({ environment: { LANG: 'ja_JP.UTF-8' } })).to.equal('ja');
    expect(resolveLocale({ explicit: 'xx', project: 'es', environment })).to.equal('en');
  });

  it('falls back deterministically for malformed, unsupported and absent locales', () => {
    for (const explicit of ['../../es', 'es;echo', 'es_verylong', 'C', 'POSIX', 'zh_CN', 'constructor']) {
      expect(resolveLocale({ explicit, environment: {} }), explicit).to.equal('en');
    }
    expect(resolveLocale({ environment: {} })).to.equal('en');
  });

  it('preserves technical interpolation bytes, including braces, dollar signs and Unicode', () => {
    const path = 'C:\\部署\\{error}\\$&-Name__c.json';
    for (const locale of Object.keys(CATALOGS) as Array<keyof typeof CATALOGS>) {
      expect(createTranslator(locale)('reportSaved', { path, format: 'json' })).to.include(path);
    }
    expect(createTranslator('es')('failed', { error: 'Invalid type: Namespace.Foo__c {path} $&' })).to.equal(
      'Error en el análisis: Invalid type: Namespace.Foo__c {path} $&'
    );
  });

  it('uses the English entry when a localized catalog is missing a message', () => {
    expect(createTranslator('es', {})('found', { components: 2, dependencies: 3 })).to.equal(
      '✅ Found 2 components with 3 dependencies'
    );
  });

  it('keeps message IDs and interpolation tokens in parity across all six catalogs', () => {
    for (const catalog of Object.values(CATALOGS)) {
      expect(Object.keys(catalog).sort()).to.deep.equal(Object.keys(ENGLISH_MESSAGES).sort());
      for (const id of Object.keys(ENGLISH_MESSAGES) as Array<keyof typeof ENGLISH_MESSAGES>) {
        expect(catalog[id].match(/\{\w+\}/g) ?? [], id).to.deep.equal(ENGLISH_MESSAGES[id].match(/\{\w+\}/g) ?? []);
      }
    }
  });
});

import { expect } from 'chai';
import { describe, it } from 'mocha';
import { parseFlow } from '../../../src/parsers/flow-parser.js';

const action = (name: string, type = 'externalService'): string =>
  `<actionCalls><actionType>${type}</actionType><actionName>${name}</actionName></actionCalls>`;

describe('Flow external service dependencies', () => {
  it('retains exact action identities and their registration separately from Apex actions', () => {
    const parsed = parseFlow('Example.flow-meta.xml', `<Flow>${action('BankServiceV2.addAccount')}</Flow>`);
    expect(parsed.apexActions).to.be.empty;
    expect(parsed.dependencies).to.deep.equal([
      { type: 'external_service_action', name: 'BankServiceV2.addAccount', reference: 'BankServiceV2' },
    ]);
  });

  it('deduplicates external actions without conflating different operations or action types', () => {
    const xml = `<Flow>${action('Bank.add')}${action('Bank.add')}${action('Bank.update')}${action(
      'Bank.add',
      'apex'
    )}</Flow>`;
    const parsed = parseFlow('Example.flow-meta.xml', xml);
    expect(parsed.apexActions).to.deep.equal(['Bank.add']);
    expect(parsed.dependencies.map((dependency) => dependency.type)).to.deep.equal([
      'apex_action',
      'external_service_action',
      'external_service_action',
    ]);
  });

  it('retains an unqualified action without guessing its registration', () => {
    const parsed = parseFlow('Example.flow-meta.xml', `<Flow>${action('Unqualified')}</Flow>`);
    expect(parsed.dependencies).to.deep.equal([{ type: 'external_service_action', name: 'Unqualified' }]);
  });

  it('rejects an external service action without a name instead of dropping its prerequisite', () => {
    expect(() => parseFlow('Example.flow-meta.xml', `<Flow>${action('')}</Flow>`)).to.throw('Failed to parse Flow');
  });
});

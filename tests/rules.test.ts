import { describe, expect, it } from 'vitest';
import { evaluate } from '../src/detector/rules';
import type { Transaction } from '../src/detector/types';

// Fixed "now" so tests always give the same result
const NOW = new Date('2026-12-05T12:00:00Z');
let counter = 0;

// --- Helper: create a test transaction ---
// overrides: change only the fields you need
// secondsAgo: how long before NOW it happened
function tx(overrides: Partial<Transaction> = {}, secondsAgo = 0): Transaction {
  counter++;
  return {
    id: `tx-${counter}`,
    accountIban: 'AT611904300234573201',
    counterpartyIban: 'AT022011100000000001',
    amount: 25,
    currency: 'EUR',
    merchant: 'Kaffeehaus',
    category: 'restaurants',
    country: 'AT',
    timestamp: new Date(NOW.getTime() - secondsAgo * 1000).toISOString(),
    ...overrides,
  };
}

// --- Helper: return only the rule names, e.g. ['LARGE_AMOUNT'] ---
const rulesOf = (t: Transaction, history: Transaction[]) =>
  evaluate(t, history).map((a) => a.rule);

describe('fraud rules', () => {
  it('ordinary coffee payment raises no alerts', () => {
    const history = [tx({}, 3600), tx({}, 7200), tx({}, 9000)];
    expect(evaluate(tx(), history)).toEqual([]);
  });

  describe('LARGE_AMOUNT', () => {
    it('fires at exactly the limit', () => {
      expect(rulesOf(tx({ amount: 10_000 }), [])).toContain('LARGE_AMOUNT');
    });
    it('does not fire just below the limit', () => {
      expect(rulesOf(tx({ amount: 9_999.99 }), [])).not.toContain('LARGE_AMOUNT');
    });
  });

  describe('HIGH_VELOCITY', () => {
    it('fires on the 6th transaction within 60 seconds', () => {
      const history = [5, 10, 20, 30, 40].map((s) => tx({}, s));
      expect(rulesOf(tx(), history)).toContain('HIGH_VELOCITY');
    });
    it('ignores transactions outside the window', () => {
      const history = [5, 10, 20, 120, 300].map((s) => tx({}, s));
      expect(rulesOf(tx(), history)).not.toContain('HIGH_VELOCITY');
    });
  });

  describe('NEW_COUNTRY', () => {
    it('fires for a country the account never used', () => {
      const history = [tx({}, 100), tx({}, 200), tx({}, 300)];
      expect(rulesOf(tx({ country: 'BR' }), history)).toContain('NEW_COUNTRY');
    });
    it('does not fire when there is too little history to judge', () => {
      expect(rulesOf(tx({ country: 'BR' }), [tx({}, 100)])).not.toContain('NEW_COUNTRY');
    });
    it('does not fire for a country seen before', () => {
      const history = [tx({ country: 'DE' }, 100), tx({}, 200), tx({}, 300)];
      expect(rulesOf(tx({ country: 'DE' }), history)).not.toContain('NEW_COUNTRY');
    });
  });

  describe('STRUCTURING', () => {
    it('fires on the 3rd payment just below 10,000 EUR', () => {
      const history = [tx({ amount: 9_500 }, 600), tx({ amount: 9_800 }, 1200)];
      const alerts = evaluate(tx({ amount: 9_900 }), history);
      expect(alerts.map((a) => a.rule)).toContain('STRUCTURING');
      expect(alerts.find((a) => a.rule === 'STRUCTURING')?.severity).toBe('high');
    });
    it('does not fire on a single payment below the limit', () => {
      expect(rulesOf(tx({ amount: 9_900 }), [])).not.toContain('STRUCTURING');
    });
  });
});
import { describe, expect, it } from 'vitest';
import { evaluate } from '../src/detector/rules';
import { createAccounts, generate } from '../src/generator/fake';
import { isValidIban } from '../src/shared/iban';
import type { Transaction } from '../src/detector/types';

/** Predictable "random" numbers: same seed -> same sequence every run. */
function seeded(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 2 ** 32;
    return seed / 2 ** 32;
  };
}

describe('transaction generator', () => {
  // All generated customers must have valid IBANs
  it('creates valid Austrian IBANs', () => {
    const accounts = createAccounts(20, seeded(1));
    expect(accounts).toHaveLength(20);
    accounts.forEach((iban) => {
      expect(iban.startsWith('AT')).toBe(true);
      expect(isValidIban(iban)).toBe(true);
    });
  });

  // With suspicious rate 0 we must get only normal payments
  it('produces only normal transactions when suspicious rate is 0', () => {
    const rng = seeded(2);
    const accounts = createAccounts(5, rng);
    for (let i = 0; i < 200; i++) {
      const { scenario, transactions } = generate(accounts, 0, rng);
      expect(scenario).toBe('normal');
      expect(transactions).toHaveLength(1);
      expect(transactions[0].amount).toBeGreaterThan(0);
      expect(transactions[0].amount).toBeLessThan(10_000);
    }
  });

  // Generator + rules together: every injected pattern must be detected
  it('every injected pattern is caught by the rules (no database needed)', () => {
    const rng = seeded(3);
    const accounts = createAccounts(3, rng);
    const base = new Date('2026-12-05T10:00:00Z').getTime();

    // Warm-up: a few hours of normal activity at home in Austria
    const warmUp = new Map<string, Transaction[]>();
    for (let i = 0; i < 30; i++) {
      const { transactions } = generate(accounts, 0, rng, new Date(base + i * 300_000));
      for (const t of transactions) {
        warmUp.set(t.accountIban, [...(warmUp.get(t.accountIban) ?? []), { ...t, country: 'AT' }]);
      }
    }

    // Inject 200 suspicious events and check each one is flagged
    const missed: string[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const { scenario, transactions } = generate(accounts, 1, rng, new Date(base + 3 * 3600_000));
      seen.add(scenario);
      let history = [...(warmUp.get(transactions[0].accountIban) ?? [])];
      let flagged = false;
      for (const t of transactions) {
        if (evaluate(t, history).length > 0) flagged = true;
        history = [...history, t];
      }
      if (!flagged) missed.push(scenario);
    }

    expect(seen).toEqual(new Set(['large', 'burst', 'foreign', 'structuring']));
    expect(missed).toEqual([]);
  });
});
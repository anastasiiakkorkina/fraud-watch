import { randomUUID } from 'node:crypto';
import { makeAustrianIban } from '../shared/iban';
import type { Transaction } from '../detector/types';

/** Random source. Normally Math.random, but tests can pass a predictable one. */
export type Rng = () => number;

// --- Reference data ---
// Public Austrian bank codes (BLZ), used only to make IBANs look realistic
const BANK_CODES = ['20111', '32000', '12000', '14000', '19043'];

// Typical merchants with a realistic price range in EUR
const MERCHANTS = [
  { name: 'Supermarkt Wien', category: 'groceries', min: 4, max: 120 },
  { name: 'Wiener Linien', category: 'transport', min: 2.4, max: 365 },
  { name: 'OEBB', category: 'transport', min: 9, max: 140 },
  { name: 'Elektro Markt', category: 'electronics', min: 20, max: 1500 },
  { name: 'Online Shop EU', category: 'online', min: 5, max: 400 },
  { name: 'Kaffeehaus', category: 'restaurants', min: 3.5, max: 60 },
  { name: 'Apotheke', category: 'health', min: 4, max: 90 },
  { name: 'Wien Energie', category: 'utilities', min: 40, max: 220 },
];

const NEIGHBOUR_COUNTRIES = ['DE', 'IT', 'CZ', 'HU', 'SK'];
const FAR_COUNTRIES = ['US', 'BR', 'TH', 'AE', 'ZA', 'SG'];

// Kinds of events the generator can produce
export type Scenario = 'normal' | 'large' | 'burst' | 'foreign' | 'structuring';

// --- Small helpers ---
// Pick a random element from a list
const pick = <T>(rng: Rng, items: readonly T[]): T =>
  items[Math.floor(rng() * items.length)];

// Random amount between min and max, rounded to cents
const between = (rng: Rng, min: number, max: number) =>
  Math.round((min + rng() * (max - min)) * 100) / 100;

// --- Create customer accounts ---
export function createAccounts(count: number, rng: Rng = Math.random): string[] {
  return Array.from({ length: count }, () => {
    const account = String(Math.floor(rng() * 1e11)).padStart(11, '0');
    return makeAustrianIban(pick(rng, BANK_CODES), account);
  });
}

// --- One ordinary transaction ---
function baseTx(rng: Rng, account: string, now: Date): Transaction {
  const merchant = pick(rng, MERCHANTS);
  return {
    id: randomUUID(),
    accountIban: account,
    counterpartyIban: makeAustrianIban(
      pick(rng, BANK_CODES),
      String(Math.floor(rng() * 1e11)).padStart(11, '0'),
    ),
    amount: between(rng, merchant.min, merchant.max),
    currency: 'EUR',
    merchant: merchant.name,
    category: merchant.category,
    // 90% at home in Austria, 10% in a neighbouring country
    country: rng() < 0.9 ? 'AT' : pick(rng, NEIGHBOUR_COUNTRIES),
    timestamp: now.toISOString(),
  };
}

/**
 * Generates one "event": usually one normal transaction,
 * sometimes a suspicious pattern (which can be several transactions).
 */
export function generate(
  accounts: string[],
  suspiciousRate: number,
  rng: Rng = Math.random,
  now: Date = new Date(),
): { scenario: Scenario; transactions: Transaction[] } {
  const account = pick(rng, accounts);

  // ---------- Most of the time: a normal payment ----------
  if (rng() >= suspiciousRate) {
    return { scenario: 'normal', transactions: [baseTx(rng, account, now)] };
  }

  // ---------- Sometimes: inject a suspicious pattern ----------
  const scenario = pick<Scenario>(rng, ['large', 'burst', 'foreign', 'structuring']);

  switch (scenario) {
    // One huge wire transfer -> should trigger LARGE_AMOUNT
    case 'large': {
      const tx = baseTx(rng, account, now);
      return {
        scenario,
        transactions: [{ ...tx, amount: between(rng, 10_000, 50_000), 
            merchant: 'Wire Transfer', category: 'transfer' }],
      };
    }

    // 7 small online payments within a few seconds -> HIGH_VELOCITY
    case 'burst': {
      const txs = Array.from({ length: 7 }, (_, i) => ({
        ...baseTx(rng, account, new Date(now.getTime() + i * 500)),
        merchant: 'Online Shop EU',
        category: 'online',
        amount: between(rng, 1, 30),
      }));
      return { scenario, transactions: txs };
    }

    // Payment from a far-away country -> NEW_COUNTRY
    case 'foreign': {
      const tx = baseTx(rng, account, now);
      return { scenario, transactions: [{ ...tx, country: pick(rng, FAR_COUNTRIES) }] };
    }

    // 3 deposits just below 10,000 EUR -> STRUCTURING
    case 'structuring':
    default: {
      const txs = Array.from({ length: 3 }, (_, i) => ({
        ...baseTx(rng, account, new Date(now.getTime() + i * 1000)),
        amount: between(rng, 9_000, 9_990),
        merchant: 'Cash Deposit',
        category: 'transfer',
      }));
      return { scenario, transactions: txs };
    }
  }
}
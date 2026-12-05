import type { Alert, Transaction } from '../detector/types';

/**
 * Rule-based fraud detection.
 * Every rule is a pure function: same input -> same output.
 */

export interface RuleConfig {
  largeAmount: number;              // single payment >= this is suspicious
  velocityCount: number;            // more than this many payments...
  velocityWindowSec: number;        // ...within this many seconds
  structuringMin: number;           // payments just below the limit:
  structuringMax: number;           //   between min and max...
  structuringCount: number;         //   ...repeated this many times
  minHistoryForCountryRule: number; // need this much history to judge "new country"
}

export const defaultRuleConfig: RuleConfig = {
  largeAmount: 10_000,
  velocityCount: 5,
  velocityWindowSec: 60,
  structuringMin: 9_000,
  structuringMax: 10_000,
  structuringCount: 3,
  minHistoryForCountryRule: 3,
};

// Format money for messages: 9500 -> "9500.00 EUR"
const eur = (n: number) => `${n.toFixed(2)} EUR`;

/**
 * Checks one transaction against all rules.
 * @param tx       the new transaction
 * @param history  earlier transactions of the SAME account (e.g. last 24h)
 * @returns        list of alerts (empty = transaction looks fine)
 * cfg is for testing only, in production we always use defaultRuleConfig
 */
export function evaluate(
  tx: Transaction,
  history: Transaction[],
  cfg: RuleConfig = defaultRuleConfig,
): Alert[] {
  const alerts: Alert[] = [];
  const txTime = new Date(tx.timestamp).getTime();

  // ---------- Rule 1: one very large payment ----------
  if (tx.amount >= cfg.largeAmount) {
    alerts.push({
      transactionId: tx.id,
      rule: 'LARGE_AMOUNT',
      severity: 'high',
      reason: `Amount ${eur(tx.amount)} is at or above the limit of ${eur(cfg.largeAmount)}`,
    });
  }

  // ---------- Rule 2: too many payments in a short time ----------
  const windowStart = txTime - cfg.velocityWindowSec * 1000;
  const recent = history.filter((h) => {
    const t = new Date(h.timestamp).getTime();
    return t >= windowStart && t <= txTime;
  });
  const countInWindow = recent.length + 1; // +1 = the current transaction
  if (countInWindow > cfg.velocityCount) {
    alerts.push({
      transactionId: tx.id,
      rule: 'HIGH_VELOCITY',
      severity: 'medium',
      reason: `${countInWindow} transactions within ${cfg.velocityWindowSec}s (limit ${cfg.velocityCount})`,
    });
  }

  // ---------- Rule 3: payment from a country never used before ----------
  // Only if we know enough history, otherwise every new customer would be flagged
  if (
    history.length >= cfg.minHistoryForCountryRule &&
    !history.some((h) => h.country === tx.country)
  ) {
    alerts.push({
      transactionId: tx.id,
      rule: 'NEW_COUNTRY',
      severity: 'medium',
      reason: `First transaction from country ${tx.country} for this account`,
    });
  }

  // ---------- Rule 4: structuring ----------
  // Several payments just below 10,000 EUR to avoid the large-amount check
  const inStructuringRange = (amount: number) =>
    amount >= cfg.structuringMin && amount < cfg.structuringMax;

  if (inStructuringRange(tx.amount)) {
    const similar = history.filter((h) => inStructuringRange(h.amount)).length + 1;
    if (similar >= cfg.structuringCount) {
      alerts.push({
        transactionId: tx.id,
        rule: 'STRUCTURING',
        severity: 'high',
        reason: `${similar} payments between ${eur(cfg.structuringMin)} and ${eur(cfg.structuringMax)} — possible split to stay under the limit`,
      });
    }
  }

  return alerts;
}
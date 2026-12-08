import pg from 'pg';
import { config } from './config';
import type { Alert, Transaction } from '../detector/types';

// --- Connection pool: reuses up to 5 open DB connections ---
export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 5 });

// --- Shape of a row as it comes from Postgres (snake_case columns) ---
interface TxRow {
  id: string;
  account_iban: string;
  counterparty_iban: string;
  amount: string; // NUMERIC comes back as a string (to avoid precision loss)
  currency: 'EUR';
  merchant: string;
  category: string;
  country: string;
  ts: Date;
}

// --- Convert a DB row into our Transaction type ---
export function rowToTransaction(r: TxRow): Transaction {
  return {
    id: r.id,
    accountIban: r.account_iban,
    counterpartyIban: r.counterparty_iban,
    amount: Number(r.amount),
    currency: r.currency,
    merchant: r.merchant,
    category: r.category,
    country: r.country,
    timestamp: r.ts.toISOString(),
  };
}

// --- Earlier transactions of one account in the last 24 hours ---
export async function getHistory(accountIban: string, before: string): Promise<Transaction[]> {
  const { rows } = await pool.query<TxRow>(
    `SELECT * FROM transactions
      WHERE account_iban = $1
        AND ts <= $2
        AND ts > $2::timestamptz - INTERVAL '24 hours'
      ORDER BY ts DESC
      LIMIT 500`,
    [accountIban, before],
  );
  return rows.map(rowToTransaction);
}

// --- Save a transaction and its alerts together (all or nothing) ---
export async function saveResult(tx: Transaction, alerts: Alert[]): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO transactions
         (id, account_iban, counterparty_iban, amount, currency, merchant, category, country, ts)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (id) DO NOTHING`,
      [tx.id, tx.accountIban, tx.counterpartyIban, tx.amount, tx.currency,
        tx.merchant, tx.category, tx.country, tx.timestamp],
    );
    for (const a of alerts) {
      await client.query(
        `INSERT INTO alerts (transaction_id, rule, severity, reason) VALUES ($1,$2,$3,$4)`,
        [a.transactionId, a.rule, a.severity, a.reason],
      );
    }
    await client.query('COMMIT');   // everything succeeded -> save
  } catch (err) {
    await client.query('ROLLBACK'); // something failed -> undo everything
    throw err;
  } finally {
    client.release();               // give the connection back to the pool
  }
}
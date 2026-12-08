import path from 'node:path';
import express from 'express';
import { config } from '../shared/config';
import { pool } from '../shared/db';
import { maskIban } from '../shared/iban';

const app = express();

// --- Serve the dashboard (index.html) from the public folder ---
app.use(express.static(path.join(__dirname, 'public')));

// --- Read ?limit=... safely: only whole numbers 1..200, otherwise default ---
function limitParam(raw: unknown, fallback = 50, max = 200): number {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? Math.min(n, max) : fallback;
}

// ---------- GET /health: is the service alive and can it reach the DB? ----------
app.get('/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok' });
  } catch {
    res.status(503).json({ status: 'error', reason: 'database unavailable' });
  }
});

// ---------- GET /api/stats: numbers for the dashboard tiles ----------
app.get('/api/stats', async (_req, res, next) => {
  try {
    // Run the three queries in parallel
    const [totals, byRule, lastMinute] = await Promise.all([
      pool.query(`SELECT
                    (SELECT COUNT(*) FROM transactions)::int AS transactions,
                    (SELECT COUNT(*) FROM alerts)::int AS alerts,
                    (SELECT COUNT(DISTINCT transaction_id) FROM alerts)::int AS flagged_transactions`),
      pool.query(`SELECT rule, COUNT(*)::int AS count FROM alerts GROUP BY rule ORDER BY count DESC`),
      pool.query(`SELECT COUNT(*)::int AS count FROM transactions WHERE created_at > now() - INTERVAL '1 minute'`),
    ]);
    const t = totals.rows[0];
    res.json({
      totalTransactions: t.transactions,
      totalAlerts: t.alerts,
      flaggedTransactions: t.flagged_transactions,
      flaggedPercent: t.transactions ? +(100 * t.flagged_transactions / t.transactions).toFixed(2) : 0,
      transactionsLastMinute: lastMinute.rows[0].count,
      alertsByRule: byRule.rows,
    });
  } catch (err) {
    next(err); // pass the error to the error handler at the bottom
  }
});

// ---------- GET /api/alerts?limit=50: latest alerts with their transaction ----------
app.get('/api/alerts', async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT a.id, a.rule, a.severity, a.reason, a.created_at,
              t.id AS transaction_id, t.account_iban, t.amount, t.merchant, t.country, t.ts
         FROM alerts a JOIN transactions t ON t.id = a.transaction_id
        ORDER BY a.created_at DESC, a.id DESC
        LIMIT $1`,
      [limitParam(req.query.limit)],
    );
    res.json(rows.map((r) => ({
      id: r.id,
      rule: r.rule,
      severity: r.severity,
      reason: r.reason,
      createdAt: r.created_at,
      transaction: {
        id: r.transaction_id,
        account: maskIban(r.account_iban), // never expose full account numbers
        amount: Number(r.amount),
        merchant: r.merchant,
        country: r.country,
        timestamp: r.ts,
      },
    })));
  } catch (err) {
    next(err);
  }
});

// ---------- GET /api/transactions?limit=50: latest transactions ----------
app.get('/api/transactions', async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT t.id, t.account_iban, t.amount, t.merchant, t.category, t.country, t.ts,
              EXISTS (SELECT 1 FROM alerts a WHERE a.transaction_id = t.id) AS flagged
         FROM transactions t ORDER BY t.ts DESC LIMIT $1`,
      [limitParam(req.query.limit)],
    );
    res.json(rows.map((r) => ({
      id: r.id,
      account: maskIban(r.account_iban),
      amount: Number(r.amount),
      merchant: r.merchant,
      category: r.category,
      country: r.country,
      timestamp: r.ts,
      flagged: r.flagged,
    })));
  } catch (err) {
    next(err);
  }
});

// ---------- Error handler: log details, return a generic message ----------
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[api] request failed', err);
  res.status(500).json({ error: 'internal error' });
});

// ---------- Start the server ----------
const server = app.listen(config.port, () => {
  console.log(`[api] listening on http://localhost:${config.port}`);
});

// ---------- Graceful shutdown ----------
async function shutdown(): Promise<void> {
  console.log('[api] shutting down');
  server.close();
  await pool.end();
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
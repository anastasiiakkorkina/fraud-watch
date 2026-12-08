import { Redis } from 'ioredis';
import { config } from '../shared/config';
import { createAccounts, generate } from './fake';
import { maskIban } from '../shared/iban';

const redis = new Redis(config.redisUrl);
const accounts = createAccounts(config.accountCount);
const intervalMs = Math.max(10, Math.round(1000 / config.txPerSecond));

let sent = 0;

// --- Generate one event and publish its transactions to the stream ---
async function tick(): Promise<void> {
  const { scenario, transactions } = generate(accounts, config.suspiciousRate);
  for (const tx of transactions) {
    // MAXLEN ~ 10000: keep the stream from growing forever
    await redis.xadd(config.streamKey, 'MAXLEN', '~', '10000', '*', 'data', JSON.stringify(tx));
    sent++;
  }
  if (scenario !== 'normal') {
    console.log(`[generator] injected "${scenario}" pattern (${transactions.length} tx) 
        for ${maskIban(transactions[0].accountIban)}`);
  }
}

// --- Run tick() every intervalMs milliseconds ---
const timer = setInterval(() => {
  tick().catch((err) => console.error('[generator] failed to publish', err));
}, intervalMs);

const stats = setInterval(() => console.log(`[generator] ${sent} transactions sent`), 10_000);

console.log(`[generator] started: ${config.txPerSecond} tx/s, ${accounts.length} accounts, 
    suspicious rate ${config.suspiciousRate}`);

// --- Graceful shutdown ---
async function shutdown(): Promise<void> {
  console.log('[generator] shutting down');
  clearInterval(timer);
  clearInterval(stats);
  await redis.quit();
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
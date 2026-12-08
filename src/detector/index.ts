import { Redis } from 'ioredis';
import { config } from '../shared/config';
import { getHistory, pool, saveResult } from '../shared/db';
import type { Transaction } from './types';
import { evaluate } from './rules';
import { maskIban } from '../shared/iban';

const redis = new Redis(config.redisUrl);
let running = true;
let processed = 0;
let alerted = 0;

// --- Create the consumer group (only the first time) ---
async function ensureGroup(): Promise<void> {
  try {
    // "0" = start from the beginning of the stream, so nothing published before startup is lost.
    // MKSTREAM creates the stream if the generator has not written anything yet.
    await redis.xgroup('CREATE', config.streamKey, config.consumerGroup, '0', 'MKSTREAM');
    console.log(`[detector] created consumer group "${config.consumerGroup}"`);
  } catch (err) {
    // BUSYGROUP = group already exists -> that's fine
    // err instanceof is used for type narrowing, so we can safely access err.message. It is a runtime check, not a compile-time check.
    if (!(err instanceof Error && err.message.includes('BUSYGROUP'))) throw err;
  }
}

// --- Process one message: load history -> check rules -> save -> acknowledge ---
async function handle(id: string, fields: string[]): Promise<void> {
  const dataIndex = fields.indexOf('data');
  const tx = JSON.parse(fields[dataIndex + 1]) as Transaction;

  const history = await getHistory(tx.accountIban, tx.timestamp);
  const alerts = evaluate(tx, history);
  await saveResult(tx, alerts);

  // Acknowledge ONLY after the result is safely stored
  await redis.xack(config.streamKey, config.consumerGroup, id);

  processed++;
  if (alerts.length > 0) {
    alerted++;
    // [detector] ALERT ${alerts.map((a) means that we are logging the rules that triggered alerts for this transaction. 
    // We map over the alerts array to extract the rule names and join them with a comma for better readability in the log message.
        console.log(`[detector] ALERT ${alerts.map((a) => a.rule).join(', ')} -> 
        ${maskIban(tx.accountIban)}, ${tx.amount} EUR, ${tx.country}`);
  }
}

// --- Read up to 50 messages from the stream ---
async function readBatch(startId: '0' | '>'): Promise<number> {
  // "0" = messages delivered earlier but never acknowledged (e.g. after a crash)
  // ">" = new messages
  const res = (await redis.xreadgroup(
    'GROUP', config.consumerGroup, config.consumerName,
    'COUNT', 50,
    'BLOCK', 5000,
    'STREAMS', config.streamKey, startId,
  )) as [string, [string, string[]][]][] | null;

  if (!res) return 0; // nothing arrived within 5 seconds
  const messages = res[0][1];
  for (const [id, fields] of messages) {
    try {
      await handle(id, fields);
    } catch (err) {
      console.error(`[detector] failed to process message ${id}`, err);
    }
  }
  return messages.length;
}

// --- Main loop ---
async function main(): Promise<void> {
  await ensureGroup();

  // 1) First finish anything left over from a previous run
  while (running && (await readBatch('0')) > 0) { /* drain pending */ }

  console.log('[detector] listening for transactions');
  // flagged ${alerted} is logged every 10 seconds, so we can see if the detector is working and how many alerts it has raised.
  setInterval(() => console.log(`[detector] processed ${processed}, flagged ${alerted}`), 10_000).unref();

  // 2) Then process new messages forever
  while (running) {
    await readBatch('>');
  }
}

// --- Graceful shutdown: close connections cleanly on Ctrl+C / docker stop ---
async function shutdown(): Promise<void> {
  console.log('[detector] shutting down');
  running = false;
  redis.disconnect();
  await pool.end();
  process.exit(0);
}

// --- Start the app ---
// SIGTERM = docker stop, SIGINT = Ctrl+C. In both cases we want to close the DB connection and Redis cleanly.
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

main().catch((err) => {
  console.error('[detector] fatal error', err);
  process.exit(1);
});
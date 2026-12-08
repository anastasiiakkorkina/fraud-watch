// --- Read a number from an environment variable (with a fallback) ---
function num(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (Number.isNaN(value)) throw new Error(`Env var ${name} must be a number, got "${raw}"`);
  return value;
}

// --- All settings of the app in one place ---
// Defaults work for local development (Docker Compose ports on localhost)
export const config = {
  redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://fraud:fraud@localhost:5433/fraud',
  port: num('PORT', 3000),

  // Redis Stream settings
  // streamKey = name of the stream, consumerGroup = name of the group, consumerName = name of this instance
  streamKey: process.env.STREAM_KEY ?? 'transactions',
  consumerGroup: 'detector',
  consumerName: process.env.HOSTNAME ?? 'detector-1',

  // Generator settings
  txPerSecond: num('TX_PER_SECOND', 2),
  suspiciousRate: num('SUSPICIOUS_RATE', 0.08),
  accountCount: num('ACCOUNT_COUNT', 150),
};
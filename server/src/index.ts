import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { config } from './config.js';
import { pool, redisCmd, redisSub } from './db/index.js';
import { runMigrationsAndSeed } from './db/migrate.js';
import { startDemoSimulator, stopDemoSimulator } from './engine/simulator.js';
import { authRouter } from './routes/auth.js';
import { matchesRouter } from './routes/matches.js';

const app = express();

app.use(cors());
app.use(express.json());

app.get('/api/health', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    await pool.query('SELECT 1');
    res.status(200).json({ status: 'ok' });
  } catch (err) {
    next(err);
  }
});

app.use('/api/auth', authRouter);
app.use('/api/matches', matchesRouter);

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error('[server] Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

async function start(): Promise<void> {
  await runMigrationsAndSeed();

  if (redisCmd) {
    try {
      const pong = await redisCmd.ping();
      console.log(`[redis] Ping response: ${pong}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`[redis] Ping failed (continuing degraded): ${message}`);
    }
  } else {
    console.log('[redis] REDIS_URL unset; running without Redis.');
  }

  startDemoSimulator(2500);

  const server = app.listen(config.port, '0.0.0.0', () => {
    console.log(`[server] Listening on http://0.0.0.0:${config.port}`);
  });

  const shutdown = async (signal: string) => {
    console.log(`[server] Received ${signal}, shutting down...`);
    stopDemoSimulator();
    server.close(async () => {
      await Promise.allSettled([
        pool.end(),
        redisCmd?.quit() ?? Promise.resolve(),
        redisSub?.quit() ?? Promise.resolve(),
      ]);
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

start().catch((err) => {
  console.error('[server] Fatal startup error:', err);
  process.exit(1);
});

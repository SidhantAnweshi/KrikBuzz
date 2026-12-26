import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { pool } from '../db/index.js';
import { scorePrediction, type PredictionBucket } from '../engine/predictions.js';
import { requireAuth } from '../middleware/auth.js';
import { publishMatchEvent } from '../ws/hub.js';

export const predictionsRouter = Router();

const createPredictionSchema = z.object({
  innings: z.number({ error: 'Innings must be 1 or 2' }).int().min(1).max(2),
  over: z.number({ error: 'Over must be a positive integer' }).int().min(1),
  bucket: z.enum(['0-5', '6-10', '11+'], {
    error: 'Bucket must be one of: 0-5, 6-10, 11+',
  }),
});

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  points: number;
  totalPredictions: number;
  exactHits: number;
}

export async function getMatchLeaderboard(matchId: string): Promise<LeaderboardEntry[]> {
  const result = await pool.query<{
    user_id: string;
    name: string;
    points: string;
    total_predictions: string;
    exact_hits: string;
  }>(
    `SELECT
       p.user_id,
       u.name,
       COALESCE(SUM(COALESCE(p.points_awarded, 0)), 0) AS points,
       COUNT(*) AS total_predictions,
       COUNT(*) FILTER (WHERE p.points_awarded = 10) AS exact_hits
     FROM predictions p
     JOIN users u ON u.id = p.user_id
     WHERE p.match_id = $1
     GROUP BY p.user_id, u.name
     ORDER BY points DESC, exact_hits DESC, u.name ASC`,
    [matchId]
  );

  return result.rows.map((row, idx) => ({
    rank: idx + 1,
    userId: row.user_id,
    name: row.name,
    points: Number(row.points),
    totalPredictions: Number(row.total_predictions),
    exactHits: Number(row.exact_hits),
  }));
}

export async function scoreCompletedOver(
  matchId: string,
  cycleId: number,
  innings: number,
  overNum: number,
  totalRuns: number
): Promise<void> {
  const client = await pool.connect();
  let updatedCount = 0;

  try {
    await client.query('BEGIN');

    const pendingRes = await client.query<{
      id: string;
      bucket: PredictionBucket;
    }>(
      `SELECT id, bucket
       FROM predictions
       WHERE match_id = $1
         AND cycle_id = $2
         AND innings = $3
         AND over_num = $4
         AND points_awarded IS NULL
       FOR UPDATE`,
      [matchId, cycleId, innings, overNum]
    );

    for (const row of pendingRes.rows) {
      const points = scorePrediction(row.bucket, totalRuns);
      await client.query(
        `UPDATE predictions
         SET points_awarded = $1
         WHERE id = $2`,
        [points, row.id]
      );
      updatedCount += 1;
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  if (updatedCount > 0) {
    const leaderboard = await getMatchLeaderboard(matchId);
    await publishMatchEvent(matchId, {
      type: 'leaderboard',
      matchId,
      leaderboard,
    });
  }
}

predictionsRouter.post(
  '/:id/predictions',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    const matchId = String(req.params.id);
    const parsed = createPredictionSchema.safeParse(req.body);
    if (!parsed.success) {
      const msg = parsed.error.issues
        .map((i) => (i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message))
        .join('; ');
      res.status(400).json({ error: msg });
      return;
    }

    const { innings, over, bucket } = parsed.data;
    const userId = req.user!.id;
    const client = await pool.connect();

    try {
      await client.query('BEGIN');

      // FOR SHARE lets concurrent fan predictions proceed while serializing against emitNextBall's FOR UPDATE.
      const matchRes = await client.query<{
        id: string;
        cycle_id: number;
        max_overs: number;
        current_innings: number;
        current_over: number;
      }>(
        `SELECT id, cycle_id, max_overs, current_innings, current_over
         FROM matches
         WHERE id = $1
         FOR SHARE`,
        [matchId]
      );

      const match = matchRes.rows[0];
      if (!match) {
        await client.query('ROLLBACK');
        res.status(404).json({ error: 'Match not found' });
        return;
      }

      const maxOvers = Number(match.max_overs);
      if (over > maxOvers) {
        await client.query('ROLLBACK');
        res.status(400).json({ error: `Over must be between 1 and ${maxOvers}` });
        return;
      }

      const cycleId = Number(match.cycle_id);
      const currentInnings = Number(match.current_innings);
      const currentOver = Number(match.current_over);

      if (
        innings < currentInnings ||
        (innings === currentInnings && over < currentOver)
      ) {
        await client.query('ROLLBACK');
        res.status(409).json({ error: 'Over already started or completed' });
        return;
      }

      const ballExistsRes = await client.query(
        `SELECT 1
         FROM balls
         WHERE match_id = $1 AND cycle_id = $2 AND innings = $3 AND over_num = $4
         LIMIT 1`,
        [matchId, cycleId, innings, over]
      );

      if ((ballExistsRes.rowCount ?? 0) > 0) {
        await client.query('ROLLBACK');
        res.status(409).json({ error: 'Over already started or completed' });
        return;
      }

      const insertRes = await client.query<{
        id: string;
        match_id: string;
        cycle_id: number;
        innings: number;
        over_num: number;
        bucket: PredictionBucket;
        points_awarded: number | null;
        created_at: Date;
      }>(
        `INSERT INTO predictions (match_id, cycle_id, user_id, innings, over_num, bucket)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, match_id, cycle_id, innings, over_num, bucket, points_awarded, created_at`,
        [matchId, cycleId, userId, innings, over, bucket]
      );

      await client.query('COMMIT');
      const row = insertRes.rows[0];
      res.status(201).json({
        prediction: {
          id: row.id,
          matchId: row.match_id,
          cycleId: Number(row.cycle_id),
          innings: Number(row.innings),
          over: Number(row.over_num),
          bucket: row.bucket,
          pointsAwarded: row.points_awarded === null ? null : Number(row.points_awarded),
          createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
        },
      });
    } catch (err) {
      await client.query('ROLLBACK');
      const pgErr = err as { code?: string };
      if (pgErr.code === '23505') {
        res.status(409).json({ error: 'Prediction already submitted for this over' });
        return;
      }
      next(err);
    } finally {
      client.release();
    }
  }
);

predictionsRouter.get(
  '/:id/leaderboard',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const matchId = String(req.params.id);
      const existsRes = await pool.query(`SELECT 1 FROM matches WHERE id = $1`, [matchId]);
      if ((existsRes.rowCount ?? 0) === 0) {
        res.status(404).json({ error: 'Match not found' });
        return;
      }

      const leaderboard = await getMatchLeaderboard(matchId);
      res.status(200).json({ leaderboard });
    } catch (err) {
      next(err);
    }
  }
);

predictionsRouter.get(
  '/:id/predictions/me',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const matchId = String(req.params.id);
      const matchRes = await pool.query<{ cycle_id: number }>(
        `SELECT cycle_id FROM matches WHERE id = $1`,
        [matchId]
      );
      const match = matchRes.rows[0];
      if (!match) {
        res.status(404).json({ error: 'Match not found' });
        return;
      }

      const rowsRes = await pool.query<{
        id: string;
        match_id: string;
        cycle_id: number;
        innings: number;
        over_num: number;
        bucket: PredictionBucket;
        points_awarded: number | null;
        created_at: Date;
      }>(
        `SELECT id, match_id, cycle_id, innings, over_num, bucket, points_awarded, created_at
         FROM predictions
         WHERE match_id = $1 AND cycle_id = $2 AND user_id = $3
         ORDER BY innings ASC, over_num ASC`,
        [matchId, Number(match.cycle_id), req.user!.id]
      );

      res.status(200).json({
        predictions: rowsRes.rows.map((row) => ({
          id: row.id,
          matchId: row.match_id,
          cycleId: Number(row.cycle_id),
          innings: Number(row.innings),
          over: Number(row.over_num),
          bucket: row.bucket,
          pointsAwarded: row.points_awarded === null ? null : Number(row.points_awarded),
          createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
        })),
      });
    } catch (err) {
      next(err);
    }
  }
);

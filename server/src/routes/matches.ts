import { Router, type NextFunction, type Request, type Response } from 'express';
import { pool } from '../db/index.js';
import {
  computeInningsScorecard,
  formatBallRow,
  type BallRow,
  type MatchMeta,
} from '../engine/cricket.js';
import { emitNextBall } from '../engine/simulator.js';
import { requireAdmin, requireAuth } from '../middleware/auth.js';

export const matchesRouter = Router();

matchesRouter.get('/', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const matchRes = await pool.query<MatchMeta>(
      `SELECT id, title, team_a, team_b, max_overs, status, cycle_id,
              current_innings, current_over, last_seq, batting_team, bowling_team
       FROM matches
       ORDER BY id = 'demo' DESC, id ASC`
    );

    const matches = await Promise.all(
      matchRes.rows.map(async (m) => {
        const currentInnings = Number(m.current_innings) as 1 | 2;
        const ballsRes = await pool.query<BallRow>(
          `SELECT *
           FROM balls
           WHERE match_id = $1 AND cycle_id = $2 AND innings = $3
           ORDER BY seq ASC`,
          [m.id, Number(m.cycle_id), currentInnings]
        );

        const scorecard = computeInningsScorecard(
          ballsRes.rows,
          currentInnings,
          m.batting_team,
          m.bowling_team
        );

        return {
          id: m.id,
          title: m.title,
          teamA: m.team_a,
          teamB: m.team_b,
          maxOvers: Number(m.max_overs),
          status: m.status,
          cycleId: Number(m.cycle_id),
          battingTeam: m.batting_team,
          bowlingTeam: m.bowling_team,
          scorecard: {
            runs: scorecard.runs,
            wickets: scorecard.wickets,
            overs: scorecard.overs,
            runRate: scorecard.runRate,
            currentInnings,
            currentOver: Number(m.current_over),
            lastSeq: Number(m.last_seq),
          },
        };
      })
    );

    res.status(200).json({ matches });
  } catch (err) {
    next(err);
  }
});

matchesRouter.get('/:id/balls', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const matchId = String(req.params.id);
    const sinceRaw = req.query.since;
    let since = 0;

    if (sinceRaw !== undefined) {
      if (typeof sinceRaw !== 'string' || !/^\d+$/.test(sinceRaw)) {
        res.status(400).json({ error: 'Query parameter "since" must be a non-negative integer' });
        return;
      }
      since = Number.parseInt(sinceRaw, 10);
      if (!Number.isSafeInteger(since) || since < 0) {
        res.status(400).json({ error: 'Query parameter "since" must be a non-negative integer' });
        return;
      }
    }

    const existsRes = await pool.query<{ id: string }>(
      `SELECT id FROM matches WHERE id = $1`,
      [matchId]
    );
    if (existsRes.rowCount === 0) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }

    const ballsRes = await pool.query<BallRow>(
      `SELECT *
       FROM balls
       WHERE match_id = $1 AND seq > $2
       ORDER BY seq ASC`,
      [matchId, since]
    );

    res.status(200).json({ balls: ballsRes.rows.map(formatBallRow) });
  } catch (err) {
    next(err);
  }
});

matchesRouter.post(
  '/:id/simulate',
  requireAuth,
  requireAdmin,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const matchId = String(req.params.id);
      const existsRes = await pool.query<{ id: string }>(
        `SELECT id FROM matches WHERE id = $1`,
        [matchId]
      );
      if (existsRes.rowCount === 0) {
        res.status(404).json({ error: 'Match not found' });
        return;
      }

      const event = await emitNextBall(matchId);
      res.status(200).json({ ball: event.ball, scorecard: event.scorecard });
    } catch (err) {
      next(err);
    }
  }
);

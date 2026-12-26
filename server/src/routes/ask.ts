import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { answerMatchQuestion } from '../ai/ask.js';
import { pool } from '../db/index.js';
import { createSlidingWindowRateLimiter } from '../middleware/rateLimit.js';

export const askRouter = Router();

const askSchema = z.object({
  question: z
    .string({ error: 'Question is required' })
    .trim()
    .min(2, { error: 'Question must be at least 2 characters' })
    .max(300, { error: 'Question must be 300 characters or fewer' }),
});

const askRateLimiter = createSlidingWindowRateLimiter({
  windowMs: 60_000,
  maxRequests: 15,
  keyPrefix: 'krikbuzz:rl:ask',
  keyGenerator: (req) =>
    req.user?.id ??
    (req.headers['x-real-ip'] as string | undefined) ??
    req.ip ??
    'anon',
  errorMessage: 'Rate limit exceeded. Max 15 questions per minute.',
});

askRouter.post(
  '/:id/ask',
  askRateLimiter,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const matchId = String(req.params.id);
      const parsed = askSchema.safeParse(req.body);
      if (!parsed.success) {
        const msg = parsed.error.issues
          .map((i) => (i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message))
          .join('; ');
        res.status(400).json({ error: msg });
        return;
      }

      const result = await answerMatchQuestion(matchId, parsed.data.question);
      if (!result) {
        res.status(404).json({ error: 'Match not found' });
        return;
      }

      res.status(200).json({ answer: result.answer });
    } catch (err) {
      next(err);
    }
  }
);

askRouter.get(
  '/:id/summaries',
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
        summary_text: string;
        highlights: string[];
        created_at: Date;
      }>(
        `SELECT id, match_id, cycle_id, innings, summary_text, highlights, created_at
         FROM innings_summaries
         WHERE match_id = $1 AND cycle_id = $2
         ORDER BY innings ASC`,
        [matchId, Number(match.cycle_id)]
      );

      res.status(200).json({
        summaries: rowsRes.rows.map((r) => ({
          id: r.id,
          matchId: r.match_id,
          cycleId: Number(r.cycle_id),
          innings: Number(r.innings) as 1 | 2,
          summaryText: r.summary_text,
          highlights: Array.isArray(r.highlights) ? r.highlights : [],
          createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
        })),
      });
    } catch (err) {
      next(err);
    }
  }
);

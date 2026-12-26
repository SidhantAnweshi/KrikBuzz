import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { moderateChatMessage } from '../ai/moderation.js';
import { pool } from '../db/index.js';
import { requireAdmin, requireAuth } from '../middleware/auth.js';
import { createSlidingWindowRateLimiter } from '../middleware/rateLimit.js';
import { publishMatchEvent } from '../ws/hub.js';

export const chatRouter = Router();

const postChatSchema = z.object({
  text: z
    .string({ error: 'Message text is required' })
    .trim()
    .min(1, { error: 'Message cannot be empty' })
    .max(500, { error: 'Message must be 500 characters or fewer' }),
});

const chatRateLimiter = createSlidingWindowRateLimiter({
  windowMs: 10_000,
  maxRequests: 5,
  keyPrefix: 'krikbuzz:rl:chat',
  keyGenerator: (req) => `${req.user?.id ?? req.ip ?? 'anon'}:${String(req.params.id ?? 'global')}`,
  errorMessage: 'Rate limit exceeded. Max 5 messages per 10 seconds.',
});

function validateChatBody(req: Request, res: Response, next: NextFunction): void {
  const parsed = postChatSchema.safeParse(req.body);
  if (!parsed.success) {
    const msg = parsed.error.issues
      .map((i) => (i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message))
      .join('; ');
    res.status(400).json({ error: msg });
    return;
  }
  req.body = parsed.data;
  next();
}

chatRouter.get('/:id/chat', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const matchId = String(req.params.id);
    const existsRes = await pool.query(`SELECT 1 FROM matches WHERE id = $1`, [matchId]);
    if ((existsRes.rowCount ?? 0) === 0) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }

    const result = await pool.query<{
      id: string;
      match_id: string;
      user_id: string;
      user_name: string;
      text: string;
      created_at: Date;
    }>(
      `SELECT id, match_id, user_id, user_name, text, created_at
       FROM (
         SELECT id, match_id, user_id, user_name, text, created_at
         FROM chat_messages
         WHERE match_id = $1
         ORDER BY created_at DESC
         LIMIT 50
       ) recent
       ORDER BY created_at ASC`,
      [matchId]
    );

    res.status(200).json({
      messages: result.rows.map((row) => ({
        id: row.id,
        matchId: row.match_id,
        userId: row.user_id,
        userName: row.user_name,
        text: row.text,
        createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
      })),
    });
  } catch (err) {
    next(err);
  }
});

// Middleware order: requireAuth -> Zod validation -> rateLimiter -> moderation
chatRouter.post(
  '/:id/chat',
  requireAuth,
  validateChatBody,
  chatRateLimiter,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const matchId = String(req.params.id);
      const { text } = req.body as { text: string };
      const user = req.user!;

      const existsRes = await pool.query(`SELECT 1 FROM matches WHERE id = $1`, [matchId]);
      if ((existsRes.rowCount ?? 0) === 0) {
        res.status(404).json({ error: 'Match not found' });
        return;
      }

      const moderation = await moderateChatMessage(text);
      if (!moderation.allowed) {
        res.status(422).json({
          error: 'Message blocked by moderation',
          reason: moderation.reason ?? 'Abusive or harassing content is not allowed',
        });
        return;
      }

      const insertRes = await pool.query<{
        id: string;
        match_id: string;
        user_id: string;
        user_name: string;
        text: string;
        created_at: Date;
      }>(
        `INSERT INTO chat_messages (match_id, user_id, user_name, text)
         VALUES ($1, $2, $3, $4)
         RETURNING id, match_id, user_id, user_name, text, created_at`,
        [matchId, user.id, user.name, text]
      );

      const row = insertRes.rows[0];
      const message = {
        id: row.id,
        matchId: row.match_id,
        userId: row.user_id,
        userName: row.user_name,
        text: row.text,
        createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
      };

      await publishMatchEvent(matchId, {
        type: 'chat',
        matchId,
        message,
      });

      res.status(201).json({ message });
    } catch (err) {
      next(err);
    }
  }
);

chatRouter.delete(
  '/:id/chat',
  requireAuth,
  requireAdmin,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const matchId = String(req.params.id);
      const existsRes = await pool.query(`SELECT 1 FROM matches WHERE id = $1`, [matchId]);
      if ((existsRes.rowCount ?? 0) === 0) {
        res.status(404).json({ error: 'Match not found' });
        return;
      }

      const deleteRes = await pool.query(`DELETE FROM chat_messages WHERE match_id = $1`, [
        matchId,
      ]);

      await publishMatchEvent(matchId, {
        type: 'chat_cleared',
        matchId,
      });

      res.status(200).json({
        cleared: true,
        deletedCount: deleteRes.rowCount ?? 0,
      });
    } catch (err) {
      next(err);
    }
  }
);

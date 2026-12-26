import bcrypt from 'bcryptjs';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { pool } from '../db/index.js';
import { signToken, type AuthUser } from '../middleware/auth.js';

export const authRouter = Router();

const signupSchema = z.object({
  email: z.string().trim().email({ error: 'Valid email is required' }),
  password: z.string().min(6, { error: 'Password must be at least 6 characters' }),
  name: z.string().trim().min(1, { error: 'Name is required' }).max(80, { error: 'Name is too long' }),
});

const loginSchema = z.object({
  email: z.string().trim().email({ error: 'Valid email is required' }),
  password: z.string().min(1, { error: 'Password is required' }),
});

function formatZodError(issues: z.core.$ZodIssue[]): string {
  return issues.map((i) => (i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message)).join('; ');
}

authRouter.post('/signup', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = signupSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: formatZodError(parsed.error.issues) });
      return;
    }

    const email = parsed.data.email.toLowerCase();
    const passwordHash = await bcrypt.hash(parsed.data.password, 10);

    const result = await pool.query<{
      id: string;
      email: string;
      name: string;
      role: 'fan' | 'admin';
    }>(
      `INSERT INTO users (email, password_hash, name, role)
       VALUES ($1, $2, $3, 'fan')
       RETURNING id, email, name, role`,
      [email, passwordHash, parsed.data.name]
    );

    const user: AuthUser = result.rows[0];
    const token = signToken(user);
    res.status(201).json({ token, user });
  } catch (err) {
    const pgErr = err as { code?: string };
    if (pgErr.code === '23505') {
      res.status(409).json({ error: 'Email already registered' });
      return;
    }
    next(err);
  }
});

authRouter.post('/login', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: formatZodError(parsed.error.issues) });
      return;
    }

    const email = parsed.data.email.toLowerCase();
    const result = await pool.query<{
      id: string;
      email: string;
      password_hash: string;
      name: string;
      role: 'fan' | 'admin';
    }>(
      `SELECT id, email, password_hash, name, role
       FROM users
       WHERE email = $1`,
      [email]
    );

    const row = result.rows[0];
    if (!row) {
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }

    const valid = await bcrypt.compare(parsed.data.password, row.password_hash);
    if (!valid) {
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }

    const user: AuthUser = {
      id: row.id,
      email: row.email,
      name: row.name,
      role: row.role,
    };
    const token = signToken(user);
    res.status(200).json({ token, user });
  } catch (err) {
    next(err);
  }
});

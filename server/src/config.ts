import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const envPath = path.resolve(__dirname, '../../.env');

if (fs.existsSync(envPath)) {
  dotenv.config({ path: envPath });
}

const envSchema = z.object({
  DATABASE_URL: z.string().min(1, { error: 'DATABASE_URL is required' }),
  JWT_SECRET: z.string().min(1, { error: 'JWT_SECRET is required' }),
  REDIS_URL: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().min(1).default('gemini-3.5-flash-lite'),
  GEMINI_REASONING_MODEL: z.string().min(1).default('gemini-helium'),
  ADMIN_EMAIL: z.string().optional(),
  ADMIN_PASSWORD: z.string().optional(),
  PORT: z.coerce
    .number({ error: 'PORT must be a valid number' })
    .int()
    .positive()
    .default(3000),
});

const parsed = envSchema.safeParse({
  DATABASE_URL: process.env.DATABASE_URL,
  JWT_SECRET: process.env.JWT_SECRET,
  REDIS_URL: process.env.REDIS_URL || undefined,
  GEMINI_API_KEY: process.env.GEMINI_API_KEY || undefined,
  GEMINI_MODEL: process.env.GEMINI_MODEL || undefined,
  GEMINI_REASONING_MODEL: process.env.GEMINI_REASONING_MODEL || undefined,
  ADMIN_EMAIL: process.env.ADMIN_EMAIL || undefined,
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || undefined,
  PORT: process.env.PORT || undefined,
});

if (!parsed.success) {
  const details = parsed.error.issues
    .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
    .join('; ');
  throw new Error(`Invalid environment configuration: ${details}`);
}

export const config = {
  databaseUrl: parsed.data.DATABASE_URL,
  jwtSecret: parsed.data.JWT_SECRET,
  redisUrl: parsed.data.REDIS_URL?.trim() || null,
  geminiApiKey: parsed.data.GEMINI_API_KEY?.trim() || null,
  geminiModel: parsed.data.GEMINI_MODEL,
  geminiReasoningModel: parsed.data.GEMINI_REASONING_MODEL,
  adminEmail: parsed.data.ADMIN_EMAIL?.trim() || null,
  adminPassword: parsed.data.ADMIN_PASSWORD || null,
  port: parsed.data.PORT,
  enableSimulator: process.env.ENABLE_SIMULATOR !== 'false',
} as const;

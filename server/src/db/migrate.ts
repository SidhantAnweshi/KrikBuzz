import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { config } from '../config.js';
import { pool } from './index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export async function runMigrationsAndSeed(): Promise<void> {
  const schemaPath = path.join(__dirname, 'schema.sql');
  const schemaSql = await fs.readFile(schemaPath, 'utf-8');

  await pool.query(schemaSql);
  console.log('[db] Schema migration complete.');

  if (config.adminEmail && config.adminPassword) {
    const passwordHash = await bcrypt.hash(config.adminPassword, 10);
    await pool.query(
      `INSERT INTO users (email, password_hash, name, role)
       VALUES ($1, $2, $3, 'admin')
       ON CONFLICT (email) DO NOTHING`,
      [config.adminEmail.toLowerCase(), passwordHash, 'Admin']
    );
    console.log('[db] Admin user seed ensured.');
  } else {
    console.log('[db] ADMIN_EMAIL or ADMIN_PASSWORD not set; skipping admin seed.');
  }

  const demoFanHash = await bcrypt.hash('FanDemo123!', 10);
  await pool.query(
    `INSERT INTO users (email, password_hash, name, role)
     VALUES ($1, $2, $3, 'fan')
     ON CONFLICT (email) DO NOTHING`,
    ['fan@krikbuzz.live', demoFanHash, 'Demo Fan']
  );
  console.log('[db] Demo fan user seed ensured.');

  await pool.query(
    `INSERT INTO matches (
       id, title, team_a, team_b, max_overs, status,
       cycle_id, current_innings, current_over, last_seq,
       batting_team, bowling_team
     )
     VALUES ($1, $2, $3, $4, $5, 'live', 1, 1, 1, 0, $6, $7)
     ON CONFLICT (id) DO NOTHING`,
    ['demo', 'IND vs AUS · T5 Live', 'India', 'Australia', 5, 'India', 'Australia']
  );
  console.log('[db] Demo match seed ensured.');
}

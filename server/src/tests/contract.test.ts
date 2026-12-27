import { describe, expect, it, afterAll } from 'vitest';
import WebSocket from 'ws';

const rawBaseUrl =
  process.env.TEST_BASE_URL ||
  (process.env.BASE_URL && process.env.BASE_URL.startsWith('http')
    ? process.env.BASE_URL
    : 'http://127.0.0.1:3000');
const BASE_URL = rawBaseUrl.replace(/\/$/, '');
const WS_BASE = BASE_URL.replace(/^http/, 'ws');
const ADMIN_EMAIL = process.env.ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;

const hasAdminCreds = Boolean(ADMIN_EMAIL && ADMIN_PASSWORD);
const stamp = Date.now();
const testFanEmail = `contract-fan-${stamp}@example.com`;
const testFanPassword = 'Password123!';

let fanToken = '';
let adminToken = '';

async function fetchJson(path: string, init: RequestInit = {}) {
  const res = await fetch(`${BASE_URL}${path}`, init);
  let body: Record<string, unknown> = {};
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    // Non-JSON response
  }
  return { status: res.status, headers: res.headers, body };
}

async function getDemoMatch() {
  const { status, body } = await fetchJson('/api/matches');
  expect(status).toBe(200);
  const matches = body.matches as Array<{
    id: string;
    status: string;
    maxOvers: number;
    scorecard: { currentInnings: 1 | 2; currentOver: number; lastSeq: number };
  }>;
  const demo = matches.find((m) => m.id === 'demo');
  expect(demo).toBeDefined();
  return demo!;
}

describe('Krikbuzz Live Contract Suite', () => {
  afterAll(async () => {
    if (adminToken) {
      await fetch(`${BASE_URL}/api/matches/demo/chat`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      }).catch(() => {});
    }
  });

  it('GET /api/health returns 200 { status: "ok" }', async () => {
    const res = await fetchJson('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('GET /api/matches includes live demo match with scorecard and lastSeq', async () => {
    const demo = await getDemoMatch();
    expect(demo.status).toBe('live');
    expect(typeof demo.scorecard.lastSeq).toBe('number');
    expect(demo.scorecard).toBeDefined();
  });

  it('Auth signup forces role=fan, login returns JWT, and /simulate enforces RBAC', async () => {
    const signup = await fetchJson('/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: testFanEmail,
        password: testFanPassword,
        name: 'Contract Test Fan',
        role: 'admin',
      }),
    });
    expect(signup.status).toBe(201);
    const user = signup.body.user as { role: string };
    expect(user.role).toBe('fan');
    expect(typeof signup.body.token).toBe('string');

    const login = await fetchJson('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: testFanEmail, password: testFanPassword }),
    });
    expect(login.status).toBe(200);
    fanToken = login.body.token as string;
    expect(typeof fanToken).toBe('string');

    // Unauthenticated -> 401
    const unauth = await fetchJson('/api/matches/demo/simulate', { method: 'POST' });
    expect(unauth.status).toBe(401);

    // Fan -> 403
    const forbidden = await fetchJson('/api/matches/demo/simulate', {
      method: 'POST',
      headers: { Authorization: `Bearer ${fanToken}` },
    });
    expect(forbidden.status).toBe(403);

    // Admin -> 200 (when credentials provided)
    if (hasAdminCreds) {
      const adminLogin = await fetchJson('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
      });
      expect(adminLogin.status).toBe(200);
      adminToken = adminLogin.body.token as string;

      const sim = await fetchJson('/api/matches/demo/simulate', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(sim.status).toBe(200);
      const ball = sim.body.ball as { seq: number };
      expect(Number.isInteger(ball.seq)).toBe(true);
    }
  });

  it('Predictions enforce valid pick (201), duplicate (409), locked over (409), and leaderboard (200)', async () => {
    // Poll briefly if demo match happens to be in the final over of Innings 2
    let demo = await getDemoMatch();
    const deadline = Date.now() + 10_000;
    while (
      demo.scorecard.currentInnings === 2 &&
      demo.scorecard.currentOver >= demo.maxOvers &&
      Date.now() < deadline
    ) {
      await new Promise((r) => setTimeout(r, 1000));
      demo = await getDemoMatch();
    }

    let targetInnings = demo.scorecard.currentInnings;
    let targetOver = demo.scorecard.currentOver + 1;
    if (targetOver > demo.maxOvers) {
      targetInnings = 2;
      targetOver = 1;
    }

    const valid = await fetchJson('/api/matches/demo/predictions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ innings: targetInnings, over: targetOver, bucket: '6-10' }),
    });
    expect(valid.status).toBe(201);

    const dup = await fetchJson('/api/matches/demo/predictions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ innings: targetInnings, over: targetOver, bucket: '11+' }),
    });
    expect(dup.status).toBe(409);

    // Locked over check (already started or completed)
    const lockedOver = demo.scorecard.currentOver > 1 ? demo.scorecard.currentOver - 1 : 1;
    const locked = await fetchJson('/api/matches/demo/predictions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({
        innings: demo.scorecard.currentInnings,
        over: lockedOver,
        bucket: '0-5',
      }),
    });
    expect(locked.status).toBe(409);

    const lb = await fetchJson('/api/matches/demo/leaderboard');
    expect(lb.status).toBe(200);
    expect(Array.isArray(lb.body.leaderboard)).toBe(true);
  }, 20_000);

  it('Fan Chat enforces moderation (422), allows clean message (201), and rate-limits burst >5 (429)', async () => {
    const abused = await fetchJson('/api/matches/demo/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ text: 'You are a fucking idiot' }),
    });
    expect(abused.status).toBe(422);

    // Burst 6 concurrent clean messages on a fresh fan account to verify 5/10s atomic limit
    const burstEmail = `contract-burst-${stamp}@example.com`;
    const burstSignup = await fetchJson('/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: burstEmail, password: testFanPassword, name: 'Burst Fan' }),
    });
    expect(burstSignup.status).toBe(201);
    const burstToken = burstSignup.body.token as string;

    const results = await Promise.all(
      [1, 2, 3, 4, 5, 6].map((i) =>
        fetchJson('/api/matches/demo/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${burstToken}` },
          body: JSON.stringify({ text: `Great shot number ${i}!` }),
        })
      )
    );

    const okCount = results.filter((r) => r.status === 201).length;
    const rl = results.find((r) => r.status === 429);
    expect(okCount).toBe(5);
    expect(rl).toBeDefined();
    expect(rl!.headers.get('retry-after')).toBeTruthy();
  });

  it('Ask AI returns grounded match answer and cleanly refuses out-of-scope questions', async () => {
    const grounded = await fetchJson('/api/matches/demo/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'Who is the top scorer right now?' }),
    });
    expect(grounded.status).toBe(200);
    expect(typeof grounded.body.answer).toBe('string');
    expect((grounded.body.answer as string).length).toBeGreaterThan(0);

    const refused = await fetchJson('/api/matches/demo/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question: "What is Virat Kohli's career ODI average and the stadium weather?",
      }),
    });
    expect(refused.status).toBe(200);
    expect(refused.body.answer as string).toMatch(/cannot answer|not.*available|no.*data/i);
  });

  it('WS reconnect replay delivers missed balls in strict ascending order with zero gaps/dupes', async () => {
    const demoBefore = await getDemoMatch();
    const startSeq = demoBefore.scorecard.lastSeq;

    // Produce 2 missed balls (via admin simulate if available, else wait for live simulator)
    const missedExpected: number[] = [];
    if (adminToken) {
      for (let i = 0; i < 2; i++) {
        const sim = await fetchJson('/api/matches/demo/simulate', {
          method: 'POST',
          headers: { Authorization: `Bearer ${adminToken}` },
        });
        expect(sim.status).toBe(200);
        missedExpected.push((sim.body.ball as { seq: number }).seq);
      }
    } else {
      const deadline = Date.now() + 12_000;
      let latest = startSeq;
      while (latest < startSeq + 2 && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 800));
        latest = (await getDemoMatch()).scorecard.lastSeq;
      }
      for (let s = startSeq + 1; s <= latest; s++) {
        missedExpected.push(s);
      }
    }

    expect(missedExpected.length).toBeGreaterThanOrEqual(2);

    const received: number[] = [];
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(`${WS_BASE}/ws?matchId=demo&since=${startSeq}`);
      const timer = setTimeout(() => {
        ws.terminate();
        reject(new Error('WS replay sync timeout'));
      }, 10_000);

      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString()) as { type: string; seq?: number };
        if (msg.type === 'ball' && typeof msg.seq === 'number') {
          received.push(msg.seq);
        } else if (msg.type === 'sync') {
          clearTimeout(timer);
          ws.close();
          resolve();
        }
      });
      ws.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    // Verify strictly ascending and every missed ball arrived with no gaps
    const unique = new Set(received);
    expect(unique.size).toBe(received.length);
    for (let i = 1; i < received.length; i++) {
      expect(received[i]).toBeGreaterThan(received[i - 1]);
    }
    for (const seq of missedExpected) {
      expect(received).toContain(seq);
    }
  }, 25_000);
});

import assert from 'node:assert/strict';
import WebSocket from 'ws';

const BASE_HTTP = (process.env.BASE_URL ?? 'https://krikbuzz-production-ba31aa7f.up.railway.app').replace(/\/$/, '');
const BASE_WS = BASE_HTTP.replace(/^http/, 'ws');
const CLIENT_COUNT = 50;
const TARGET_BALLS = 5;
const WINDOW_TIMEOUT_MS = 35_000;

function connectClient(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const t = setTimeout(() => {
      ws.terminate();
      reject(new Error(`Connect timeout: ${url}`));
    }, 15_000);
    ws.once('open', () => {
      clearTimeout(t);
      resolve(ws);
    });
    ws.once('error', (err) => {
      clearTimeout(t);
      reject(err);
    });
  });
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx];
}

async function run() {
  console.log(`Target: ${BASE_HTTP}`);

  const matchesRes = await fetch(`${BASE_HTTP}/api/matches`);
  assert.equal(matchesRes.status, 200, 'GET /api/matches failed');
  const { matches } = await matchesRes.json();
  const demo = matches.find((m) => m.id === 'demo');
  assert.ok(demo, 'demo match not found');
  const startSeq = demo.scorecard.lastSeq;
  console.log(`Starting live seq=${startSeq}. Opening ${CLIENT_COUNT} concurrent WebSockets...`);

  const clients = await Promise.all(
    Array.from({ length: CLIENT_COUNT }, () =>
      connectClient(`${BASE_WS}/ws?matchId=demo&since=${startSeq}`)
    )
  );
  console.log(`Connected: ${clients.length}/${CLIENT_COUNT}`);
  assert.equal(clients.length, CLIENT_COUNT);

  /** @type {Map<number, number[]>} */
  const receiptsBySeq = new Map();
  let completedSeqs = [];

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(
        new Error(
          `Timed out after ${WINDOW_TIMEOUT_MS}ms waiting for ${TARGET_BALLS} balls across ${CLIENT_COUNT} clients (completed=${completedSeqs.length})`
        )
      );
    }, WINDOW_TIMEOUT_MS);

    for (const ws of clients) {
      ws.on('message', (raw) => {
        let msg;
        try {
          msg = JSON.parse(raw.toString());
        } catch {
          return;
        }
        if (msg.type === 'ball' && Number.isInteger(msg.seq) && msg.seq > startSeq) {
          let list = receiptsBySeq.get(msg.seq);
          if (!list) {
            list = [];
            receiptsBySeq.set(msg.seq, list);
          }
          list.push(Date.now());
          if (list.length === CLIENT_COUNT) {
            completedSeqs.push(msg.seq);
            completedSeqs.sort((a, b) => a - b);
            if (completedSeqs.length >= TARGET_BALLS) {
              clearTimeout(timer);
              resolve();
            }
          }
        }
      });
    }
  });

  for (const ws of clients) ws.close();

  const targetSeqs = completedSeqs.slice(0, TARGET_BALLS);
  const spreads = targetSeqs.map((seq) => {
    const times = receiptsBySeq.get(seq).slice(0, CLIENT_COUNT);
    const spread = Math.max(...times) - Math.min(...times);
    return { seq, count: times.length, spread };
  });

  const sortedSpreads = spreads.map((s) => s.spread).sort((a, b) => a - b);
  const totalDeliveries = spreads.reduce((sum, s) => sum + s.count, 0);
  const expectedDeliveries = CLIENT_COUNT * TARGET_BALLS;

  console.log('\nPer-ball fan-out spreads:');
  for (const s of spreads) {
    console.log(`  seq=${s.seq}: ${s.count}/${CLIENT_COUNT} delivered, spread=${s.spread}ms`);
  }
  console.log(
    `Summary: deliveries=${totalDeliveries}/${expectedDeliveries}, min=${sortedSpreads[0]}ms, p95=${percentile(sortedSpreads, 95)}ms, max=${sortedSpreads[sortedSpreads.length - 1]}ms`
  );

  assert.equal(totalDeliveries, expectedDeliveries, 'Missing ball deliveries');
  assert.ok(sortedSpreads[sortedSpreads.length - 1] < 1000, 'Max per-ball spread >= 1000ms');

  // Reconnect replay test on live URL
  const replaySince = targetSeqs[0] - 1;
  const replayExpected = targetSeqs;
  console.log(`\nTesting reconnect replay from since=${replaySince} (expecting ${replayExpected.join(', ')})...`);

  const replayClient = await connectClient(`${BASE_WS}/ws?matchId=demo&since=${replaySince}`);
  const replayReceived = [];
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Replay sync timeout')), 15_000);
    replayClient.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'ball' && Number.isInteger(msg.seq)) {
        replayReceived.push(msg.seq);
      } else if (msg.type === 'sync') {
        clearTimeout(timer);
        resolve();
      }
    });
  });
  replayClient.close();

  const unique = new Set(replayReceived);
  assert.equal(unique.size, replayReceived.length, 'Duplicate seq detected in reconnect replay');
  for (let i = 1; i < replayReceived.length; i++) {
    assert.ok(replayReceived[i] > replayReceived[i - 1], 'Replay seq not strictly ascending');
  }
  for (const seq of replayExpected) {
    assert.ok(replayReceived.includes(seq), `Replay missing seq=${seq}`);
  }

  console.log(`Reconnect replay OK: received ${replayReceived.length} balls strictly ascending (0 gaps, 0 dupes).`);
  console.log('LOAD_TEST_PASSED');
}

run().catch((err) => {
  console.error('LOAD_TEST_FAILED:', err);
  process.exit(1);
});

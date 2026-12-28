import { config } from '../config.js';
import { pool } from '../db/index.js';
import type { FormattedBall, MatchScorecard } from '../engine/cricket.js';
import type { SimulatedBallEvent } from '../engine/simulator.js';
import { getConnectedClientCount, publishMatchEvent } from '../ws/hub.js';
import { generateText } from './llm.js';

const COMMENTARY_COOLDOWN_MS = 20_000;
let lastLlmCommentaryAt = 0;
let inFlightCount = 0;

export function buildDeterministicCommentary(
  ball: FormattedBall,
  scorecard: MatchScorecard
): string {
  const overLabel = `${ball.over - 1}.${ball.ballInOver}`;
  const scoreLabel = `${scorecard.battingTeam} ${scorecard.current.runs}/${scorecard.current.wickets}`;

  if (ball.isWicket) {
    const outName = ball.dismissedPlayer ?? ball.batsman;
    const how = ball.wicketType ? `${ball.wicketType}` : 'out';
    return `${overLabel}: WICKET! ${ball.bowler} dismisses ${outName} (${how}). ${scoreLabel}.`;
  }

  if (ball.extraType === 'wide') {
    return `${overLabel}: Wide ball from ${ball.bowler}, ${ball.runsExtras} extra run${ball.runsExtras === 1 ? '' : 's'}. ${scoreLabel}.`;
  }

  if (ball.extraType === 'noball') {
    const extraText = ball.runsBatsman > 0
      ? `${ball.runsBatsman} off the bat plus ${ball.runsExtras} no-ball extra`
      : `${ball.runsExtras} no-ball extra`;
    return `${overLabel}: No-ball from ${ball.bowler} to ${ball.batsman}, ${extraText}. ${scoreLabel}.`;
  }

  if (ball.extraType === 'bye' || ball.extraType === 'legbye') {
    const label = ball.extraType === 'bye' ? 'bye' : 'leg bye';
    return `${overLabel}: ${ball.runsExtras} ${label}${ball.runsExtras === 1 ? '' : 's'} off ${ball.bowler} to ${ball.batsman}. ${scoreLabel}.`;
  }

  if (ball.runsBatsman === 6) {
    return `${overLabel}: SIX! ${ball.batsman} clears the rope off ${ball.bowler}. ${scoreLabel}.`;
  }

  if (ball.runsBatsman === 4) {
    return `${overLabel}: FOUR! ${ball.batsman} finds the boundary off ${ball.bowler}. ${scoreLabel}.`;
  }

  if (ball.runsBatsman === 0) {
    return `${overLabel}: Dot ball, ${ball.bowler} keeps ${ball.batsman} quiet. ${scoreLabel}.`;
  }

  return `${overLabel}: ${ball.batsman} takes ${ball.runsBatsman} run${ball.runsBatsman === 1 ? '' : 's'} off ${ball.bowler}. ${scoreLabel}.`;
}

const COMMENTARY_SYSTEM_INSTRUCTION = `Write exactly ONE short cricket commentary sentence (max 25 words) using ONLY the provided ball data. Do not invent shot types, fielding positions, or historical facts not present in the input.`;

export async function generateAndPublishBallCommentary(event: SimulatedBallEvent): Promise<void> {
  try {
    const { matchId, ball, scorecard } = event;
    const now = Date.now();
    const isHighlightBall = ball.isWicket || ball.runsBatsman >= 4;
    const canUseLlm =
      isHighlightBall &&
      getConnectedClientCount(matchId) > 0 &&
      now - lastLlmCommentaryAt >= COMMENTARY_COOLDOWN_MS &&
      inFlightCount === 0;

    let commentary: string | null = null;

    if (canUseLlm) {
      inFlightCount += 1;
      lastLlmCommentaryAt = now;
      try {
        const promptData = {
          over: ball.over,
          ballInOver: ball.ballInOver,
          batsman: ball.batsman,
          bowler: ball.bowler,
          runsBatsman: ball.runsBatsman,
          runsExtras: ball.runsExtras,
          extraType: ball.extraType,
          totalRuns: ball.totalRuns,
          isWicket: ball.isWicket,
          wicketType: ball.wicketType,
          dismissedPlayer: ball.dismissedPlayer,
          teamScore: `${scorecard.battingTeam} ${scorecard.current.runs}/${scorecard.current.wickets} (${scorecard.current.overs} ov)`,
        };

        const res = await generateText({
          model: config.geminiModel,
          systemInstruction: COMMENTARY_SYSTEM_INSTRUCTION,
          prompt: `Ball JSON:\n${JSON.stringify(promptData)}`,
          timeoutMs: 6000,
        });

        if (res.ok && res.text.trim()) {
          commentary = res.text.replace(/\s+/g, ' ').trim();
        } else if (!res.ok) {
          console.warn(`[commentary] LLM fallback (${res.error})`);
        }
      } finally {
        inFlightCount -= 1;
      }
    }

    if (!commentary) {
      commentary = buildDeterministicCommentary(ball, scorecard);
    }

    await pool.query(
      `UPDATE balls SET commentary = $1 WHERE match_id = $2 AND seq = $3`,
      [commentary, matchId, ball.seq]
    );

    await publishMatchEvent(matchId, {
      type: 'commentary',
      matchId,
      seq: ball.seq,
      commentary,
    });
  } catch (err) {
    console.error('[commentary] Error generating/publishing commentary:', err);
  }
}
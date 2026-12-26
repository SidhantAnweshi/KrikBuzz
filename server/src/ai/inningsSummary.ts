import { z } from 'zod';
import { config } from '../config.js';
import { pool } from '../db/index.js';
import type { InningsScorecard } from '../engine/cricket.js';
import { publishMatchEvent } from '../ws/hub.js';
import { generateText } from './llm.js';

export interface GeneratedInningsSummary {
  summaryText: string;
  highlights: [string, string, string];
}

const summarySchema = z.object({
  summaryText: z.string().trim().min(1, { error: 'summaryText must be non-empty' }),
  highlights: z
    .array(z.string().trim().min(1, { error: 'highlight must be non-empty' }))
    .length(3, { error: 'Exactly 3 highlights are required' }),
});

export function buildDeterministicInningsSummary(
  sc: InningsScorecard,
  innings: 1 | 2
): GeneratedInningsSummary {
  const topBatter = [...sc.batters].sort((a, b) => b.runs - a.runs)[0];
  const topBowler = [...sc.bowlers].sort((a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded)[0];
  const overEntries = Object.entries(sc.overRuns).sort((a, b) => Number(b[1]) - Number(a[1]));
  const bestOver = overEntries[0];

  const summaryText = `Innings ${innings}: ${sc.battingTeam} finished at ${sc.runs}/${sc.wickets} in ${sc.overs} overs (run rate ${sc.runRate}) against ${sc.bowlingTeam}.`;

  const h1 = topBatter
    ? `${topBatter.name} top-scored with ${topBatter.runs} off ${topBatter.ballsFaced} balls.`
    : `${sc.battingTeam} posted ${sc.runs} runs in ${sc.overs} overs.`;
  const h2 = topBowler
    ? `${topBowler.name} led the bowling with ${topBowler.wickets}/${topBowler.runsConceded} in ${topBowler.overs} overs.`
    : `${sc.bowlingTeam} conceded ${sc.extras.total} extras.`;
  const h3 = bestOver
    ? `Over ${bestOver[0]} was the biggest over with ${bestOver[1]} runs.`
    : `Extras totaled ${sc.extras.total} (${sc.extras.wides}w, ${sc.extras.noballs}nb).`;

  return {
    summaryText,
    highlights: [h1, h2, h3],
  };
}

const SUMMARY_SYSTEM_INSTRUCTION = `You are a cricket match summarizer.
Using ONLY the exact Innings Scorecard JSON provided, write a concise summary and 3 factual highlight bullets.
NEVER invent numbers, shot descriptions, or events not present in the JSON.
Respond ONLY with strict JSON: {"summaryText": "1-2 concise sentences", "highlights": ["highlight 1", "highlight 2", "highlight 3"]}`;

export async function generateAndPublishInningsSummary(
  matchId: string,
  cycleId: number,
  innings: 1 | 2,
  inningsScorecard: InningsScorecard
): Promise<void> {
  try {
    let summary: GeneratedInningsSummary | null = null;

    const res = await generateText({
      model: config.geminiModel,
      systemInstruction: SUMMARY_SYSTEM_INSTRUCTION,
      prompt: `Innings ${innings} Scorecard JSON:\n${JSON.stringify(inningsScorecard)}`,
      jsonMode: true,
      timeoutMs: 8000,
    });

    if (res.ok) {
      try {
        const parsedJson = JSON.parse(res.text);
        const validated = summarySchema.safeParse(parsedJson);
        if (validated.success) {
          summary = {
            summaryText: validated.data.summaryText,
            highlights: validated.data.highlights as [string, string, string],
          };
        } else {
          console.warn('[inningsSummary] LLM JSON failed validation; using deterministic fallback.');
        }
      } catch {
        console.warn('[inningsSummary] LLM returned invalid JSON; using deterministic fallback.');
      }
    } else {
      console.warn(`[inningsSummary] LLM fallback (${res.error})`);
    }

    if (!summary) {
      summary = buildDeterministicInningsSummary(inningsScorecard, innings);
    }

    await pool.query(
      `INSERT INTO innings_summaries (match_id, cycle_id, innings, summary_text, highlights)
       VALUES ($1, $2, $3, $4, $5::jsonb)
       ON CONFLICT (match_id, cycle_id, innings)
       DO UPDATE SET summary_text = EXCLUDED.summary_text,
                     highlights = EXCLUDED.highlights`,
      [matchId, cycleId, innings, summary.summaryText, JSON.stringify(summary.highlights)]
    );

    await publishMatchEvent(matchId, {
      type: 'innings_summary',
      matchId,
      cycleId,
      innings,
      summaryText: summary.summaryText,
      highlights: summary.highlights,
    });
  } catch (err) {
    console.error('[inningsSummary] Failed to generate/publish innings summary:', err);
  }
}

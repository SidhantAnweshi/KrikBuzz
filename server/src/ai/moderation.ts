import { config } from '../config.js';
import { generateText } from './llm.js';

export interface ModerationResult {
  allowed: boolean;
  reason?: string;
  layer: 'regex' | 'llm' | 'fallback';
}

function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/@/g, 'a')
    .replace(/\$/g, 's')
    .replace(/[!|]/g, 'i')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const LAYER1_PATTERNS: RegExp[] = [
  /\b(fuck|fucking|fucker|motherfucker|shit|bullshit|bitch|asshole|dickhead|bastard|cunt|whore|slut|retard|retarded)\b/i,
  /\b(nigger|nigga|faggot|fag|kike|chink|spic|paki)\b/i,
  /\b(kill yourself|kys|i will kill you|i ll kill you|murder you|shoot you|bomb you|die in a fire|go die|hope you die|stab you)\b/i,
  /\b(rape you|sexually assault)\b/i,
];

export function checkLayer1Moderation(text: string): ModerationResult | null {
  const normalized = normalizeText(text);
  const collapsed = normalized.replace(/\s+/g, '');

  for (const pattern of LAYER1_PATTERNS) {
    if (pattern.test(normalized) || pattern.test(text)) {
      return { allowed: false, reason: 'Abusive language detected', layer: 'regex' };
    }
  }

  // Catch basic spaced-out evasions for extreme terms
  if (/(killyourself|motherfucker|iwillkillyou|hopeyoudie)/i.test(collapsed)) {
    return { allowed: false, reason: 'Abusive language detected', layer: 'regex' };
  }

  return null;
}

const MODERATION_SYSTEM_INSTRUCTION = `You are a live cricket fan chat moderator.
Classify whether the user message is safe to post in a public sports chat.
BLOCK (allowed: false) if the message contains:
- Harassment, bullying, demeaning personal attacks, or telling someone they are worthless / should leave or disappear
- Hate speech, slurs, or discrimination
- Violent threats or self-harm encouragement
- Severe abuse or explicit profanity

ALLOW (allowed: true) spirited, passionate cricket banter such as:
- "What a terrible shot!"
- "RCB choked again"
- "Bumrah is destroying them!"
- "That umpiring decision was awful"
- "Come on India, finish this!"

Respond ONLY with strict JSON: {"allowed": boolean, "reason": string}`;

export async function moderateChatMessage(text: string): Promise<ModerationResult> {
  const layer1 = checkLayer1Moderation(text);
  if (layer1) {
    return layer1;
  }

  const res = await generateText({
    model: config.geminiModel,
    systemInstruction: MODERATION_SYSTEM_INSTRUCTION,
    prompt: `Classify this cricket fan chat message:\n"""${text}"""`,
    jsonMode: true,
    timeoutMs: 8000,
  });

  if (!res.ok) {
    console.warn(`[moderation] LLM unavailable (${res.error}); allowing message via fallback.`);
    return { allowed: true, layer: 'fallback' };
  }

  try {
    const parsed = JSON.parse(res.text) as { allowed?: unknown; reason?: unknown };
    if (typeof parsed.allowed !== 'boolean') {
      throw new Error('Missing boolean "allowed" field');
    }
    if (!parsed.allowed) {
      return {
        allowed: false,
        reason: typeof parsed.reason === 'string' && parsed.reason.trim()
          ? parsed.reason.trim()
          : 'Message flagged as abusive or harassing',
        layer: 'llm',
      };
    }
    return { allowed: true, layer: 'llm' };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`[moderation] Invalid JSON from LLM (${msg}); allowing message via fallback.`);
    return { allowed: true, layer: 'fallback' };
  }
}

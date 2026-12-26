import { GoogleGenAI } from '@google/genai';
import { config } from '../config.js';

let client: GoogleGenAI | null = null;

function getClient(): GoogleGenAI | null {
  if (!config.geminiApiKey) {
    return null;
  }
  if (!client) {
    client = new GoogleGenAI({ apiKey: config.geminiApiKey });
  }
  return client;
}

export interface GenerateTextOptions {
  model?: string;
  systemInstruction: string;
  prompt: string;
  jsonMode?: boolean;
  timeoutMs?: number;
}

export type GenerateTextResult =
  | { ok: true; text: string }
  | { ok: false; error: string; isRateLimited: boolean };

export async function generateText(options: GenerateTextOptions): Promise<GenerateTextResult> {
  const ai = getClient();
  if (!ai) {
    return { ok: false, error: 'GEMINI_API_KEY not configured', isRateLimited: false };
  }

  const model = options.model ?? config.geminiModel;
  const timeoutMs = options.timeoutMs ?? 8000;

  let timeoutId: NodeJS.Timeout | undefined;
  try {
    // NEVER pass deprecated temperature, topP, or topK parameters (HTTP 400 on Gemini 3.5+ / 4).
    const requestPromise = ai.models.generateContent({
      model,
      contents: options.prompt,
      config: {
        systemInstruction: options.systemInstruction,
        ...(options.jsonMode ? { responseMimeType: 'application/json' } : {}),
        abortSignal: AbortSignal.timeout(timeoutMs),
      },
    });

    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutId = setTimeout(() => {
        reject(new Error(`Gemini request timed out after ${timeoutMs}ms`));
      }, timeoutMs);
    });

    const response = await Promise.race([requestPromise, timeoutPromise]);
    const text = response.text?.trim() ?? '';
    if (!text) {
      return { ok: false, error: 'Empty response from Gemini', isRateLimited: false };
    }
    return { ok: true, text };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const isRateLimited =
      message.includes('429') ||
      message.toLowerCase().includes('resource_exhausted') ||
      message.toLowerCase().includes('quota');
    return { ok: false, error: message, isRateLimited };
  } finally {
    if (timeoutId) {
      clearTimeout(timeoutId);
    }
  }
}

import { cutWithEllipsis, oneLine as collapse } from '../text.js';
import type { Conversation } from '../types.js';

export interface Summarizer {
  provider: 'anthropic' | 'openai' | 'google' | 'extractive';
  summarize(c: Conversation, maxChars: number): Promise<string>;
}

/** Characters reserved per summarised thread by the planner. */
export const SUMMARY_CHARS = 600;
/** The planner shrinks summaries no further than this; below it, threads get index lines. */
export const MIN_SUMMARY_CHARS = 200;

export class SummarizerError extends Error {
  constructor(provider: string, cause: unknown) {
    super(
      `${provider} summarizer failed: ${cause instanceof Error ? cause.message : String(cause)}`,
    );
    this.name = 'SummarizerError';
    this.cause = cause;
  }
}

/** Build a plain-text prompt from a conversation, truncated to ~8000 chars. */
function buildPrompt(conversation: Conversation): string {
  const MAX_CHARS = 8000;
  let text = '';
  for (const msg of conversation.messages) {
    const line = `${msg.role.toUpperCase()}: ${msg.text}\n\n`;
    if (text.length + line.length > MAX_CHARS) break;
    text += line;
  }
  return `Summarize the following conversation in one paragraph of under 400 words. Then list 3-5 key decisions or facts. Then list any open items or unresolved questions. Be concise.\n\n${text}`;
}

/**
 * Offline summary: title, first user message, last assistant message
 * (main branch only), whitespace-collapsed and cut to maxChars with a trailing "…".
 */
export const extractiveSummarizer: Summarizer = {
  provider: 'extractive',
  async summarize(c: Conversation, maxChars: number): Promise<string> {
    const main = c.messages.filter((m) => m.branch === 'main');
    const first = main.find((m) => m.role === 'user' && collapse(m.text) !== '');
    const last = [...main].reverse().find((m) => m.role === 'assistant' && collapse(m.text) !== '');
    const parts: string[] = [];
    const title = collapse(c.title);
    if (title !== '') parts.push(title);
    if (first) parts.push(`Asked: ${collapse(first.text)}`);
    if (last) parts.push(`Answer: ${collapse(last.text)}`);
    return cutWithEllipsis(parts.join('\n'), maxChars);
  },
};

export class AnthropicSummarizer implements Summarizer {
  provider = 'anthropic' as const;
  constructor(private apiKey: string) {}
  async summarize(conversation: Conversation, _maxChars: number): Promise<string> {
    try {
      const { default: Anthropic } = await import('@anthropic-ai/sdk');
      const client = new Anthropic({ apiKey: this.apiKey });
      const msg = await client.messages.create({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 500,
        messages: [{ role: 'user', content: buildPrompt(conversation) }],
      });
      const block = msg.content[0];
      if (block?.type !== 'text') throw new Error('Unexpected response type');
      return block.text;
    } catch (e) {
      if (e instanceof SummarizerError) throw e;
      throw new SummarizerError('anthropic', e);
    }
  }
}

export class OpenAISummarizer implements Summarizer {
  provider = 'openai' as const;
  constructor(private apiKey: string) {}
  async summarize(conversation: Conversation, _maxChars: number): Promise<string> {
    try {
      const { default: OpenAI } = await import('openai');
      const client = new OpenAI({ apiKey: this.apiKey });
      const resp = await client.chat.completions.create({
        model: 'gpt-4o-mini',
        max_tokens: 500,
        messages: [{ role: 'user', content: buildPrompt(conversation) }],
      });
      const text = resp.choices[0]?.message?.content;
      if (!text) throw new Error('Empty response');
      return text;
    } catch (e) {
      if (e instanceof SummarizerError) throw e;
      throw new SummarizerError('openai', e);
    }
  }
}

export class GoogleSummarizer implements Summarizer {
  provider = 'google' as const;
  constructor(private apiKey: string) {}
  async summarize(conversation: Conversation, _maxChars: number): Promise<string> {
    try {
      const { GoogleGenerativeAI } = await import('@google/generative-ai');
      const genAI = new GoogleGenerativeAI(this.apiKey);
      const model = genAI.getGenerativeModel({ model: 'gemini-2.0-flash' });
      const result = await model.generateContent(buildPrompt(conversation));
      const text = result.response.text();
      if (!text) throw new Error('Empty response');
      return text;
    } catch (e) {
      if (e instanceof SummarizerError) throw e;
      throw new SummarizerError('google', e);
    }
  }
}

export function createSummarizer(
  provider: 'anthropic' | 'openai' | 'google' | 'extractive',
  apiKey: string,
): Summarizer {
  if (provider === 'anthropic') return new AnthropicSummarizer(apiKey);
  if (provider === 'openai') return new OpenAISummarizer(apiKey);
  if (provider === 'google') return new GoogleSummarizer(apiKey);
  return extractiveSummarizer;
}

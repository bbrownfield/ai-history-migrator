import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Conversation, Message } from '../src/types.js';

// --- SDK mocks must be declared before importing the module under test ---

const mockCreate = vi.fn();
const mockChatCreate = vi.fn();
const mockGenerateContent = vi.fn();
const mockGetGenerativeModel = vi.fn(() => ({ generateContent: mockGenerateContent }));

vi.mock('@anthropic-ai/sdk', () => {
  const Anthropic = vi.fn(() => ({
    messages: { create: mockCreate },
  }));
  return { default: Anthropic };
});

vi.mock('openai', () => {
  const OpenAI = vi.fn(() => ({
    chat: { completions: { create: mockChatCreate } },
  }));
  return { default: OpenAI };
});

vi.mock('@google/generative-ai', () => ({
  GoogleGenerativeAI: vi.fn(() => ({
    getGenerativeModel: mockGetGenerativeModel,
  })),
}));

import {
  extractiveSummarizer,
  AnthropicSummarizer,
  OpenAISummarizer,
  GoogleSummarizer,
  SummarizerError,
  createSummarizer,
} from '../src/plan/summarize.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeConversation(messages: Array<{ role: string; text: string }>): Conversation {
  return {
    archiveId: 'test-id',
    source: 'chatgpt',
    originalId: 'orig-id',
    title: 'Test conversation',
    createdAt: '2024-01-01T00:00:00Z',
    updatedAt: '2024-01-02T00:00:00Z',
    pinned: false,
    project: null,
    messages: messages.map((m, i) => ({
      order: i,
      role: m.role as Message['role'],
      text: m.text,
      time: '2024-01-01T00:00:00Z',
      model: null,
      branch: 'main',
      attachments: [],
    })),
  };
}

const sampleConversation = makeConversation([
  { role: 'user', text: 'Hello, what is 2+2?' },
  { role: 'assistant', text: '2+2 equals 4.' },
]);

// ---------------------------------------------------------------------------
// extractiveSummarizer
// ---------------------------------------------------------------------------

describe('extractiveSummarizer', () => {
  it('has provider "extractive"', () => {
    expect(extractiveSummarizer.provider).toBe('extractive');
  });

  it('builds a summary from title and messages', async () => {
    const result = await extractiveSummarizer.summarize(sampleConversation, 1000);
    expect(result).toContain('Test conversation');
    expect(result).toContain('Hello');
    expect(result).toContain('2+2');
  });

  it('truncates to maxChars', async () => {
    const result = await extractiveSummarizer.summarize(sampleConversation, 20);
    expect(result.length).toBeLessThanOrEqual(20);
  });
});

// ---------------------------------------------------------------------------
// AnthropicSummarizer
// ---------------------------------------------------------------------------

describe('AnthropicSummarizer', () => {
  beforeEach(() => {
    mockCreate.mockReset();
  });

  it('has provider "anthropic"', () => {
    const s = new AnthropicSummarizer('key');
    expect(s.provider).toBe('anthropic');
  });

  it('calls messages.create with correct model and prompt, returns text', async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: 'text', text: 'Summary result' }],
    });
    const s = new AnthropicSummarizer('test-key');
    const result = await s.summarize(sampleConversation, 500);
    expect(result).toBe('Summary result');
    expect(mockCreate).toHaveBeenCalledOnce();
    const call = mockCreate.mock.calls[0][0];
    expect(call.model).toBe('claude-haiku-4-5-20251001');
    expect(call.max_tokens).toBe(500);
    expect(call.messages[0].role).toBe('user');
    expect(call.messages[0].content).toContain('Summarize the following conversation');
    expect(call.messages[0].content).toContain('USER:');
  });

  it('wraps SDK error in SummarizerError', async () => {
    mockCreate.mockRejectedValueOnce(new Error('rate limit exceeded'));
    const s = new AnthropicSummarizer('key');
    await expect(s.summarize(sampleConversation, 500)).rejects.toBeInstanceOf(SummarizerError);
    await expect(s.summarize(sampleConversation, 500)).rejects.toThrow('anthropic summarizer failed');
    // reset for next assertion
    mockCreate.mockRejectedValueOnce(new Error('rate limit exceeded'));
    try {
      await s.summarize(sampleConversation, 500);
    } catch (e) {
      expect(e).toBeInstanceOf(SummarizerError);
      expect((e as SummarizerError).cause).toBeInstanceOf(Error);
    }
  });

  it('wraps non-text response in SummarizerError', async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: 'tool_use', id: 'x', name: 'foo', input: {} }],
    });
    const s = new AnthropicSummarizer('key');
    await expect(s.summarize(sampleConversation, 500)).rejects.toBeInstanceOf(SummarizerError);
  });
});

// ---------------------------------------------------------------------------
// OpenAISummarizer
// ---------------------------------------------------------------------------

describe('OpenAISummarizer', () => {
  beforeEach(() => {
    mockChatCreate.mockReset();
  });

  it('has provider "openai"', () => {
    const s = new OpenAISummarizer('key');
    expect(s.provider).toBe('openai');
  });

  it('calls chat.completions.create with correct model and prompt, returns text', async () => {
    mockChatCreate.mockResolvedValueOnce({
      choices: [{ message: { content: 'OpenAI summary' } }],
    });
    const s = new OpenAISummarizer('test-key');
    const result = await s.summarize(sampleConversation, 500);
    expect(result).toBe('OpenAI summary');
    expect(mockChatCreate).toHaveBeenCalledOnce();
    const call = mockChatCreate.mock.calls[0][0];
    expect(call.model).toBe('gpt-4o-mini');
    expect(call.max_tokens).toBe(500);
    expect(call.messages[0].role).toBe('user');
    expect(call.messages[0].content).toContain('Summarize the following conversation');
  });

  it('wraps SDK error in SummarizerError', async () => {
    mockChatCreate.mockRejectedValueOnce(new Error('quota exceeded'));
    const s = new OpenAISummarizer('key');
    await expect(s.summarize(sampleConversation, 500)).rejects.toBeInstanceOf(SummarizerError);
    mockChatCreate.mockRejectedValueOnce(new Error('quota exceeded'));
    await expect(s.summarize(sampleConversation, 500)).rejects.toThrow('openai summarizer failed');
  });

  it('wraps empty response in SummarizerError', async () => {
    mockChatCreate.mockResolvedValueOnce({ choices: [{ message: { content: null } }] });
    const s = new OpenAISummarizer('key');
    await expect(s.summarize(sampleConversation, 500)).rejects.toBeInstanceOf(SummarizerError);
  });
});

// ---------------------------------------------------------------------------
// GoogleSummarizer
// ---------------------------------------------------------------------------

describe('GoogleSummarizer', () => {
  beforeEach(() => {
    mockGenerateContent.mockReset();
  });

  it('has provider "google"', () => {
    const s = new GoogleSummarizer('key');
    expect(s.provider).toBe('google');
  });

  it('calls generateContent with the prompt, returns text', async () => {
    mockGenerateContent.mockResolvedValueOnce({
      response: { text: () => 'Google summary' },
    });
    const s = new GoogleSummarizer('test-key');
    const result = await s.summarize(sampleConversation, 500);
    expect(result).toBe('Google summary');
    expect(mockGenerateContent).toHaveBeenCalledOnce();
    const [prompt] = mockGenerateContent.mock.calls[0];
    expect(prompt).toContain('Summarize the following conversation');
    expect(prompt).toContain('USER:');
  });

  it('wraps SDK error in SummarizerError', async () => {
    mockGenerateContent.mockRejectedValueOnce(new Error('API error'));
    const s = new GoogleSummarizer('key');
    await expect(s.summarize(sampleConversation, 500)).rejects.toBeInstanceOf(SummarizerError);
    mockGenerateContent.mockRejectedValueOnce(new Error('API error'));
    await expect(s.summarize(sampleConversation, 500)).rejects.toThrow('google summarizer failed');
  });

  it('wraps empty response in SummarizerError', async () => {
    mockGenerateContent.mockResolvedValueOnce({ response: { text: () => '' } });
    const s = new GoogleSummarizer('key');
    await expect(s.summarize(sampleConversation, 500)).rejects.toBeInstanceOf(SummarizerError);
  });
});

// ---------------------------------------------------------------------------
// createSummarizer factory
// ---------------------------------------------------------------------------

describe('createSummarizer', () => {
  it('returns extractiveSummarizer for "extractive"', () => {
    const s = createSummarizer('extractive', '');
    expect(s.provider).toBe('extractive');
    expect(s).toBe(extractiveSummarizer);
  });

  it('returns AnthropicSummarizer for "anthropic"', () => {
    const s = createSummarizer('anthropic', 'key');
    expect(s).toBeInstanceOf(AnthropicSummarizer);
    expect(s.provider).toBe('anthropic');
  });

  it('returns OpenAISummarizer for "openai"', () => {
    const s = createSummarizer('openai', 'key');
    expect(s).toBeInstanceOf(OpenAISummarizer);
    expect(s.provider).toBe('openai');
  });

  it('returns GoogleSummarizer for "google"', () => {
    const s = createSummarizer('google', 'key');
    expect(s).toBeInstanceOf(GoogleSummarizer);
    expect(s.provider).toBe('google');
  });
});

// ---------------------------------------------------------------------------
// buildPrompt truncation (tested indirectly via AnthropicSummarizer)
// ---------------------------------------------------------------------------

describe('buildPrompt truncation', () => {
  it('truncates conversation at ~8000 chars', async () => {
    // Create a conversation with many long messages that exceed 8000 chars total
    const longText = 'x'.repeat(1000);
    const messages = Array.from({ length: 20 }, (_, i) => ({
      role: i % 2 === 0 ? 'user' : 'assistant',
      text: longText,
    }));
    const conv = makeConversation(messages);

    mockCreate.mockResolvedValueOnce({
      content: [{ type: 'text', text: 'truncated summary' }],
    });

    const s = new AnthropicSummarizer('key');
    await s.summarize(conv, 500);

    // Find the call — may not be index 0 if previous tests ran in this describe
    const call = mockCreate.mock.calls[mockCreate.mock.calls.length - 1][0];
    const prompt: string = call.messages[0].content;
    // The prompt must NOT contain all 20 messages (20,000 chars of 'x's)
    // It should be capped at ~8000 chars of conversation text + the preamble header
    const fullUncappedLength = 20 * 1000; // all 20 messages' text alone
    expect(prompt.length).toBeLessThan(fullUncappedLength);
  });
});

import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { openExport } from '../src/exportFiles.js';
import { geminiReader } from '../src/readers/gemini.js';
import type { ExportFiles } from '../src/types.js';

const fixture = (p: string) => fileURLToPath(new URL(`./fixtures/${p}`, import.meta.url));
const open: ExportFiles[] = [];
const tmps: string[] = [];
async function openFx(p: string) {
  const f = await openExport(fixture(p));
  open.push(f);
  return f;
}
async function tmpExport(relPath: string, content: string) {
  const dir = await mkdtemp(join(tmpdir(), 'gemi-'));
  tmps.push(dir);
  const full = join(dir, relPath);
  await mkdir(join(full, '..'), { recursive: true });
  await writeFile(full, content);
  const f = await openExport(dir);
  open.push(f);
  return f;
}
afterEach(async () => {
  await Promise.all(open.splice(0).map((f) => f.close()));
  await Promise.all(tmps.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

describe('geminiReader.detect', () => {
  it('detects the new fixture', async () => {
    expect(geminiReader.detect(await openFx('gemini'))).toBe(true);
  });

  it('accepts files directly under Conversation History', async () => {
    const content = JSON.stringify({ conversation_turns: [], creation_time: '2024-01-01T00:00:00Z', last_modification_time: '2024-01-01T00:00:00Z', title: 'x' });
    expect(geminiReader.detect(await tmpExport('Takeout/Gemini in Workspace/Conversation History/conversation_123.txt', content))).toBe(true);
    expect(geminiReader.detect(await tmpExport('Conversation History/conversation_456.txt', content))).toBe(true);
  });

  it('rejects other layouts and is case-sensitive', async () => {
    const content = '[]';
    expect(geminiReader.detect(await tmpExport('Takeout/My Activity/Gemini Apps/MyActivity.json', content))).toBe(false);
    expect(geminiReader.detect(await tmpExport('conversation history/conversation_1.txt', content))).toBe(false);
    expect(geminiReader.detect(await tmpExport('Conversation History/conversation_abc.txt', content))).toBe(false);
  });

  it('does not detect ChatGPT or Claude fixtures', async () => {
    expect(geminiReader.detect(await openFx('chatgpt/single'))).toBe(false);
    expect(geminiReader.detect(await openFx('chatgpt/split'))).toBe(false);
    expect(geminiReader.detect(await openFx('claude'))).toBe(false);
  });
});

describe('geminiReader.read', () => {
  it('parses all three fixture files, sorted, oldest first', async () => {
    const r = await geminiReader.read(await openFx('gemini'));
    expect(r.conversations.map((c) => c.originalId)).toEqual([
      'conversation_001',
      'conversation_002',
      'conversation_003',
    ]);
  });

  it('parses title (truncated to 60 chars), createdAt, updatedAt from fixture', async () => {
    const r = await geminiReader.read(await openFx('gemini'));
    const c = r.conversations[0]!;
    expect(c.title).toBe('Hello Gemini');
    expect(c.createdAt).toBe('2024-03-12T10:00:00.000Z');
    expect(c.updatedAt).toBe('2024-03-12T10:01:00.000Z');
  });

  it('truncates title to 60 characters', async () => {
    const longTitle = 'x'.repeat(100);
    const f = await tmpExport(
      'Conversation History/conversation_999.txt',
      JSON.stringify({
        conversation_turns: [{ user_turn: { prompt: 'hi', turn_index: 0, turn_last_modified: '2024-01-01T00:00:00Z' } }],
        creation_time: '2024-01-01T00:00:00Z',
        last_modification_time: '2024-01-01T00:00:00Z',
        title: longTitle,
      }),
    );
    expect((await geminiReader.read(f)).conversations[0]!.title).toBe('x'.repeat(60));
  });

  it('parses message roles, text and times from fixture', async () => {
    const r = await geminiReader.read(await openFx('gemini'));
    const c = r.conversations[0]!;
    expect(c.source).toBe('gemini');
    expect(c.archiveId).toMatch(/^GEMI-2024-0312-[0-9a-f]{6}$/);
    expect(c.pinned).toBeNull();
    expect(c.project).toBeNull();
    expect(c.messages.map((m) => [m.order, m.role, m.time])).toEqual([
      [0, 'user', '2024-03-12T10:00:00.000Z'],
      [1, 'assistant', '2024-03-12T10:01:00.000Z'],
    ]);
    expect(c.messages[0]!.text).toBe('Hello Gemini');
  });

  it('joins multiple text[].data entries with \\n\\n', async () => {
    const r = await geminiReader.read(await openFx('gemini'));
    const assistant = r.conversations[0]!.messages[1]!;
    expect(assistant.role).toBe('assistant');
    expect(assistant.text).toBe('Hello! How can I help?\n\nLet me know what you need.');
  });

  it('handles user-only conversation (no system_turn, no assistant message, no warning)', async () => {
    const r = await geminiReader.read(await openFx('gemini'));
    const c = r.conversations[1]!;
    expect(c.originalId).toBe('conversation_002');
    expect(c.messages.map((m) => m.role)).toEqual(['user']);
    expect(r.warnings.some((w) => w.originalId === 'conversation_002' && /skipped/i.test(w.message))).toBe(false);
  });

  it('warns and skips an unrecognised turn type', async () => {
    const r = await geminiReader.read(await openFx('gemini'));
    const c = r.conversations[2]!;
    expect(c.originalId).toBe('conversation_003');
    // Should still have user and assistant messages; tool_turn is skipped with a warning
    expect(c.messages.map((m) => m.role)).toEqual(['user', 'assistant']);
    expect(r.warnings.some((w) => w.originalId === 'conversation_003' && /unrecognised turn/i.test(w.message))).toBe(true);
  });

  it('sets originalId to the filename stem', async () => {
    const r = await geminiReader.read(await openFx('gemini'));
    expect(r.conversations.map((c) => c.originalId)).toEqual([
      'conversation_001',
      'conversation_002',
      'conversation_003',
    ]);
  });

  it('sets pinned: null and project: null', async () => {
    const r = await geminiReader.read(await openFx('gemini'));
    for (const c of r.conversations) {
      expect(c.pinned).toBeNull();
      expect(c.project).toBeNull();
    }
  });

  it('warns and skips a file that is not valid JSON', async () => {
    const f = await tmpExport('Conversation History/conversation_9001.txt', '{not valid json');
    const r = await geminiReader.read(f);
    expect(r.conversations).toHaveLength(0);
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]!.kind).toBe('skipped-conversation');
    expect(r.warnings[0]!.message).toMatch(/not valid JSON/);
  });

  it('warns and skips a file missing conversation_turns', async () => {
    const f = await tmpExport(
      'Conversation History/conversation_9002.txt',
      JSON.stringify({ title: 'x', creation_time: '2024-01-01T00:00:00Z', last_modification_time: '2024-01-01T00:00:00Z' }),
    );
    const r = await geminiReader.read(f);
    expect(r.conversations).toHaveLength(0);
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]!.kind).toBe('skipped-conversation');
    expect(r.warnings[0]!.message).toMatch(/missing conversation_turns/);
  });

  it('warns and skips a conversation whose turns produce no messages', async () => {
    const f = await tmpExport(
      'Conversation History/conversation_9003.txt',
      JSON.stringify({
        conversation_turns: [{ tool_turn: { data: 'x', turn_index: 0, turn_last_modified: '2024-01-01T00:00:00Z' } }],
        creation_time: '2024-01-01T00:00:00Z',
        last_modification_time: '2024-01-01T00:00:00Z',
        title: 'empty',
      }),
    );
    const r = await geminiReader.read(f);
    expect(r.conversations).toHaveLength(0);
    const skipped = r.warnings.filter((w) => w.kind === 'skipped-conversation');
    expect(skipped).toHaveLength(1);
    expect(skipped[0]!.message).toMatch(/no messages/);
  });

  it('warns on missing or unparseable timestamps', async () => {
    const f = await tmpExport(
      'Conversation History/conversation_9004.txt',
      JSON.stringify({
        conversation_turns: [{ user_turn: { prompt: 'hi', turn_index: 0, turn_last_modified: '2024-01-01T00:00:00Z' } }],
        creation_time: 'not-a-date',
        last_modification_time: null,
        title: 'bad time',
      }),
    );
    const r = await geminiReader.read(f);
    expect(r.conversations).toHaveLength(1);
    const tsWarnings = r.warnings.filter((w) => /creation_time|last_modification_time/.test(w.message));
    expect(tsWarnings.length).toBeGreaterThanOrEqual(2);
  });

  it('throws when no conversation files are found', async () => {
    const f = await tmpExport('some/other/file.txt', 'hello');
    await expect(geminiReader.read(f)).rejects.toThrow(/No Gemini conversation files found/);
  });
});

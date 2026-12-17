import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { archiveId } from '../src/ids.js';
import { ArchiveStore } from '../src/store/ArchiveStore.js';
import type { Conversation, Message, ServiceId } from '../src/types.js';

let dir: string;
let store: ArchiveStore;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'archive-'));
  store = ArchiveStore.open(dir);
});
afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

const msg = (order: number, text: string, extra: Partial<Message> = {}): Message => ({
  order,
  role: order % 2 === 0 ? 'user' : 'assistant',
  text,
  time: null,
  model: null,
  branch: 'main',
  attachments: [],
  ...extra,
});

function conv(over: Partial<Conversation> = {}, source: ServiceId = 'chatgpt'): Conversation {
  const originalId = over.originalId ?? 'orig-1';
  const createdAt = over.createdAt ?? '2024-03-12T10:00:00Z';
  return {
    archiveId: archiveId(source, originalId, createdAt),
    source,
    originalId,
    title: 'Hello',
    createdAt,
    updatedAt: '2024-03-12T10:05:00Z',
    pinned: null,
    project: null,
    messages: [msg(0, 'hi'), msg(1, 'hello there')],
    ...over,
  };
}

test('upsert adds, then reports unchanged for identical content', () => {
  expect(store.upsert(conv())).toBe('added');
  expect(store.upsert(conv())).toBe('unchanged');
  expect(store.list()).toHaveLength(1);
});

test('upsert of a grown thread updates in place', () => {
  store.upsert(conv());
  const grown = conv({ updatedAt: '2024-03-13T00:00:00Z', messages: [msg(0, 'hi'), msg(1, 'hello there'), msg(2, 'more')] });
  expect(store.upsert(grown)).toBe('updated');
  expect(store.get(grown.archiveId)?.messages).toHaveLength(3);
  expect(store.list()).toHaveLength(1);
  expect(readFileSync(join(dir, 'conversations', `${grown.archiveId}.md`), 'utf8')).toContain('more');
});

test('same originalId from different sources are separate', () => {
  expect(store.upsert(conv({}, 'chatgpt'))).toBe('added');
  expect(store.upsert(conv({}, 'claude'))).toBe('added');
  expect(store.list()).toHaveLength(2);
  expect(store.list({ sources: ['claude'] })).toHaveLength(1);
});

test('user-set pin survives a re-import that reports pinned=null', () => {
  const c = conv();
  store.upsert(c);
  store.setPinned(c.archiveId, true);
  store.upsert({ ...c, pinned: null });
  expect(store.get(c.archiveId)?.pinned).toBe(true);
  expect(store.upsert({ ...c, pinned: null })).toBe('unchanged');
});

test('user-set pin is not overridden by an export that reports false', () => {
  const c = conv();
  store.upsert(c);
  store.setPinned(c.archiveId, true);
  store.upsert({ ...c, pinned: false });
  expect(store.get(c.archiveId)?.pinned).toBe(true);
});

test('an export pin applies when the user has not set one, and a change counts as updated', () => {
  const c = conv({ pinned: false });
  store.upsert(c);
  expect(store.upsert({ ...c, pinned: true })).toBe('updated');
  expect(store.get(c.archiveId)?.pinned).toBe(true);
  expect(readFileSync(join(dir, 'conversations', `${c.archiveId}.md`), 'utf8')).toContain('Pinned: yes');
});

test('list() reports charCount across all branches, messageCount, and orders by updated_at desc', () => {
  const a = conv({
    originalId: 'a',
    updatedAt: '2024-01-01T00:00:00Z',
    messages: [msg(0, 'abc'), msg(1, 'de'), msg(1, 'fghi', { branch: 'alt-1' })],
  });
  const b = conv({ originalId: 'b', updatedAt: '2024-05-01T00:00:00Z' });
  store.upsert(a);
  store.upsert(b);
  const rows = store.list();
  expect(rows.map((r) => r.archiveId)).toEqual([b.archiveId, a.archiveId]);
  const ra = rows.find((r) => r.archiveId === a.archiveId)!;
  expect(ra.charCount).toBe(9);
  expect(ra.messageCount).toBe(3);
});

test('get() returns main-branch messages first, then others, each by order', () => {
  const c = conv({
    messages: [msg(2, 'alt', { branch: 'alt-1' }), msg(1, 'second'), msg(0, 'first')],
  });
  store.upsert(c);
  expect(store.get(c.archiveId)?.messages.map((m) => m.text)).toEqual(['first', 'second', 'alt']);
});

test('a Markdown file exists at conversations/<archiveId>.md after upsert, with no temp file left', () => {
  const c = conv();
  store.upsert(c);
  const file = join(dir, 'conversations', `${c.archiveId}.md`);
  expect(existsSync(file)).toBe(true);
  expect(existsSync(`${file}.tmp`)).toBe(false);
});

test('open creates raw/ and archive.db; get returns null for unknown ids', () => {
  expect(existsSync(join(dir, 'raw'))).toBe(true);
  expect(existsSync(join(dir, 'archive.db'))).toBe(true);
  expect(store.get('nope')).toBeNull();
});

test('message fields including attachments round-trip', () => {
  const c = conv({
    messages: [
      msg(0, 'hi 🌍 日本語', {
        time: '2024-03-12T10:00:00Z',
        model: 'gpt-4',
        attachments: [{ fileName: 'a.png', mimeType: 'image/png', archivePath: 'raw/a.png' }],
      }),
    ],
  });
  store.upsert(c);
  expect(store.get(c.archiveId)).toEqual(c);
});

test('profile items de-duplicate on (source, kind, text)', () => {
  const item = { source: 'claude' as const, kind: 'memory' as const, text: 'likes tea' };
  store.addProfile([item, item]);
  store.addProfile([item, { ...item, source: 'chatgpt' }]);
  expect(store.listProfile()).toHaveLength(2);
});

test('import log round-trips in order', () => {
  const e = { source: 'gemini' as const, exportPath: '/x.zip', importedAt: '2024-01-01T00:00:00Z', added: 1, updated: 2, unchanged: 3, skipped: 4 };
  store.logImport(e);
  store.logImport({ ...e, added: 9 });
  expect(store.listImports().map((i) => i.added)).toEqual([1, 9]);
  expect(store.listImports()[0]).toEqual(e);
});

test('data persists across close and reopen', () => {
  const c = conv();
  store.upsert(c);
  store.close();
  store = ArchiveStore.open(dir);
  expect(store.get(c.archiveId)).toEqual(c);
});

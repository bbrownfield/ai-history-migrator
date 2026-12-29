import { mkdtemp, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import yazl from 'yazl';
import { isClaudeManifest, downloadManifestFiles, type FetchFn } from '../src/readers/claudeManifest.js';
import { openExport } from '../src/exportFiles.js';

// ── helpers ──────────────────────────────────────────────────────────────────

function makeManifest(overrides: Partial<Record<string, unknown>> = {}): string {
  return JSON.stringify({
    version: '1.0',
    created_at: '2026-12-29T18:14:40.123652+00:00',
    total_files: 2,
    data_files: [
      { batch_index: 0, export_url: 'https://claude.ai/export/abc/download/tok1', category: 'light_metadata', part: 0, filename: 'light_metadata-000.zip' },
      { batch_index: 1, export_url: 'https://claude.ai/export/abc/download/tok2', category: 'conversations', part: 0, filename: 'conversations-000.zip' },
    ],
    ...overrides,
  });
}

async function makeZipBuffer(entries: Record<string, string>): Promise<Buffer> {
  const zip = new yazl.ZipFile();
  for (const [name, content] of Object.entries(entries)) {
    zip.addBuffer(Buffer.from(content, 'utf8'), name);
  }
  zip.end();
  const chunks: Buffer[] = [];
  for await (const chunk of zip.outputStream) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

function makeFetch(responses: Record<string, { status: number; body?: Buffer }>): FetchFn {
  return async (url: string) => {
    const r = responses[url];
    if (!r) throw new Error(`Unexpected fetch: ${url}`);
    return {
      ok: r.status >= 200 && r.status < 300,
      status: r.status,
      body: r.body ? Readable.from([r.body]) : null,
    };
  };
}

// ── tests ─────────────────────────────────────────────────────────────────────

let dir: string;
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'claude-manifest-test-')); });
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

describe('isClaudeManifest', () => {
  it('recognises a canonical manifest filename', async () => {
    const { writeFile } = await import('node:fs/promises');
    const p = join(dir, 'manifest-f555295c-c2e2-4486-8036-64c40baee6fd-1798568025-5a377a4c-2026-12-29-18-14-40.json');
    await writeFile(p, makeManifest());
    const files = await openExport(p);
    expect(isClaudeManifest(files)).toBe(true);
    await files.close();
  });

  it('recognises a minimal manifest- prefix', async () => {
    const { writeFile } = await import('node:fs/promises');
    const p = join(dir, 'manifest-abc-123-def-2026-01-01-00-00-00.json');
    await writeFile(p, makeManifest());
    const files = await openExport(p);
    expect(isClaudeManifest(files)).toBe(true);
    await files.close();
  });

  it('does not match a plain conversations.json', async () => {
    const { writeFile } = await import('node:fs/promises');
    const p = join(dir, 'conversations.json');
    await writeFile(p, '[]');
    const files = await openExport(p);
    expect(isClaudeManifest(files)).toBe(false);
    await files.close();
  });
});

describe('downloadManifestFiles', () => {
  it('downloads all files and returns the conversations zip path', async () => {
    const convZip = await makeZipBuffer({ 'conversations.json': '[]' });
    const metaZip = await makeZipBuffer({ 'light_metadata.json': '{}' });
    const fetch = makeFetch({
      'https://claude.ai/export/abc/download/tok1': { status: 200, body: metaZip },
      'https://claude.ai/export/abc/download/tok2': { status: 200, body: convZip },
    });

    const dest = join(dir, 'raw');
    const { conversationsZip, allFiles } = await downloadManifestFiles(makeManifest(), dest, undefined, fetch);

    expect(conversationsZip).toBe(join(dest, 'conversations-000.zip'));
    expect(allFiles).toHaveLength(2);
    const saved = await readdir(dest);
    expect(saved).toContain('manifest.json');
    expect(saved).toContain('conversations-000.zip');
    expect(saved).toContain('light_metadata-000.zip');
  });

  it('throws a helpful message on a 410 expired link', async () => {
    const fetch = makeFetch({
      'https://claude.ai/export/abc/download/tok1': { status: 410 },
      'https://claude.ai/export/abc/download/tok2': { status: 200, body: await makeZipBuffer({}) },
    });
    await expect(downloadManifestFiles(makeManifest(), join(dir, 'raw'), undefined, fetch))
      .rejects.toThrow('expired');
  });

  it('throws a helpful message on a 404', async () => {
    const fetch = makeFetch({
      'https://claude.ai/export/abc/download/tok1': { status: 404 },
      'https://claude.ai/export/abc/download/tok2': { status: 200, body: await makeZipBuffer({}) },
    });
    await expect(downloadManifestFiles(makeManifest(), join(dir, 'raw'), undefined, fetch))
      .rejects.toThrow('expired');
  });

  it('throws when the manifest has no conversations category', async () => {
    const noConv = makeManifest({
      total_files: 1,
      data_files: [
        { batch_index: 0, export_url: 'https://claude.ai/export/abc/download/tok1', category: 'light_metadata', part: 0, filename: 'light_metadata-000.zip' },
      ],
    });
    const fetch = makeFetch({
      'https://claude.ai/export/abc/download/tok1': { status: 200, body: await makeZipBuffer({}) },
    });
    await expect(downloadManifestFiles(noConv, join(dir, 'raw'), undefined, fetch))
      .rejects.toThrow('conversations');
  });

  it('reports progress for each file', async () => {
    const convZip = await makeZipBuffer({ 'conversations.json': '[]' });
    const metaZip = await makeZipBuffer({});
    const fetch = makeFetch({
      'https://claude.ai/export/abc/download/tok1': { status: 200, body: metaZip },
      'https://claude.ai/export/abc/download/tok2': { status: 200, body: convZip },
    });
    const progress: string[] = [];
    await downloadManifestFiles(makeManifest(), join(dir, 'raw'), (p) => progress.push(p.filename), fetch);
    expect(progress).toEqual(['light_metadata-000.zip', 'conversations-000.zip']);
  });
});

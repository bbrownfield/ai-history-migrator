import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { run } from '../src/cli.js';
import { archiveId } from '../src/ids.js';
import { ArchiveStore } from '../src/store/ArchiveStore.js';

const root = join(__dirname, '..', '..', '..');
const cli = join(__dirname, '..', 'dist', 'cli.js');
const fx = (...p: string[]) => join(__dirname, 'fixtures', ...p);

beforeAll(() => {
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  execFileSync(npm, ['run', 'build'], { cwd: root, stdio: 'pipe' });
}, 120_000);

let tmp: string;
let archive: string;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'cli-'));
  archive = join(tmp, 'archive');
});
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

const migrate = (...args: string[]) => {
  const r = spawnSync('node', [cli, ...args], { encoding: 'utf8' });
  return { code: r.status, out: r.stdout, err: r.stderr };
};
const importAll = () => migrate('import', fx('chatgpt', 'single'), fx('claude'), fx('gemini'), '--archive', archive);

test('import prints one count line per export', () => {
  const r = importAll();
  expect(r.code).toBe(0);
  expect(r.out).toMatch(/^chatgpt: added \d+, updated 0, unchanged 0, stale 0, skipped \d+$/m);
  expect(r.out).toMatch(/^claude: added \d+, updated 0, unchanged 0, stale 0, skipped \d+$/m);
  expect(r.out).toMatch(/^gemini: added \d+, updated 0, unchanged 0, stale 0, skipped \d+$/m);
  expect(importAll().out).toMatch(/^chatgpt: added 0, updated 0, unchanged [1-9]/m);
});

test('import of an unrecognised folder exits 1 with one line; others still import', () => {
  const junk = join(tmp, 'junk');
  mkdirSync(junk);
  writeFileSync(join(junk, 'x.txt'), 'hi');
  const r = migrate('import', junk, fx('claude'), '--archive', archive);
  expect(r.code).toBe(1);
  expect(r.err.trim().split('\n')).toHaveLength(1);
  expect(r.err).toMatch(/^Unrecognised export:/);
  expect(r.out).toMatch(/^claude: added/m);
});

test('list, pin, list --pinned, unpin', () => {
  importAll();
  const all = migrate('list', '--archive', archive).out.trim().split('\n');
  expect(all.length).toBeGreaterThan(2);
  const id = all[0]!.split('  ')[0]!;
  expect(id).toMatch(/^(CGPT|CLDE|GEMI)-\d{4}-\d{4}-[0-9a-f]{6}$/);
  expect(migrate('pin', id, '--archive', archive).code).toBe(0);
  // Some fixture conversations are already pinned by their export, so look for this ID.
  const pinned = migrate('list', '--archive', archive, '--pinned').out.trim().split('\n');
  expect(pinned.find((l) => l.startsWith(id))).toMatch(/  pinned  /);
  expect(migrate('pin', id, '--archive', archive, '--unset').code).toBe(0);
  expect(migrate('list', '--archive', archive, '--pinned').out).not.toContain(id);
  const claudeOnly = migrate('list', '--archive', archive, '--source', 'claude').out.trim().split('\n');
  expect(claudeOnly.every((l) => l.includes('  claude  '))).toBe(true);
});

test('package --to gemini writes files and prints codes and checklist', () => {
  importAll();
  const first = migrate('list', '--archive', archive).out.split('\n')[0]!.split('  ')[0]!;
  migrate('pin', first, '--archive', archive);
  const outDir = join(tmp, 'pkg');
  const r = migrate('package', '--archive', archive, '--to', 'gemini', '--out', outDir);
  expect(r.code).toBe(0);
  expect(existsSync(join(outDir, 'manifest.json'))).toBe(true);
  expect(r.out).toMatch(/upload\/archive-part-01\.md/);
  expect(r.out).toMatch(/^Full: \d+, summarized: \d+, index lines: \d+, omitted: \d+$/m);
  expect(r.out).toMatch(/^Master check code: \S+$/m);
  expect(r.out).toMatch(/^1\. .+ \[verify: manual\]$/m);
  expect(r.out).toMatch(/\[verify: code\]$/m);
});

test('package prints manifest warnings', () => {
  importAll();
  const r = migrate('package', '--archive', archive, '--to', 'claude', '--from', 'chatgpt', '--out', join(tmp, 'pkg2'));
  expect(r.code).toBe(0);
  expect(r.out).toContain(
    "Warnings:\n  ChatGPT exports don't record pinned threads; mark them with `migrate pin` (or in the app) and package again.\n",
  );
});

test('error cases exit 1 with a single stderr line', () => {
  importAll();
  const cases: [string[], RegExp][] = [
    [['list', '--archive', join(tmp, 'nope')], /^Archive not found: .*nope$/],
    [['pin', 'CGPT-0000-0000-000000', '--archive', archive], /^Unknown archive ID: CGPT-0000-0000-000000$/],
    [['package', '--archive', archive, '--to', 'bard', '--out', join(tmp, 'o')], /^Unknown service: bard \(use chatgpt, claude or gemini\)$/],
    [['list', '--archive', archive, '--source', 'x'], /^Unknown service: x/],
  ];
  for (const [args, re] of cases) {
    const r = migrate(...args);
    expect(r.code).toBe(1);
    expect(r.err.trim()).toMatch(re);
    expect(r.err.trim().split('\n')).toHaveLength(1);
  }
});

test('run() returns the exit code in-process', async () => {
  const write = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  try {
    const code = await run(['node', 'migrate', 'list', '--archive', join(tmp, 'missing')]);
    expect(code).toBe(1);
    expect(String(write.mock.calls[0]?.[0])).toMatch(/^Archive not found: /);
  } finally {
    write.mockRestore();
  }
});

test('list shows a multi-line title on one line', async () => {
  const store = ArchiveStore.open(archive);
  const createdAt = '2024-03-12T10:00:00Z';
  store.upsert({
    archiveId: archiveId('chatgpt', 'ml', createdAt), source: 'chatgpt', originalId: 'ml',
    title: 'Two\nlines  here', createdAt, updatedAt: createdAt, pinned: null, project: null,
    messages: [{ order: 0, role: 'user', text: 'x', time: null, model: null, branch: 'main', attachments: [] }],
  });
  store.close();
  const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
  try {
    expect(await run(['node', 'migrate', 'list', '--archive', archive])).toBe(0);
    const printed = write.mock.calls.map((c) => String(c[0])).join('');
    expect(printed).toMatch(/  Two lines here\n$/);
  } finally {
    write.mockRestore();
  }
});

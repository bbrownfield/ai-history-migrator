#!/usr/bin/env node
import { existsSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Command, CommanderError } from 'commander';
import { importExport } from './readers/index.js';
import { oneLine } from './text.js';
import { ArchiveStore } from './store/ArchiveStore.js';
import type { ServiceId } from './types.js';
import { writePackage } from './writers/writePackage.js';

const SERVICE_IDS: ServiceId[] = ['chatgpt', 'claude', 'gemini'];

/** An expected failure: printed as one line, exit code 1. */
class CliError extends Error {}

const out = (line = ''): void => void process.stdout.write(line + '\n');
const err = (line: string): void => void process.stderr.write(line + '\n');

function parseService(x: string): ServiceId {
  if ((SERVICE_IDS as string[]).includes(x)) return x as ServiceId;
  throw new CliError(`Unknown service: ${x} (use chatgpt, claude or gemini)`);
}

function openExisting(archive: string): ArchiveStore {
  const dir = resolve(archive);
  if (!existsSync(join(dir, 'archive.db'))) throw new CliError(`Archive not found: ${archive}`);
  return ArchiveStore.open(dir);
}

async function withExistingArchive<T>(archive: string, fn: (s: ArchiveStore) => T | Promise<T>): Promise<T> {
  const store = openExisting(archive);
  try {
    return await fn(store);
  } finally {
    store.close();
  }
}

async function importCmd(paths: string[], opts: { archive: string }): Promise<number> {
  const store = ArchiveStore.open(resolve(opts.archive));
  let failed = false;
  try {
    for (const p of paths) {
      try {
        const r = await importExport(p, store);
        out(`${r.source}: added ${r.added}, updated ${r.updated}, unchanged ${r.unchanged}, stale ${r.stale}, skipped ${r.skipped}`);
        for (const w of r.warnings) out(`  warning: ${w.originalId ? `${w.originalId}: ` : ''}${w.message}`);
      } catch (e) {
        failed = true;
        err(e instanceof Error ? e.message : String(e));
      }
    }
  } finally {
    store.close();
  }
  return failed ? 1 : 0;
}

function listCmd(opts: { archive: string; source?: string; pinned?: boolean }): Promise<number> {
  const source = opts.source ? parseService(opts.source) : undefined;
  return withExistingArchive(opts.archive, (store) => {
    let items = store.list(source ? { sources: [source] } : undefined);
    if (opts.pinned) items = items.filter((i) => i.pinned === true);
    for (const i of items) {
      out(
        [i.archiveId, i.source, i.updatedAt.slice(0, 10), i.charCount, i.pinned ? 'pinned' : '-', oneLine(i.title)].join('  '),
      );
    }
    return 0;
  });
}

function pinCmd(ids: string[], opts: { archive: string; unset?: boolean }): Promise<number> {
  return withExistingArchive(opts.archive, (store) => {
    const known = new Set(store.list().map((i) => i.archiveId));
    const unknown = ids.find((id) => !known.has(id));
    if (unknown !== undefined) throw new CliError(`Unknown archive ID: ${unknown}`);
    for (const id of ids) store.setPinned(id, !opts.unset);
    out(`${opts.unset ? 'Unpinned' : 'Pinned'} ${ids.length} conversation${ids.length === 1 ? '' : 's'}`);
    return 0;
  });
}

function packageCmd(opts: { archive: string; to: string; out: string; from?: string }): Promise<number> {
  const destination = parseService(opts.to);
  const sources = opts.from ? opts.from.split(',').map((s) => parseService(s.trim())) : undefined;
  return withExistingArchive(opts.archive, async (store) => {
    const outDir = resolve(opts.out);
    const m = await writePackage(store, { destination, outDir, sources });
    out('Files written:');
    for (const f of m.files) out(`  upload/${f}`);
    for (const f of [m.startersFile, m.memoryFile, 'manifest.json']) if (f) out(`  ${f}`);
    out(
      `Full: ${m.full.length}, summarized: ${m.summarized.length}, index lines: ${m.indexed.length}, omitted: ${m.omitted.length}`,
    );
    if (m.warnings.length > 0) {
      out('Warnings:');
      for (const w of m.warnings) out(`  ${w}`);
    }
    out(`Master check code: ${m.masterCheckCode}`);
    out();
    out('Checklist:');
    m.checklist.forEach((s, i) => {
      out(`${i + 1}. ${s.text}${s.verify === 'code' ? ' [verify: code]' : s.verify === 'manual' ? ' [verify: manual]' : ''}`);
    });
    return 0;
  });
}

export function buildProgram(onExit: (code: number) => void): Command {
  const program = new Command('migrate')
    .description('Move AI chat history between ChatGPT, Claude and Gemini')
    .exitOverride();
  const action = (fn: (...a: never[]) => Promise<number>) => async (...a: unknown[]) => {
    onExit(await (fn as (...x: unknown[]) => Promise<number>)(...a));
  };

  program
    .command('import')
    .description('Import one or more export files or folders into the archive')
    .argument('<paths...>', 'export ZIP, folder or JSON file')
    .requiredOption('--archive <dir>', 'archive folder (created if missing)')
    .action(action(importCmd));
  program
    .command('list')
    .description('List conversations in the archive')
    .requiredOption('--archive <dir>', 'archive folder')
    .option('--source <id>', 'only this source service')
    .option('--pinned', 'only pinned conversations')
    .action(action(listCmd));
  program
    .command('pin')
    .description('Pin (or unpin) conversations by archive ID')
    .argument('<archiveId...>', 'archive IDs')
    .requiredOption('--archive <dir>', 'archive folder')
    .option('--unset', 'unpin instead of pin')
    .action(action(pinCmd));
  program
    .command('package')
    .description('Write an upload package for a destination service')
    .requiredOption('--archive <dir>', 'archive folder')
    .requiredOption('--to <service>', 'destination: chatgpt, claude or gemini')
    .requiredOption('--out <dir>', 'output folder (must be empty or missing)')
    .option('--from <ids>', 'comma-separated source services (default: all but the destination)')
    .action(action(packageCmd));
  return program;
}

/** Runs the CLI and returns the exit code; never throws. `argv` is like process.argv. */
export async function run(argv: string[]): Promise<number> {
  let code = 0;
  const program = buildProgram((c) => {
    code = Math.max(code, c);
  });
  try {
    await program.parseAsync(argv);
  } catch (e) {
    if (e instanceof CommanderError) return e.exitCode === 0 ? 0 : 1;
    err(e instanceof Error ? e.message : String(e));
    return 1;
  }
  return code;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  // exitCode rather than exit(), so piped output is flushed before the process ends.
  process.exitCode = await run(process.argv);
}

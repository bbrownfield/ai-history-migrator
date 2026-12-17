import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeCheckCode } from '../ids.js';
import { SUMMARY_CHARS, extractiveSummarizer, planUpload } from '../plan/planner.js';
import type { Summarizer } from '../plan/planner.js';
import { renderConversation } from '../render/markdown.js';
import { SERVICE_NAMES, buildStarter } from '../starters.js';
import type { ArchiveStore } from '../store/ArchiveStore.js';
import type { Conversation, ServiceId } from '../types.js';
import { checklistFor } from './checklists.js';
import type { ChecklistStep } from './checklists.js';
import { LIMITS } from './limits.js';
import { PART_HEADER_RESERVE, packParts, safeEnd } from './packParts.js';
import type { PackBlock } from './packParts.js';

export type { ChecklistStep, VerifyKind } from './checklists.js';
export { checklistFor } from './checklists.js';
export { LIMITS } from './limits.js';
export type { DestinationLimits } from './limits.js';

export interface PackageManifest {
  destination: ServiceId;
  createdAt: string;
  masterCheckCode: string;
  files: string[];
  /** 'memory.txt' when written, else null. */
  memoryFile: string | null;
  /** 'pinned-starters.md' when written (there are pinned threads), else null. */
  startersFile: string | null;
  full: string[];
  summarized: string[];
  starters: { archiveId: string; checkCode: string }[];
  checklist: ChecklistStep[];
}

export interface PackageOptions {
  destination: ServiceId;
  outDir: string;
  sources?: ServiceId[];
  summarizer?: Summarizer;
  /** Fixed clock for deterministic output (tests). */
  now?: Date;
}

const SERVICES: ServiceId[] = ['chatgpt', 'claude', 'gemini'];
const STARTER_SUMMARY_CHARS = 1500;
const day = (iso: string): string => new Date(iso).toISOString().slice(0, 10);
const oneLine = (s: string): string => s.replace(/\s+/g, ' ').trim();

/** One summaries-section entry, at most SUMMARY_CHARS characters including its newline. */
async function summaryEntry(c: Conversation, summarizer: Summarizer): Promise<string> {
  const summary = await summarizer.summarize(c, SUMMARY_CHARS - 200);
  const dates = `Dates: ${day(c.createdAt)} to ${day(c.updatedAt)}`;
  const fixed = (title: string): string => `Archive ID: ${c.archiveId}\nTitle: ${title}\n${dates}\n${summary}\n`;
  let title = oneLine(c.title);
  const over = fixed(title).length - SUMMARY_CHARS;
  if (over > 0) {
    const keep = Math.max(0, title.length - over - 1);
    title = title.slice(0, safeEnd(title, keep)).trimEnd() + '…';
  }
  const entry = fixed(title);
  return entry.length <= SUMMARY_CHARS ? entry : entry.slice(0, safeEnd(entry, SUMMARY_CHARS - 1)) + '\n';
}

function memoryText(store: ArchiveStore, sources: ServiceId[]): string | null {
  const items = store.listProfile().filter((p) => sources.includes(p.source));
  if (items.length === 0) return null;
  const lines: string[] = [];
  for (const s of SERVICES) {
    const mine = items.filter((p) => p.source === s);
    if (mine.length === 0) continue;
    if (lines.length > 0) lines.push('');
    lines.push(`From ${SERVICE_NAMES[s]}:`);
    for (const p of mine) {
      lines.push(`- ${p.kind === 'custom_instructions' ? '(instructions) ' : ''}${p.text}`);
    }
  }
  return lines.join('\n') + '\n';
}

export async function writePackage(store: ArchiveStore, opts: PackageOptions): Promise<PackageManifest> {
  const { destination, outDir } = opts;
  const sources = opts.sources ?? SERVICES.filter((s) => s !== destination);
  const summarizer = opts.summarizer ?? extractiveSummarizer;
  const limits = LIMITS[destination];

  if (existsSync(outDir) && !statSync(outDir).isDirectory()) {
    throw new Error(`Output path is not a folder: ${outDir}`);
  }
  if (existsSync(outDir) && readdirSync(outDir).length > 0) {
    throw new Error(`Output folder is not empty: ${outDir}`);
  }

  const createdAt = (opts.now ?? new Date()).toISOString();
  const masterCheckCode = makeCheckCode(`${destination}:${createdAt}:master`);
  const items = store.list({ sources });

  const load = (id: string): Conversation => {
    const c = store.get(id);
    if (!c) throw new Error(`Conversation missing from archive: ${id}`);
    return c;
  };

  // The planner must see what is actually written: the rendered length (headers and
  // message headings included) plus the one-character separator between blocks.
  // The per-part reserve below also covers the summaries heading and continuation headers.
  const sized = items.map((i) => ({ ...i, charCount: renderConversation(load(i.archiveId)).length + 1 }));
  const baseBudget =
    Math.min(limits.maxTotalChars, limits.maxFiles * limits.maxFileChars) -
    limits.maxFiles * PART_HEADER_RESERVE;

  let plan: ReturnType<typeof planUpload>;
  let parts: string[] = [];
  for (let attempt = 0; ; attempt++) {
    plan = planUpload(sized, Math.floor(baseBudget * 0.9 ** attempt));
    const blocks: PackBlock[] = plan.full.map((id) => ({ archiveId: id, text: renderConversation(load(id)) }));
    for (const [i, id] of plan.summarized.entries()) {
      const entry = await summaryEntry(load(id), summarizer);
      blocks.push({
        archiveId: id,
        text: (i === 0 ? '## Summaries of older conversations\n\n' : '') + entry,
      });
    }
    parts = packParts(blocks, masterCheckCode, limits.maxFileChars);
    if (parts.length <= limits.maxFiles) break;
    if (attempt === 4) {
      throw new Error(`Package needs ${parts.length} files but ${destination} allows ${limits.maxFiles}`);
    }
  }

  const pinned = items
    .filter((i) => i.pinned === true)
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || (a.archiveId < b.archiveId ? -1 : 1));
  const starters: PackageManifest['starters'] = [];
  const starterTexts: string[] = [];
  for (const p of pinned) {
    const c = load(p.archiveId);
    const checkCode = makeCheckCode(`${destination}:${createdAt}:${p.archiveId}`);
    starters.push({ archiveId: p.archiveId, checkCode });
    starterTexts.push(buildStarter(c, await summarizer.summarize(c, STARTER_SUMMARY_CHARS), checkCode));
  }

  const memory = memoryText(store, sources);

  mkdirSync(join(outDir, 'upload'), { recursive: true });
  const files = parts.map((_, i) => `archive-part-${String(i + 1).padStart(2, '0')}.md`);
  parts.forEach((text, i) => writeFileSync(join(outDir, 'upload', files[i]!), text, 'utf8'));
  if (starterTexts.length > 0) {
    writeFileSync(join(outDir, 'pinned-starters.md'), starterTexts.join('\n---\n\n'), 'utf8');
  }
  if (memory !== null) writeFileSync(join(outDir, 'memory.txt'), memory, 'utf8');

  const manifest: PackageManifest = {
    destination,
    createdAt,
    masterCheckCode,
    files,
    memoryFile: memory !== null ? 'memory.txt' : null,
    startersFile: starterTexts.length > 0 ? 'pinned-starters.md' : null,
    full: plan.full,
    summarized: plan.summarized,
    starters,
    checklist: [],
  };
  manifest.checklist = checklistFor(destination, manifest);
  writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  return manifest;
}

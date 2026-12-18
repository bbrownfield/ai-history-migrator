import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeChecklistDoc } from './checklistDoc.js';
import { makeCheckCode } from '../ids.js';
import { SUMMARY_CHARS, extractiveSummarizer, indexEntry, planUpload } from '../plan/planner.js';
import type { Summarizer } from '../plan/planner.js';
import { renderConversation } from '../render/markdown.js';
import { SERVICE_NAMES, buildStarter } from '../starters.js';
import type { ArchiveStore } from '../store/ArchiveStore.js';
import { cutWithEllipsis, oneLine, safeEnd } from '../text.js';
import type { Conversation, ConversationSummary, ServiceId } from '../types.js';
import { checklistFor } from './checklists.js';
import type { ChecklistStep } from './checklists.js';
import { LIMITS } from './limits.js';
import { PART_HEADER_RESERVE, packParts } from './packParts.js';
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
  /** Threads listed only by an index line (archive ID, title, dates). */
  indexed: string[];
  /** Threads not in the upload files at all (still in the archive). */
  omitted: string[];
  /** Things the user should know before uploading: pinned threads not in full, shrunk summaries, omissions, limits. */
  warnings: string[];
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
const SUMMARY_TITLE_MAX = 120;
const SUMMARIES_HEADING = '## Summaries of older conversations\n\n';
const INDEX_HEADING = '## Index of other conversations\n\n';

/** One summaries-section entry, at most maxChars characters including its final newline. */
async function summaryEntry(c: Conversation, maxChars: number, summarizer: Summarizer): Promise<string> {
  const idLine = `Archive ID: ${c.archiveId}\n`;
  const dates = `Dates: ${day(c.createdAt)} to ${day(c.updatedAt)}\n`;
  const fixed = idLine.length + dates.length + 'Title: \n'.length;
  const titleMax = Math.max(0, Math.min(SUMMARY_TITLE_MAX, Math.floor((maxChars - fixed) / 2)));
  const head = `${idLine}Title: ${cutWithEllipsis(oneLine(c.title), titleMax)}\n${dates}`;
  const room = maxChars - head.length - 1;
  const summary = room > 0 ? await summarizer.summarize(c, room) : '';
  const entry = summary === '' ? head : `${head}${summary}\n`;
  return entry.length <= maxChars ? entry : entry.slice(0, safeEnd(entry, maxChars - 1)) + '\n';
}

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

function planWarnings(
  dest: ServiceId,
  items: ConversationSummary[],
  sources: ServiceId[],
  plan: ReturnType<typeof planUpload>,
): string[] {
  const name = SERVICE_NAMES[dest];
  const warnings: string[] = [];
  const how = (id: string): string =>
    plan.summarized.includes(id) ? 'as a summary' : plan.indexed.includes(id) ? 'as an index line' : 'not at all';
  for (const p of items.filter((i) => i.pinned === true && !plan.full.includes(i.archiveId))) {
    warnings.push(
      `Pinned thread ${p.archiveId} (${cutWithEllipsis(oneLine(p.title), 80)}) is too large to include in full; it is in the upload ${how(p.archiveId)}, and its starter still has a summary.`,
    );
  }
  if (plan.summarized.length > 0 && plan.summaryChars < SUMMARY_CHARS) {
    warnings.push(
      `Summaries were shortened to ${plan.summaryChars} characters each to fit ${name}'s limits.`,
    );
  }
  if (plan.indexed.length > 0) {
    warnings.push(
      `${plural(plan.indexed.length, 'thread')} ${plan.indexed.length === 1 ? 'is' : 'are'} listed only by an index line (archive ID, title, dates) to fit ${name}'s limits.`,
    );
  }
  if (plan.omitted.length > 0) {
    warnings.push(
      `${plural(plan.omitted.length, 'thread')} did not fit ${name}'s limits even as index lines and ${plan.omitted.length === 1 ? 'is' : 'are'} not in the upload (still in your archive; see "omitted" in manifest.json).`,
    );
  }
  for (const s of sources) {
    const mine = items.filter((i) => i.source === s);
    if (mine.length > 0 && mine.every((i) => i.pinned === null)) {
      warnings.push(
        `${SERVICE_NAMES[s]} exports don't record pinned threads; mark them with \`migrate pin\` (or in the app) and package again.`,
      );
    }
  }
  return warnings;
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
  const byId = new Map(items.map((i) => [i.archiveId, i]));
  const baseBudget =
    Math.min(limits.maxTotalChars, limits.maxFiles * limits.maxFileChars) -
    limits.maxFiles * PART_HEADER_RESERVE;

  let plan: ReturnType<typeof planUpload>;
  let parts: string[] = [];
  for (let attempt = 0; ; attempt++) {
    plan = planUpload(sized, Math.floor(baseBudget * 0.9 ** attempt));
    const blocks: PackBlock[] = plan.full.map((id) => ({ archiveId: id, text: renderConversation(load(id)) }));
    for (const [i, id] of plan.summarized.entries()) {
      // The planner counts the one-character separator inside summaryChars.
      const entry = await summaryEntry(load(id), plan.summaryChars - 1, summarizer);
      blocks.push({ archiveId: id, text: (i === 0 ? SUMMARIES_HEADING : '') + entry });
    }
    for (const [i, id] of plan.indexed.entries()) {
      const s = byId.get(id)!;
      blocks.push({ archiveId: id, text: (i === 0 ? INDEX_HEADING : '') + indexEntry(s) });
    }
    parts = packParts(blocks, masterCheckCode, limits.maxFileChars);
    // Retrying with a smaller budget is the last resort for packing fragmentation only.
    if (parts.length <= limits.maxFiles || attempt === 4) break;
  }

  const warnings = planWarnings(destination, items, sources, plan);
  const totalChars = parts.reduce((n, p) => n + p.length, 0);
  if (parts.length > limits.maxFiles) {
    warnings.push(
      `The upload has ${parts.length} files but ${SERVICE_NAMES[destination]} allows ${limits.maxFiles}; upload the rest separately or package fewer sources.`,
    );
  }
  if (totalChars > limits.maxTotalChars) {
    warnings.push(
      `The upload has ${totalChars} characters, over ${SERVICE_NAMES[destination]}'s limit of ${limits.maxTotalChars}.`,
    );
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
    indexed: plan.indexed,
    omitted: plan.omitted,
    warnings,
    starters,
    checklist: [],
  };
  manifest.checklist = checklistFor(destination, manifest);
  writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  writeChecklistDoc(manifest.checklist, outDir);
  return manifest;
}

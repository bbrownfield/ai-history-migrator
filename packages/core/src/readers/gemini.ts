import { convert } from 'html-to-text';
import { archiveId } from '../ids.js';
import type { Attachment, Conversation, ExportFiles, Message, Reader, ReadResult, ReadWarning } from '../types.js';

/** Exchanges closer together than this are grouped into one conversation. */
export const GEMINI_SESSION_GAP_MINUTES = 30;

const ACTIVITY_FILE = /(^|\/)(Gemini Apps|Gemini)\/MyActivity\.json$/;
/** English Takeout titles prompts "Prompted <text>"; the space may be a no-break space. */
const PROMPT_PREFIX = /^Prompted[\s\u00a0]+/;
const TITLE_MAX = 60;

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

const NAMED: Record<string, string> = { quot: '"', amp: '&', apos: "'", lt: '<', gt: '>', nbsp: '\u00a0' };

/** Decode HTML entities in one pass, so `&amp;quot;` becomes `&quot;` and no further. */
function decodeEntities(s: string): string {
  return s.replace(/&(?:#(\d+)|#[xX]([0-9a-fA-F]+)|([a-zA-Z]+));/g, (whole, dec, hex, name) => {
    if (name !== undefined) return NAMED[name] ?? whole;
    const cp = dec !== undefined ? Number(dec) : parseInt(hex as string, 16);
    return Number.isInteger(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : whole;
  });
}

function htmlToText(html: string): string {
  return convert(html, { wordwrap: false }).trim();
}

interface Exchange {
  time: string;
  ms: number;
  prompt: string;
  reply: string;
  files: string[];
}

export const geminiReader: Reader = {
  service: 'gemini',

  detect(files: ExportFiles): boolean {
    return files.list().some((n) => ACTIVITY_FILE.test(n));
  },

  async read(files: ExportFiles): Promise<ReadResult> {
    const path = files
      .list()
      .filter((n) => ACTIVITY_FILE.test(n))
      .sort((a, b) => a.length - b.length)[0];
    if (path === undefined) throw new Error('No Gemini Apps MyActivity.json found: not a Gemini Takeout export');

    let parsed: unknown;
    try {
      parsed = JSON.parse(await files.readText(path));
    } catch (e) {
      throw new Error(`Cannot parse ${path} as JSON: ${(e as Error).message}`);
    }
    if (!Array.isArray(parsed)) {
      throw new Error(`${path} is not a Gemini activity list (expected a JSON array)`);
    }

    const warnings: ReadWarning[] = [];
    const warn = (message: string, count?: number): void => {
      warnings.push({ kind: 'skipped-item', originalId: null, message, ...(count === undefined ? {} : { count }) });
    };

    const exchanges: Exchange[] = [];
    let notExchanges = 0;
    parsed.forEach((entry, i) => {
      if (!isObj(entry)) {
        warn(`Skipped activity entry #${i}: not an object`);
        return;
      }
      if (typeof entry.title !== 'string' || entry.title === '') {
        warn(`Skipped activity entry #${i}${typeof entry.time === 'string' ? ` (${entry.time})` : ''}: no title`);
        return;
      }
      const prefix = PROMPT_PREFIX.exec(entry.title);
      if (prefix === null) {
        notExchanges++;
        return;
      }
      const ms = typeof entry.time === 'string' ? new Date(entry.time).getTime() : NaN;
      if (Number.isNaN(ms)) {
        warn(`Skipped activity entry #${i} (${JSON.stringify(entry.title.slice(0, 40))}): no readable time`);
        return;
      }
      const time = new Date(ms).toISOString();

      const parts: string[] = [];
      if (entry.safeHtmlItem !== undefined && entry.safeHtmlItem !== null) {
        const items = Array.isArray(entry.safeHtmlItem) ? entry.safeHtmlItem : [entry.safeHtmlItem];
        for (const item of items) {
          if (!isObj(item) || typeof item.html !== 'string') {
            warn(`Exchange at ${time}: skipped a safeHtmlItem entry with no html`);
            continue;
          }
          const text = htmlToText(item.html);
          if (text !== '') parts.push(text);
        }
      }

      const files: string[] = [];
      if (entry.attachedFiles !== undefined && entry.attachedFiles !== null) {
        if (!Array.isArray(entry.attachedFiles)) {
          warn(`Exchange at ${time}: attachedFiles is not a list; ignored`);
        } else {
          for (const f of entry.attachedFiles) {
            if (typeof f === 'string' && f !== '') files.push(f);
            else warn(`Exchange at ${time}: skipped an attachedFiles entry that is not a file name`);
          }
        }
      }

      exchanges.push({
        time,
        ms,
        prompt: decodeEntities(entry.title.slice(prefix[0].length)).trim(),
        reply: parts.join('\n\n'),
        files,
      });
    });
    if (notExchanges > 0) {
      warn(
        `Skipped ${notExchanges} activity entr${notExchanges === 1 ? 'y' : 'ies'} that ${notExchanges === 1 ? 'is' : 'are'} not prompts (e.g. "Used Gemini Apps", feedback)`,
        notExchanges,
      );
    }
    if (parsed.length > 0 && exchanges.length === 0) {
      warnings.push({
        kind: 'note',
        originalId: null,
        message:
          "No Gemini prompts were recognised in this Takeout; it may be in a language this version doesn't support yet.",
      });
    }

    // Takeout lists newest first: reverse so equal times keep their original order, then sort oldest first.
    exchanges.reverse();
    exchanges.sort((a, b) => a.ms - b.ms);

    const groups: Exchange[][] = [];
    const gapMs = GEMINI_SESSION_GAP_MINUTES * 60_000;
    for (const ex of exchanges) {
      const group = groups[groups.length - 1];
      const last = group?.[group.length - 1];
      if (group && last && ex.ms - last.ms < gapMs) group.push(ex);
      else groups.push([ex]);
    }

    const conversations: Conversation[] = [];
    for (const group of groups) {
      const first = group[0]!;
      const last = group[group.length - 1]!;
      const originalId = first.time;
      const messages: Message[] = [];
      for (const ex of group) {
        const attachments: Attachment[] = ex.files.map((f) => ({ fileName: f, mimeType: null, archivePath: null }));
        let text = ex.prompt;
        for (const f of ex.files) text += `${text === '' ? '' : '\n\n'}[attachment: ${f}]`;
        if (text.trim() === '' && ex.reply === '') {
          warnings.push({ kind: 'skipped-item', originalId, message: `Skipped an exchange at ${ex.time}: empty prompt and no reply` });
          continue;
        }
        messages.push({ order: messages.length, role: 'user', text, time: ex.time, model: null, branch: 'main', attachments });
        if (ex.reply !== '') {
          messages.push({ order: messages.length, role: 'assistant', text: ex.reply, time: ex.time, model: null, branch: 'main', attachments: [] });
        }
      }
      if (messages.length === 0) {
        warnings.push({ kind: 'skipped-conversation', originalId, message: 'Skipped: conversation has no messages' });
        continue;
      }
      const titleSource = first.prompt.replace(/\s+/g, ' ');
      const title = [...titleSource].slice(0, TITLE_MAX).join('') || 'Untitled conversation';
      conversations.push({
        archiveId: archiveId('gemini', originalId, first.time),
        source: 'gemini',
        originalId,
        title,
        createdAt: first.time,
        updatedAt: last.time,
        pinned: null,
        project: null,
        messages,
      });
    }

    return { conversations, profile: [], warnings };
  },
};

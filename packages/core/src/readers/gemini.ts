import { archiveId } from '../ids.js';
import type { Conversation, ExportFiles, Message, Reader, ReadResult, ReadWarning } from '../types.js';

const CONV_FILE = /(^|\/)Conversation History\/conversation_\d+\.txt$/;
const TITLE_MAX = 60;

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

function safeDate(s: unknown): string | null {
  if (typeof s !== 'string') return null;
  const ms = new Date(s).getTime();
  if (Number.isNaN(ms)) return null;
  return new Date(ms).toISOString();
}

export const geminiReader: Reader = {
  service: 'gemini',

  detect(files: ExportFiles): boolean {
    return files.list().some((n) => CONV_FILE.test(n));
  },

  async read(files: ExportFiles): Promise<ReadResult> {
    const paths = files
      .list()
      .filter((n) => CONV_FILE.test(n))
      .sort();

    if (paths.length === 0) {
      throw new Error('No Gemini conversation files found: not a Gemini Takeout export');
    }

    const warnings: ReadWarning[] = [];
    const conversations: Conversation[] = [];

    for (const path of paths) {
      // Derive originalId from filename stem (e.g. "conversation_001")
      const stem = path.replace(/.*\//, '').replace(/\.txt$/, '');
      const originalId = stem;

      let parsed: unknown;
      try {
        parsed = JSON.parse(await files.readText(path));
      } catch (e) {
        warnings.push({
          kind: 'skipped-conversation',
          originalId,
          message: `Skipped ${path}: not valid JSON — ${(e as Error).message}`,
        });
        continue;
      }

      if (!isObj(parsed) || !Array.isArray(parsed.conversation_turns)) {
        warnings.push({
          kind: 'skipped-conversation',
          originalId,
          message: `Skipped ${path}: missing conversation_turns array`,
        });
        continue;
      }

      const createdAt = safeDate(parsed.creation_time);
      if (createdAt === null) {
        warnings.push({
          kind: 'skipped-item',
          originalId,
          message: `${path}: missing or unparseable creation_time`,
        });
      }
      const updatedAt = safeDate(parsed.last_modification_time);
      if (updatedAt === null) {
        warnings.push({
          kind: 'skipped-item',
          originalId,
          message: `${path}: missing or unparseable last_modification_time`,
        });
      }

      const messages: Message[] = [];

      for (const turn of parsed.conversation_turns as unknown[]) {
        if (!isObj(turn)) continue;

        if (isObj(turn.user_turn) && typeof turn.user_turn.prompt === 'string') {
          const ut = turn.user_turn;
          const time = safeDate(ut.turn_last_modified);
          messages.push({
            order: messages.length,
            role: 'user',
            text: ut.prompt as string,
            time,
            model: null,
            branch: 'main',
            attachments: [],
          });
        } else if (isObj(turn.system_turn) && Array.isArray(turn.system_turn.text)) {
          const st = turn.system_turn;
          const time = safeDate(st.turn_last_modified);
          const parts = (st.text as unknown[])
            .filter((entry): entry is Json => isObj(entry) && typeof entry.data === 'string')
            .map((entry) => entry.data as string);
          const text = parts.join('\n\n');
          messages.push({
            order: messages.length,
            role: 'assistant',
            text,
            time,
            model: null,
            branch: 'main',
            attachments: [],
          });
        } else {
          // Unknown turn type — warn and skip
          const turnKeys = Object.keys(turn).join(', ');
          warnings.push({
            kind: 'skipped-item',
            originalId,
            message: `${path}: skipped unrecognised turn type (keys: ${turnKeys})`,
          });
        }
      }

      if (messages.length === 0) {
        warnings.push({
          kind: 'skipped-conversation',
          originalId,
          message: `Skipped ${path}: conversation has no messages`,
        });
        continue;
      }

      const rawTitle = typeof parsed.title === 'string' ? parsed.title.replace(/\s+/g, ' ') : '';
      const title = [...rawTitle].slice(0, TITLE_MAX).join('') || 'Untitled conversation';

      const resolvedCreatedAt = createdAt ?? messages[0]!.time ?? new Date().toISOString();
      const resolvedUpdatedAt = updatedAt ?? messages[messages.length - 1]!.time ?? resolvedCreatedAt;

      conversations.push({
        archiveId: archiveId('gemini', originalId, resolvedCreatedAt),
        source: 'gemini',
        originalId,
        title,
        createdAt: resolvedCreatedAt,
        updatedAt: resolvedUpdatedAt,
        pinned: null,
        project: null,
        messages,
      });
    }

    return { conversations, profile: [], warnings };
  },
};

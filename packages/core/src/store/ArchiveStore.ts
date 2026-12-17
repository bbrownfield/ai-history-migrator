import Database from 'better-sqlite3';
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { archiveId as makeArchiveId, contentHash } from '../ids.js';
import { renderConversation } from '../render/markdown.js';
import type {
  Attachment,
  Conversation,
  ConversationSummary,
  Message,
  ProfileItem,
  Role,
  ServiceId,
} from '../types.js';
import { SCHEMA_SQL } from './schema.js';

export type UpsertResult = 'added' | 'updated' | 'unchanged' | 'stale';

export interface UpsertOutcome {
  result: UpsertResult;
  /** The stored archive ID (may differ from the incoming `archiveId` after a collision). */
  archiveId: string;
}

export interface ImportLogEntry {
  source: ServiceId;
  exportPath: string;
  importedAt: string;
  added: number;
  updated: number;
  unchanged: number;
  /** Conversations whose stored copy was newer than the export's. */
  stale: number;
  skipped: number;
}

interface ConversationRow {
  archive_id: string;
  source: ServiceId;
  original_id: string;
  title: string;
  created_at: string;
  updated_at: string;
  pinned: number | null;
  pinned_by_user: number;
  project: string | null;
  content_hash: string;
  char_count: number;
  message_count: number;
}

interface MessageRow {
  ord: number;
  role: Role;
  text: string;
  time: string | null;
  model: string | null;
  branch: string;
  attachments_json: string;
}

const toBool = (v: number | null): boolean | null => (v === null ? null : v !== 0);
const fromBool = (v: boolean | null): number | null => (v === null ? null : v ? 1 : 0);

/** SQLite database plus one Markdown file per conversation. */
export class ArchiveStore {
  private constructor(
    readonly dir: string,
    private readonly db: Database.Database,
  ) {}

  /** Creates `dir`, `archive.db`, `conversations/` and `raw/` as needed. */
  static open(dir: string): ArchiveStore {
    mkdirSync(join(dir, 'conversations'), { recursive: true });
    mkdirSync(join(dir, 'raw'), { recursive: true });
    const db = new Database(join(dir, 'archive.db'));
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    db.exec(SCHEMA_SQL);
    const importCols = db.prepare('PRAGMA table_info(imports)').all() as { name: string }[];
    if (!importCols.some((col) => col.name === 'stale')) {
      db.exec('ALTER TABLE imports ADD COLUMN stale INTEGER NOT NULL DEFAULT 0');
    }
    return new ArchiveStore(dir, db);
  }

  /**
   * Stores a conversation, looked up by (source, originalId).
   * - added: new conversation. Its archive ID is `c.archiveId` unless another conversation
   *   already has that ID; then the hash suffix is lengthened (8, 10, … hex) until it is free.
   * - stale: the stored copy is newer (later updated_at); it is kept untouched.
   * - unchanged: same content hash, updated_at, pinned value and project.
   * - updated: anything else rewrites the row, its messages and the Markdown file.
   * The returned archiveId is the stored one, which callers must use from then on.
   * The export's pinned value applies only when it is not null and the user has not set a pin.
   * A missing Markdown file is rewritten whatever the result.
   */
  upsert(c: Conversation): UpsertOutcome {
    const hash = contentHash(c);
    const charCount = c.messages.reduce((n, m) => n + m.text.length, 0);

    const outcome = this.db.transaction((): UpsertOutcome => {
      const existing = this.db
        .prepare('SELECT * FROM conversations WHERE source = ? AND original_id = ?')
        .get(c.source, c.originalId) as ConversationRow | undefined;

      if (existing && Date.parse(c.updatedAt) < Date.parse(existing.updated_at)) {
        return { result: 'stale', archiveId: existing.archive_id };
      }

      let pinned = c.pinned;
      let pinnedByUser = 0;
      if (existing) {
        pinnedByUser = existing.pinned_by_user;
        if (existing.pinned_by_user === 1 || c.pinned === null) pinned = toBool(existing.pinned);
      }

      if (
        existing &&
        existing.content_hash === hash &&
        existing.updated_at === c.updatedAt &&
        existing.pinned === fromBool(pinned) &&
        existing.project === c.project
      ) {
        return { result: 'unchanged', archiveId: existing.archive_id };
      }

      const params = {
        source: c.source,
        originalId: c.originalId,
        title: c.title,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
        pinned: fromBool(pinned),
        pinnedByUser,
        project: c.project,
        hash,
        charCount,
        messageCount: c.messages.length,
      };
      let archiveId: string;
      if (existing) {
        // Keep the stored ID even if a re-import reports a different createdAt.
        archiveId = existing.archive_id;
        this.db
          .prepare(
            `UPDATE conversations SET title = @title, created_at = @createdAt, updated_at = @updatedAt,
               pinned = @pinned, project = @project, content_hash = @hash,
               char_count = @charCount, message_count = @messageCount
             WHERE archive_id = @archiveId`,
          )
          .run({ ...params, archiveId });
      } else {
        archiveId = this.freeArchiveId(c);
        this.db
          .prepare(
            `INSERT INTO conversations (archive_id, source, original_id, title, created_at, updated_at,
               pinned, pinned_by_user, project, content_hash, char_count, message_count)
             VALUES (@archiveId, @source, @originalId, @title, @createdAt, @updatedAt,
               @pinned, @pinnedByUser, @project, @hash, @charCount, @messageCount)`,
          )
          .run({ ...params, archiveId });
      }

      this.db.prepare('DELETE FROM messages WHERE archive_id = ?').run(archiveId);
      const insert = this.db.prepare(
        `INSERT INTO messages (archive_id, ord, role, text, time, model, branch, attachments_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const m of c.messages) {
        insert.run(
          archiveId,
          m.order,
          m.role,
          m.text,
          m.time,
          m.model,
          m.branch,
          JSON.stringify(m.attachments),
        );
      }
      return { result: existing ? 'updated' : 'added', archiveId };
    })();

    const changed = outcome.result === 'added' || outcome.result === 'updated';
    if (changed || !existsSync(this.markdownPath(outcome.archiveId))) {
      const stored = this.get(outcome.archiveId);
      if (stored) this.writeMarkdown(stored);
    }
    return outcome;
  }

  /** `c.archiveId`, or the same ID with a longer hash suffix if another conversation holds it. */
  private freeArchiveId(c: Conversation): string {
    const taken = this.db.prepare('SELECT 1 FROM conversations WHERE archive_id = ?');
    if (!taken.get(c.archiveId)) return c.archiveId;
    for (let hexChars = 8; hexChars <= 64; hexChars += 2) {
      const candidate = makeArchiveId(c.source, c.originalId, c.createdAt, hexChars);
      if (!taken.get(candidate)) return candidate;
    }
    throw new Error(`No free archive ID for ${c.source} conversation ${c.originalId}`);
  }

  /** Rewrites every conversation's Markdown file; returns how many were written. */
  rebuildMarkdown(): number {
    mkdirSync(join(this.dir, 'conversations'), { recursive: true });
    const ids = this.db.prepare('SELECT archive_id FROM conversations ORDER BY archive_id').all() as {
      archive_id: string;
    }[];
    let n = 0;
    for (const { archive_id } of ids) {
      const c = this.get(archive_id);
      if (!c) continue;
      this.writeMarkdown(c);
      n++;
    }
    return n;
  }

  private markdownPath(archiveId: string): string {
    return join(this.dir, 'conversations', `${archiveId}.md`);
  }

  private writeMarkdown(c: Conversation): void {
    const file = this.markdownPath(c.archiveId);
    const tmp = `${file}.tmp`;
    writeFileSync(tmp, renderConversation(c), 'utf8');
    renameSync(tmp, file);
  }

  get(archiveId: string): Conversation | null {
    const row = this.db.prepare('SELECT * FROM conversations WHERE archive_id = ?').get(archiveId) as
      | ConversationRow
      | undefined;
    if (!row) return null;
    const rows = this.db
      .prepare('SELECT ord, role, text, time, model, branch, attachments_json FROM messages WHERE archive_id = ?')
      .all(archiveId) as MessageRow[];
    const messages: Message[] = rows
      .map((r) => ({
        order: r.ord,
        role: r.role,
        text: r.text,
        time: r.time,
        model: r.model,
        branch: r.branch,
        attachments: JSON.parse(r.attachments_json) as Attachment[],
      }))
      .sort(
        (a, b) =>
          Number(b.branch === 'main') - Number(a.branch === 'main') ||
          a.order - b.order ||
          (a.branch < b.branch ? -1 : a.branch > b.branch ? 1 : 0),
      );
    return {
      archiveId: row.archive_id,
      source: row.source,
      originalId: row.original_id,
      title: row.title,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      pinned: toBool(row.pinned),
      project: row.project,
      messages,
    };
  }

  /** Newest first by updated_at. */
  list(filter?: { sources?: ServiceId[] }): ConversationSummary[] {
    const sources = filter?.sources;
    if (sources && sources.length === 0) return [];
    const where = sources ? `WHERE source IN (${sources.map(() => '?').join(',')})` : '';
    const rows = this.db
      .prepare(`SELECT * FROM conversations ${where} ORDER BY updated_at DESC, archive_id ASC`)
      .all(...(sources ?? [])) as ConversationRow[];
    return rows.map((r) => ({
      archiveId: r.archive_id,
      source: r.source,
      title: r.title,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      pinned: toBool(r.pinned),
      charCount: r.char_count,
      messageCount: r.message_count,
    }));
  }

  /** A user-set pin is sticky: later imports no longer override it. Also rewrites the Markdown. */
  setPinned(archiveId: string, pinned: boolean): void {
    const info = this.db
      .prepare('UPDATE conversations SET pinned = ?, pinned_by_user = 1 WHERE archive_id = ?')
      .run(pinned ? 1 : 0, archiveId);
    if (info.changes === 0) throw new Error(`No such conversation: ${archiveId}`);
    const c = this.get(archiveId);
    if (c) this.writeMarkdown(c);
  }

  addProfile(items: ProfileItem[]): void {
    const insert = this.db.prepare('INSERT OR IGNORE INTO profile (source, kind, text) VALUES (?, ?, ?)');
    this.db.transaction(() => {
      for (const i of items) insert.run(i.source, i.kind, i.text);
    })();
  }

  listProfile(): ProfileItem[] {
    return this.db.prepare('SELECT source, kind, text FROM profile ORDER BY rowid').all() as ProfileItem[];
  }

  logImport(e: ImportLogEntry): void {
    this.db
      .prepare(
        `INSERT INTO imports (source, export_path, imported_at, added, updated, unchanged, stale, skipped)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(e.source, e.exportPath, e.importedAt, e.added, e.updated, e.unchanged, e.stale, e.skipped);
  }

  listImports(): ImportLogEntry[] {
    const rows = this.db.prepare('SELECT * FROM imports ORDER BY id').all() as Array<{
      source: ServiceId;
      export_path: string;
      imported_at: string;
      added: number;
      updated: number;
      unchanged: number;
      stale: number;
      skipped: number;
    }>;
    return rows.map((r) => ({
      source: r.source,
      exportPath: r.export_path,
      importedAt: r.imported_at,
      added: r.added,
      updated: r.updated,
      unchanged: r.unchanged,
      stale: r.stale,
      skipped: r.skipped,
    }));
  }

  close(): void {
    this.db.close();
  }
}

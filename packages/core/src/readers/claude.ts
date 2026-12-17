import { archiveId } from '../ids.js';
import type {
  Attachment,
  Conversation,
  ExportFiles,
  Message,
  ProfileItem,
  Reader,
  ReadResult,
  ReadWarning,
  Role,
} from '../types.js';

const BARE_FILE = /(^|\/)conversations\.json$/;
const SPLIT_FILE = /(^|\/)conversations-\d+\.json$/;
const CHATGPT_COMPANION = /(^|\/)(chat\.html|message_feedback\.json|user\.json|shared_conversations\.json)$/;

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

const iso = (v: unknown): string | null => {
  if (typeof v !== 'string' || v === '') return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

const folderOf = (path: string): string => path.slice(0, path.length - 'conversations.json'.length);

function normaliseRole(sender: unknown): Role | null {
  if (sender === 'human' || sender === 'user') return 'user';
  if (sender === 'assistant') return 'assistant';
  return null;
}

/** Message text: `text`, else the text blocks of a `content` array (newer exports). */
function baseText(m: Json): string {
  if (typeof m.text === 'string' && m.text.trim() !== '') return m.text;
  if (Array.isArray(m.content)) {
    return m.content
      .map((b) => (isObj(b) && typeof b.text === 'string' ? b.text : ''))
      .filter((s) => s !== '')
      .join('\n');
  }
  return typeof m.text === 'string' ? m.text : '';
}

function convertMessage(raw: Json, order: number, originalId: string, warnings: ReadWarning[]): Message | null {
  const role = normaliseRole(raw.sender);
  if (role === null) {
    warnings.push({
      kind: 'skipped-item',
      originalId,
      message: `Skipped message ${String(raw.uuid ?? order)}: unknown sender ${JSON.stringify(raw.sender ?? null)}`,
    });
    return null;
  }
  let text = baseText(raw);
  if (text.trim() === '') text = '';
  const attachments: Attachment[] = [];
  const addAttachment = (a: Attachment): void => {
    if (!attachments.some((x) => x.fileName === a.fileName)) attachments.push(a);
  };

  for (const a of Array.isArray(raw.attachments) ? raw.attachments : []) {
    if (!isObj(a)) {
      warnings.push({ kind: 'skipped-item', originalId, message: `Message ${String(raw.uuid ?? order)}: skipped an attachment entry that is not an object` });
      continue;
    }
    const name = str(a.file_name) ?? 'unnamed';
    text += `${text === '' ? '' : '\n\n'}[attachment: ${name}]`;
    const content = typeof a.extracted_content === 'string' ? a.extracted_content : '';
    if (content !== '') text += `\n${content}`;
    addAttachment({ fileName: name, mimeType: str(a.file_type), archivePath: null });
  }
  for (const f of Array.isArray(raw.files) ? raw.files : []) {
    const name = isObj(f) ? str(f.file_name) : null;
    if (name === null) {
      warnings.push({ kind: 'skipped-item', originalId, message: `Message ${String(raw.uuid ?? order)}: skipped a files entry with no file_name` });
      continue;
    }
    const marker = `[attachment: ${name}]`;
    if (!text.includes(marker)) text += `${text === '' ? '' : '\n\n'}${marker}`;
    addAttachment({ fileName: name, mimeType: null, archivePath: null });
  }

  if (text.trim() === '' && attachments.length === 0) return null;
  let time: string | null = null;
  if (raw.created_at !== undefined && raw.created_at !== null) {
    time = iso(raw.created_at);
    if (time === null) warnings.push({ kind: 'note', originalId, message: `Message ${String(raw.uuid ?? order)} has an unreadable time; left blank` });
  }
  return { order, role, text, time, model: null, branch: 'main', attachments };
}

function convertConversation(
  raw: Json,
  warnings: ReadWarning[],
  projectNames: Map<string, string>,
): Conversation | null {
  const originalId = str(raw.uuid);
  if (originalId === null) {
    warnings.push({ kind: 'skipped-conversation', originalId: null, message: 'Skipped a conversation with no uuid' });
    return null;
  }
  if (!Array.isArray(raw.chat_messages)) {
    warnings.push({ kind: 'skipped-conversation', originalId, message: 'Skipped: conversation has no chat_messages' });
    return null;
  }
  const createdAt = iso(raw.created_at);
  if (createdAt === null) {
    warnings.push({ kind: 'skipped-conversation', originalId, message: 'Skipped: conversation has no valid created_at' });
    return null;
  }
  let updatedAt = iso(raw.updated_at);
  if (updatedAt === null) {
    if (raw.updated_at !== undefined && raw.updated_at !== null) {
      warnings.push({ kind: 'note', originalId, message: 'updated_at is unreadable; used created_at' });
    }
    updatedAt = createdAt;
  }

  const messages: Message[] = [];
  for (const m of raw.chat_messages) {
    if (!isObj(m)) {
      warnings.push({ kind: 'skipped-item', originalId, message: 'Skipped a chat_messages entry that is not an object' });
      continue;
    }
    const msg = convertMessage(m, messages.length, originalId, warnings);
    if (msg) messages.push(msg);
  }
  if (messages.length === 0) {
    warnings.push({ kind: 'skipped-conversation', originalId, message: 'Skipped: conversation has no messages' });
    return null;
  }

  const projectUuid = str(raw.project_uuid) ?? (isObj(raw.project) ? str(raw.project.uuid) : null);
  const projectName = isObj(raw.project) ? str(raw.project.name) : null;
  const project =
    projectUuid === null ? projectName : (projectNames.get(projectUuid) ?? projectName ?? projectUuid);
  return {
    archiveId: archiveId('claude', originalId, createdAt),
    source: 'claude',
    originalId,
    title: str(raw.name) ?? 'Untitled conversation',
    createdAt,
    updatedAt,
    pinned: typeof raw.is_starred === 'boolean' ? raw.is_starred : null,
    project,
    messages,
  };
}

async function readJson(files: ExportFiles, path: string, warnings: ReadWarning[]): Promise<unknown> {
  try {
    return JSON.parse(await files.readText(path));
  } catch (e) {
    warnings.push({ kind: 'skipped-item', originalId: null, message: `Could not read ${path}: ${(e as Error).message}` });
    return undefined;
  }
}

/** project uuid -> name, for projects that have both. */
function projectNameMap(parsed: unknown): Map<string, string> {
  const names = new Map<string, string>();
  if (!Array.isArray(parsed)) return names;
  for (const p of parsed) {
    if (!isObj(p)) continue;
    const uuid = str(p.uuid);
    const name = str(p.name);
    if (uuid !== null && name !== null) names.set(uuid, name);
  }
  return names;
}

function projectProfile(parsed: unknown, warnings: ReadWarning[], path: string): ProfileItem[] {
  if (!Array.isArray(parsed)) {
    warnings.push({ kind: 'skipped-item', originalId: null, message: `${path} is not a list of projects; ignored` });
    return [];
  }
  const out: ProfileItem[] = [];
  let skipped = 0;
  for (const p of parsed) {
    if (!isObj(p)) {
      skipped++;
      continue;
    }
    const template = str(p.prompt_template);
    if (template === null || template.trim() === '') continue;
    out.push({
      source: 'claude',
      kind: 'custom_instructions',
      text: `Project ${str(p.name) ?? str(p.uuid) ?? 'Untitled'}: ${template}`,
    });
  }
  if (skipped > 0) {
    warnings.push({ kind: 'skipped-item', count: skipped, originalId: null, message: `${path}: skipped ${skipped} project entr${skipped === 1 ? 'y' : 'ies'} that ${skipped === 1 ? 'is' : 'are'} not objects` });
  }
  return out;
}

function memoryEntry(v: unknown): string | null {
  if (typeof v === 'string') return v.trim() === '' ? null : v;
  if (isObj(v)) {
    for (const k of ['memory', 'content', 'text']) {
      const s = v[k];
      if (typeof s === 'string' && s.trim() !== '') return s;
    }
  }
  return null;
}

function memoryProfile(parsed: unknown, warnings: ReadWarning[], path: string): ProfileItem[] {
  let list: unknown[] | null = null;
  if (Array.isArray(parsed)) list = parsed;
  else if (isObj(parsed)) {
    if (Array.isArray(parsed.memories)) list = parsed.memories;
    else if (typeof parsed.conversations_memory === 'string') list = [parsed.conversations_memory];
  } else if (typeof parsed === 'string') list = [parsed];

  if (list === null) {
    warnings.push({ kind: 'skipped-item', originalId: null, message: `${path} has an unrecognised shape; memories not imported` });
    return [];
  }
  const out: ProfileItem[] = [];
  let unknown = 0;
  for (const item of list) {
    const text = memoryEntry(item);
    if (text !== null) out.push({ source: 'claude', kind: 'memory', text });
    else if (!(typeof item === 'string')) unknown++;
  }
  if (unknown > 0) {
    warnings.push({ kind: 'skipped-item', count: unknown, originalId: null, message: `${path}: ${unknown} memory entr${unknown === 1 ? 'y' : 'ies'} in an unrecognised shape were not imported` });
  }
  return out;
}

export const claudeReader: Reader = {
  service: 'claude',

  detect(files: ExportFiles): boolean {
    const names = files.list();
    const bare = names.filter((n) => BARE_FILE.test(n));
    if (bare.length === 0) return false;
    if (bare.some((n) => names.includes(`${folderOf(n)}users.json`))) return true;
    if (names.some((n) => SPLIT_FILE.test(n))) return false;
    return !names.some((n) => CHATGPT_COMPANION.test(n));
  },

  async read(files: ExportFiles): Promise<ReadResult> {
    const names = files.list();
    const convPath = names.filter((n) => BARE_FILE.test(n)).sort((a, b) => a.length - b.length)[0];
    if (convPath === undefined) throw new Error('No conversations.json found: not a Claude export');

    let parsed: unknown;
    try {
      parsed = JSON.parse(await files.readText(convPath));
    } catch (e) {
      throw new Error(`Cannot parse ${convPath} as JSON: ${(e as Error).message}`);
    }
    if (!Array.isArray(parsed)) {
      throw new Error(`${convPath} is not a Claude conversation list (expected a JSON array)`);
    }
    const rawConversations = parsed.filter(isObj);
    const skippedEntries = parsed.length - rawConversations.length;
    if (rawConversations.length > 0 && !rawConversations.some((o) => 'chat_messages' in o)) {
      throw new Error('Conversation files do not look like a Claude export (no "chat_messages" in any conversation)');
    }

    const warnings: ReadWarning[] = [];
    if (skippedEntries > 0) {
      warnings.push({ kind: 'skipped-conversation', count: skippedEntries, originalId: null, message: `Skipped ${skippedEntries} conversation entr${skippedEntries === 1 ? 'y' : 'ies'} that ${skippedEntries === 1 ? 'is' : 'are'} not objects` });
    }
    const dir = folderOf(convPath);
    const profile: ProfileItem[] = [];
    let projectNames = new Map<string, string>();
    if (names.includes(`${dir}projects.json`)) {
      const p = await readJson(files, `${dir}projects.json`, warnings);
      if (p !== undefined) {
        projectNames = projectNameMap(p);
        profile.push(...projectProfile(p, warnings, `${dir}projects.json`));
      }
    }

    const byId = new Map<string, Conversation>();
    for (const raw of rawConversations) {
      let c: Conversation | null;
      try {
        c = convertConversation(raw, warnings, projectNames);
      } catch (e) {
        warnings.push({
          kind: 'skipped-conversation',
          originalId: str(raw.uuid),
          message: `Skipped: unexpected error converting conversation: ${(e as Error).message}`,
        });
        continue;
      }
      if (!c) continue;
      const prev = byId.get(c.originalId);
      if (prev) {
        warnings.push({
          kind: 'note',
          originalId: c.originalId,
          message: 'Duplicate conversation uuid; kept the copy with the later updated_at',
        });
        if (c.updatedAt <= prev.updatedAt) continue;
      }
      byId.set(c.originalId, c);
    }
    const conversations = [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));

    if (names.includes(`${dir}memories.json`)) {
      const m = await readJson(files, `${dir}memories.json`, warnings);
      if (m !== undefined) profile.push(...memoryProfile(m, warnings, `${dir}memories.json`));
    }
    return { conversations, profile, warnings };
  },
};

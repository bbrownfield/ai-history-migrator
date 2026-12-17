import { archiveId } from '../ids.js';
import type {
  Conversation,
  ExportFiles,
  Message,
  ProfileItem,
  Reader,
  ReadResult,
  ReadWarning,
  Role,
} from '../types.js';

const CONVERSATION_FILE = /(^|\/)conversations(-\d+)?\.json$/;
const SPLIT_FILE = /(^|\/)conversations-\d+\.json$/;
const BARE_FILE = /(^|\/)conversations\.json$/;
const COMPANION = /(^|\/)(chat\.html|message_feedback\.json|user\.json|shared_conversations\.json)$/;
const CLAUDE_COMPANION = /(^|\/)users\.json$/;

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

interface Node {
  id: string;
  parent: string | null;
  children: string[];
  message: Json | null;
}

const iso = (seconds: unknown): string | null => {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds)) return null;
  const d = new Date(Math.round(seconds * 1000));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

function partText(part: unknown): string {
  if (typeof part === 'string') return part;
  if (isObj(part)) {
    const type = typeof part.content_type === 'string' ? part.content_type : 'unknown';
    if (type === 'image_asset_pointer') return `[image: ${String(part.asset_pointer)}]`;
    return `[${type}]`;
  }
  return '';
}

/** Content types whose text is read by messageText. */
const TEXT_TYPES = new Set(['text', 'multimodal_text', 'code']);
/** Content types that carry nothing to keep in the transcript (custom instructions are read separately). */
const IGNORED_TYPES = new Set(['thoughts', 'reasoning_recap', 'user_editable_context']);

/** True when some field other than content_type holds a non-empty value. */
function hasPayload(content: Json): boolean {
  return Object.entries(content).some(([k, v]) => {
    if (k === 'content_type' || v === null || v === undefined) return false;
    if (typeof v === 'string') return v.trim() !== '';
    if (Array.isArray(v)) return v.length > 0;
    if (isObj(v)) return Object.keys(v).length > 0;
    return true;
  });
}

/**
 * Custom instructions ("About me" / "How to respond") from user_editable_context
 * system nodes. Field names follow the observed export format.
 */
function customInstructions(raw: Json): ProfileItem[] {
  if (!isObj(raw.mapping)) return [];
  const out: ProfileItem[] = [];
  for (const node of Object.values(raw.mapping)) {
    if (!isObj(node) || !isObj(node.message) || !isObj(node.message.content)) continue;
    const content = node.message.content;
    if (content.content_type !== 'user_editable_context') continue;
    for (const [field, label] of [
      ['user_profile', 'About me'],
      ['user_instructions', 'How to respond'],
    ] as const) {
      const v = content[field];
      if (typeof v === 'string' && v.trim() !== '') {
        out.push({ source: 'chatgpt', kind: 'custom_instructions', text: `${label}: ${v}` });
      }
    }
  }
  return out;
}

function messageText(content: unknown): string {
  if (!isObj(content)) return '';
  if (content.content_type === 'code' && typeof content.text === 'string') return content.text;
  if (Array.isArray(content.parts)) {
    return content.parts.map(partText).filter((s) => s !== '').join('\n');
  }
  return typeof content.text === 'string' ? content.text : '';
}

function normaliseRole(role: unknown): Role | null {
  if (role === 'user' || role === 'assistant' || role === 'system' || role === 'tool') return role;
  if (role === 'function') return 'tool';
  return null;
}

function toNodes(mapping: Json): Map<string, Node> {
  const nodes = new Map<string, Node>();
  for (const [key, raw] of Object.entries(mapping)) {
    if (!isObj(raw)) continue;
    nodes.set(key, {
      id: key,
      parent: typeof raw.parent === 'string' ? raw.parent : null,
      children: Array.isArray(raw.children)
        ? raw.children.filter((c): c is string => typeof c === 'string')
        : [],
      message: isObj(raw.message) ? raw.message : null,
    });
  }
  return nodes;
}

/** Node ids from the root down to `leaf`. Guards against cycles. */
function pathTo(nodes: Map<string, Node>, leaf: string): string[] {
  const path: string[] = [];
  const seen = new Set<string>();
  let cur: string | null = leaf;
  while (cur !== null && !seen.has(cur)) {
    const node = nodes.get(cur);
    if (!node) break;
    seen.add(cur);
    path.push(cur);
    cur = node.parent;
  }
  return path.reverse();
}

function convertConversation(
  raw: Json,
  warnings: ReadWarning[],
  hasPinFields: boolean,
): Conversation | null {
  const idRaw = raw.id ?? raw.conversation_id;
  const originalId = typeof idRaw === 'string' && idRaw !== '' ? idRaw : null;
  if (originalId === null) {
    warnings.push({ kind: 'skipped-conversation', originalId: null, message: 'Skipped a conversation with no id' });
    return null;
  }
  if (!isObj(raw.mapping)) {
    warnings.push({ kind: 'skipped-conversation', originalId, message: 'Skipped: conversation has no message mapping' });
    return null;
  }
  const createdAt = iso(raw.create_time);
  if (createdAt === null) {
    warnings.push({ kind: 'skipped-conversation', originalId, message: 'Skipped: conversation has no valid create_time' });
    return null;
  }

  const nodes = toNodes(raw.mapping);
  const leaves = [...nodes.values()].filter((n) => n.children.every((c) => !nodes.has(c)));

  let current = typeof raw.current_node === 'string' && nodes.has(raw.current_node) ? raw.current_node : null;
  if (current === null) {
    const fallback = leaves[leaves.length - 1];
    if (fallback) {
      current = fallback.id;
      warnings.push({ kind: 'note', originalId, message: 'current_node missing; used the last leaf as the main branch' });
    }
  }
  const mainPath = current === null ? [] : pathTo(nodes, current);
  const mainSet = new Set(mainPath);

  const emitted = new Set<string>();
  const convert = (ids: string[], branch: string): Message[] => {
    const out: Message[] = [];
    for (const id of ids) {
      const msg = nodes.get(id)?.message;
      if (!msg) continue;
      const metadata = isObj(msg.metadata) ? msg.metadata : {};
      if (metadata.is_visually_hidden_from_conversation === true) continue;
      const author = isObj(msg.author) ? msg.author : {};
      const role = normaliseRole(author.role);
      if (role === null) {
        warnings.push({
          kind: 'skipped-item',
          originalId,
          message: `Skipped node ${id}: unknown role ${JSON.stringify(author.role ?? null)}`,
        });
        continue;
      }
      const text = messageText(msg.content);
      if (text.trim() === '') {
        const content = msg.content;
        if (isObj(content)) {
          const type = typeof content.content_type === 'string' ? content.content_type : 'unknown';
          if (!TEXT_TYPES.has(type) && !IGNORED_TYPES.has(type) && hasPayload(content)) {
            warnings.push({
              kind: 'skipped-item',
              originalId,
              message: `Skipped node ${id}: content type ${JSON.stringify(type)} is not supported yet`,
            });
          }
        }
        continue;
      }
      emitted.add(id);
      out.push({
        order: out.length,
        role,
        text,
        time: iso(msg.create_time),
        model: typeof metadata.model_slug === 'string' ? metadata.model_slug : null,
        branch,
        attachments: [],
      });
    }
    return out;
  };

  const messages = convert(mainPath, 'main');
  if (messages.length === 0) {
    warnings.push({ kind: 'skipped-conversation', originalId, message: 'Skipped: conversation has no messages' });
    return null;
  }

  // Each leaf off the main path adds the messages on its path that no earlier branch used.
  let altCount = 0;
  for (const leaf of leaves) {
    if (mainSet.has(leaf.id)) continue;
    const ids = pathTo(nodes, leaf.id).filter((id) => !mainSet.has(id) && !emitted.has(id));
    const alt = convert(ids, `alt-${altCount + 1}`);
    if (alt.length === 0) continue;
    altCount++;
    messages.push(...alt);
  }

  const pinned = hasPinFields ? raw.is_starred === true || Boolean(raw.pinned_time) : null;
  return {
    archiveId: archiveId('chatgpt', originalId, createdAt),
    source: 'chatgpt',
    originalId,
    title: typeof raw.title === 'string' && raw.title !== '' ? raw.title : 'Untitled conversation',
    createdAt,
    updatedAt: iso(raw.update_time) ?? createdAt,
    pinned,
    project: null,
    messages,
  };
}

export const chatgptReader: Reader = {
  service: 'chatgpt',

  detect(files: ExportFiles): boolean {
    const names = files.list();
    if (names.some((n) => SPLIT_FILE.test(n))) return true;
    if (!names.some((n) => BARE_FILE.test(n))) return false;
    if (names.some((n) => CLAUDE_COMPANION.test(n))) return false;
    return names.some((n) => COMPANION.test(n));
  },

  async read(files: ExportFiles): Promise<ReadResult> {
    const paths = files.list().filter((n) => CONVERSATION_FILE.test(n)).sort();
    if (paths.length === 0) throw new Error('No conversations.json found: not a ChatGPT export');

    const rawConversations: Json[] = [];
    for (const path of paths) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(await files.readText(path));
      } catch (e) {
        throw new Error(`Cannot parse ${path} as JSON: ${(e as Error).message}`);
      }
      if (!Array.isArray(parsed)) {
        throw new Error(`${path} is not a ChatGPT conversation list (expected a JSON array)`);
      }
      rawConversations.push(...parsed.filter(isObj));
    }
    if (rawConversations.length > 0 && !rawConversations.some((o) => 'mapping' in o)) {
      throw new Error('Conversation files do not look like a ChatGPT export (no "mapping" in any conversation)');
    }

    const hasPinFields = rawConversations.some(
      (c) => 'is_starred' in c || 'pinned_time' in c,
    );
    const warnings: ReadWarning[] = [];
    const conversations: Conversation[] = [];
    const byId = new Map<string, Conversation>();
    const profile = new Map<string, ProfileItem>();
    for (const raw of rawConversations) {
      for (const item of customInstructions(raw)) profile.set(item.text, item);
      let c: Conversation | null;
      try {
        c = convertConversation(raw, warnings, hasPinFields);
      } catch (e) {
        const id = raw.id ?? raw.conversation_id;
        warnings.push({
          kind: 'skipped-conversation',
          originalId: typeof id === 'string' ? id : null,
          message: `Skipped: unexpected error converting conversation: ${(e as Error).message}`,
        });
        continue;
      }
      if (!c) continue;
      const prev = byId.get(c.originalId);
      if (prev) {
        const keepNew = c.updatedAt > prev.updatedAt;
        warnings.push({
          kind: 'note',
          originalId: c.originalId,
          message: `Duplicate conversation id across files; kept the copy with the later update_time`,
        });
        if (!keepNew) continue;
      }
      byId.set(c.originalId, c);
    }
    conversations.push(...byId.values());
    conversations.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return { conversations, profile: [...profile.values()], warnings };
  },
};

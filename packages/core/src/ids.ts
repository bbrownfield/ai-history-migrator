import { createHash } from 'node:crypto';
import type { Conversation, ServiceId } from './types.js';

const PREFIXES: Record<ServiceId, string> = {
  chatgpt: 'CGPT',
  claude: 'CLDE',
  gemini: 'GEMI',
};

/** 32 characters with no 0/O/1/I, so codes are easy to read aloud and retype. */
const CHECK_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const sha256 = (s: string): Buffer => createHash('sha256').update(s, 'utf8').digest();

/**
 * `<PREFIX>-<YYYY>-<MMDD>-<hex>`; the date is the creation date in UTC and the hex is the
 * first `hexChars` (default 6) of sha256(service:originalId). The archive store asks for a
 * longer suffix only when the short one is already taken by another conversation.
 */
export function archiveId(service: ServiceId, originalId: string, createdAt: string, hexChars = 6): string {
  const d = new Date(createdAt);
  if (Number.isNaN(d.getTime())) throw new Error(`Invalid createdAt: ${createdAt}`);
  const iso = d.toISOString(); // always UTC
  const yyyy = iso.slice(0, 4);
  const mmdd = iso.slice(5, 7) + iso.slice(8, 10);
  const hex = sha256(`${service}:${originalId}`).toString('hex').slice(0, hexChars);
  return `${PREFIXES[service]}-${yyyy}-${mmdd}-${hex}`;
}

/** sha256 hex over title and each message's role, text and branch. Timestamps are excluded. */
export function contentHash(c: Conversation): string {
  const payload = JSON.stringify([c.title, c.messages.map((m) => [m.role, m.text, m.branch])]);
  return sha256(payload).toString('hex');
}

/** `MIG-` plus 6 characters from an unambiguous alphabet, deterministic per seed. */
export function makeCheckCode(seed: string): string {
  const bytes = sha256(seed);
  let out = '';
  for (let i = 0; i < 6; i++) out += CHECK_ALPHABET[bytes[i]! % 32];
  return `MIG-${out}`;
}

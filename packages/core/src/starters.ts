import { oneLine } from './text.js';
import type { Conversation, ServiceId } from './types.js';

export const SERVICE_NAMES: Record<ServiceId, string> = {
  chatgpt: 'ChatGPT',
  claude: 'Claude',
  gemini: 'Gemini',
};

const day = (iso: string): string => new Date(iso).toISOString().slice(0, 10);

/**
 * Plain-Markdown message the user pastes into a new chat on the destination AI and pins.
 * Written to the AI in the second person; the first reply must be the check code.
 */
export function buildStarter(c: Conversation, summary: string, checkCode: string): string {
  return [
    `This chat continues a conversation I had in ${SERVICE_NAMES[c.source]}. I moved my history here, and this is the pinned thread for that conversation.`,
    '',
    `Original title: ${oneLine(c.title)}`,
    `Archive ID: ${c.archiveId}`,
    `Originally created: ${day(c.createdAt)}`,
    `Last updated: ${day(c.updatedAt)}`,
    '',
    'Summary of the conversation so far:',
    '',
    summary,
    '',
    `When you need more detail than the summary gives, look up the full conversation by its archive ID (${c.archiveId}) in the migration archive I uploaded.`,
    '',
    `Before anything else, reply with exactly ${checkCode} and nothing else. After that, wait for my next message.`,
    '',
  ].join('\n');
}

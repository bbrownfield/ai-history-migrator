import { oneLine } from '../text.js';
import type { Attachment, Conversation, Message } from '../types.js';

const capitalise = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

const pinnedLabel = (pinned: boolean | null): string =>
  pinned === null ? 'unknown' : pinned ? 'yes' : 'no';

const attachmentLine = (a: Attachment): string => `[attachment: ${a.fileName}]`;

function renderMessage(m: Message, headingLevel: string): string {
  const heading = `${headingLevel} ${capitalise(m.role)}${m.time === null ? '' : ` · ${m.time}`}`;
  const parts = [heading, '', m.text];
  for (const a of m.attachments) parts.push('', attachmentLine(a));
  return parts.join('\n');
}

/** Numeric where the branch is `alt-N`, so alt-2 sorts before alt-10. */
const branchKey = (branch: string): number => {
  const n = Number(/^alt-(\d+)$/.exec(branch)?.[1]);
  return Number.isNaN(n) ? Number.MAX_SAFE_INTEGER : n;
};

/**
 * Renders a conversation as Markdown. Message text is inserted as-is (no
 * escaping) so content survives byte for byte; only trailing newlines at the
 * very end of the file are normalised to one, and the title line has its
 * whitespace collapsed (the archive keeps the exact title).
 */
export function renderConversation(c: Conversation): string {
  const byOrder = [...c.messages].sort((a, b) => a.order - b.order);
  const main = byOrder.filter((m) => m.branch === 'main');
  const alts = byOrder.filter((m) => m.branch !== 'main');

  const header = [
    `# ${oneLine(c.title)}`,
    '',
    `Archive ID: ${c.archiveId}`,
    `Source: ${c.source}`,
    `Created: ${c.createdAt}`,
    `Updated: ${c.updatedAt}`,
    `Pinned: ${pinnedLabel(c.pinned)}`,
  ];
  if (c.project !== null) header.push(`Project: ${c.project}`);

  const blocks: string[] = [header.join('\n')];
  for (const m of main) blocks.push(renderMessage(m, '##'));

  if (alts.length > 0) {
    blocks.push('## Alternate branches');
    const names = [...new Set(alts.map((m) => m.branch))].sort(
      (a, b) => branchKey(a) - branchKey(b) || (a < b ? -1 : a > b ? 1 : 0),
    );
    for (const name of names) {
      blocks.push(`### ${name}`);
      for (const m of alts.filter((x) => x.branch === name)) blocks.push(renderMessage(m, '####'));
    }
  }

  return blocks.join('\n\n').replace(/\n+$/, '') + '\n';
}

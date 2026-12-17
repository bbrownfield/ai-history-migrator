import { SERVICE_NAMES } from '../starters.js';
import type { ServiceId } from '../types.js';
import type { PackageManifest } from './writePackage.js';

export type VerifyKind = 'auto' | 'code' | 'manual';

export interface ChecklistStep {
  id: string;
  text: string;
  verify: VerifyKind;
  expectedCode?: string;
  archiveId?: string;
}

const CREATE_SPACE: Record<ServiceId, string> = {
  claude: 'In Claude, create a new Project to hold your migrated history.',
  chatgpt: 'In ChatGPT, create a new Project to hold your migrated history.',
  gemini:
    'In Gemini, create a new Gem (or a NotebookLM notebook) to hold your migrated history.',
};

const UPLOAD_TARGET: Record<ServiceId, string> = {
  claude: "the Project's knowledge",
  chatgpt: "the Project's files",
  gemini: "the Gem's (or notebook's) knowledge",
};

const MEMORY: Record<ServiceId, string> = {
  claude:
    'Open https://claude.ai/import-memory and paste the contents of memory.txt there.',
  chatgpt: "Paste the contents of memory.txt into ChatGPT's custom instructions.",
  gemini: "Paste the contents of memory.txt into the Gem's instructions.",
};

export const NOTHING_TO_MIGRATE = 'Nothing to migrate from the selected sources.';

/** Steps for the destination; the memory step appears only when memory.txt was written. */
export function checklistFor(dest: ServiceId, m: PackageManifest, hasMemory = false): ChecklistStep[] {
  const memory: ChecklistStep[] = hasMemory
    ? [{ id: 'import-memory', text: MEMORY[dest], verify: 'manual' }]
    : [];
  if (m.files.length === 0) {
    return memory.length > 0
      ? memory
      : [{ id: 'nothing-to-migrate', text: NOTHING_TO_MIGRATE, verify: 'manual' }];
  }
  const n = m.files.length;
  const steps: ChecklistStep[] = [
    { id: 'create-space', text: CREATE_SPACE[dest], verify: 'manual' },
    {
      id: 'upload-files',
      text: `Upload the ${n} file${n === 1 ? '' : 's'} in the upload folder (${m.files[0]}${n > 1 ? ` to ${m.files[n - 1]}` : ''}) to ${UPLOAD_TARGET[dest]}.`,
      verify: 'manual',
    },
    ...memory,
    {
      id: 'check-archive',
      text: `Ask the ${dest === 'gemini' ? 'Gem' : 'Project'} in ${SERVICE_NAMES[dest]}: "What's my migration check code?" Enter the code it gives you.`,
      verify: 'code',
      expectedCode: m.masterCheckCode,
    },
  ];
  for (const s of m.starters) {
    steps.push({
      id: `starter-${s.archiveId}`,
      text: `Start a new chat in ${SERVICE_NAMES[dest]} and paste the starter for ${s.archiveId} from pinned-starters.md. Enter the code the AI replies with.`,
      verify: 'code',
      expectedCode: s.checkCode,
      archiveId: s.archiveId,
    });
  }
  for (const s of m.starters) {
    steps.push({
      id: `pin-${s.archiveId}`,
      text: `Pin the chat you started for ${s.archiveId}.`,
      verify: 'manual',
      archiveId: s.archiveId,
    });
  }
  return steps;
}

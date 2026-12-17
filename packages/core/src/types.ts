export type ServiceId = 'chatgpt' | 'claude' | 'gemini';
export type Role = 'user' | 'assistant' | 'system' | 'tool';

export interface Attachment {
  fileName: string;
  mimeType: string | null;
  archivePath: string | null;
}

export interface Message {
  order: number;
  role: Role;
  text: string;
  /** ISO 8601 UTC */
  time: string | null;
  model: string | null;
  /** 'main' or 'alt-N' */
  branch: string;
  attachments: Attachment[];
}

export interface Conversation {
  archiveId: string;
  source: ServiceId;
  originalId: string;
  title: string;
  /** ISO 8601 UTC */
  createdAt: string;
  /** ISO 8601 UTC */
  updatedAt: string;
  /** null = the export does not record pins */
  pinned: boolean | null;
  project: string | null;
  messages: Message[];
}

export interface ConversationSummary {
  archiveId: string;
  source: ServiceId;
  title: string;
  createdAt: string;
  updatedAt: string;
  pinned: boolean | null;
  charCount: number;
  messageCount: number;
}

export interface ProfileItem {
  source: ServiceId;
  kind: 'memory' | 'custom_instructions';
  text: string;
}

export interface ReadWarning {
  originalId: string | null;
  message: string;
}

export interface ReadResult {
  conversations: Conversation[];
  profile: ProfileItem[];
  warnings: ReadWarning[];
}

export interface ExportFiles {
  root: string;
  list(): string[];
  readText(path: string): Promise<string>;
  /** Release file handles. readText after close rejects. */
  close(): Promise<void>;
}

export interface Reader {
  service: ServiceId;
  detect(files: ExportFiles): boolean;
  read(files: ExportFiles): Promise<ReadResult>;
}

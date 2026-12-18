export interface OAuthToken {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number; // unix ms
}

export interface CloudFile {
  remotePath: string;
  size: number;
  modifiedAt: string; // ISO string
}

export interface SyncResult {
  uploaded: number;
  skipped: number;
  errors: string[];
}

export class TokenExpiredError extends Error {
  constructor() {
    super('OAuth token expired');
    this.name = 'TokenExpiredError';
  }
}

export interface CloudDrive {
  provider: 'google' | 'onedrive' | 'dropbox';
  connect(token: OAuthToken): void;
  refreshToken(): Promise<OAuthToken>;
  listFiles(folder: string): Promise<CloudFile[]>;
  uploadFile(localPath: string, remotePath: string): Promise<void>;
  getAccountName(): Promise<string>;
  getQuota(): Promise<{ used: number; total: number }>;
}

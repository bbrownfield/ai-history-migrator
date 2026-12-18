import { readFileSync } from 'fs';
import { Dropbox } from 'dropbox';
import type { CloudDrive, CloudFile, OAuthToken } from './types.js';
import { TokenExpiredError } from './types.js';

export class DropboxDrive implements CloudDrive {
  readonly provider = 'dropbox' as const;

  private token: OAuthToken | null = null;
  private dbx: Dropbox | null = null;

  connect(token: OAuthToken): void {
    this.token = token;
    this.dbx = new Dropbox({ accessToken: token.accessToken });
  }

  async refreshToken(): Promise<OAuthToken> {
    const appKey = process.env['DROPBOX_APP_KEY'] ?? '';
    const appSecret = process.env['DROPBOX_APP_SECRET'] ?? '';
    const refreshToken = this.token?.refreshToken ?? '';

    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    });

    const credentials = Buffer.from(`${appKey}:${appSecret}`).toString('base64');

    const response = await fetch('https://api.dropbox.com/oauth2/token', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${credentials}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
    });

    if (!response.ok) {
      throw new TokenExpiredError();
    }

    const data = await response.json() as {
      access_token: string;
      expires_in?: number;
      error?: string;
    };

    if (data.error) {
      throw new TokenExpiredError();
    }

    const newToken: OAuthToken = {
      accessToken: data.access_token,
      refreshToken: this.token?.refreshToken,
      expiresAt: Date.now() + (data.expires_in ?? 14400) * 1000,
    };

    this.token = newToken;
    this.dbx = new Dropbox({ accessToken: newToken.accessToken });
    return newToken;
  }

  async listFiles(folder: string): Promise<CloudFile[]> {
    if (!this.dbx) throw new Error('Not connected');

    const response = await this.dbx.filesListFolder({
      path: `/ai-history-migrator`,
    });

    const entries = response.result.entries ?? [];
    return entries
      .filter((entry) => entry['.tag'] === 'file')
      .map((entry) => {
        const file = entry as {
          '.tag': 'file';
          path_lower?: string;
          size: number;
          server_modified: string;
        };
        return {
          remotePath: file.path_lower ?? '',
          size: file.size ?? 0,
          modifiedAt: file.server_modified ?? new Date(0).toISOString(),
        };
      });
  }

  async uploadFile(localPath: string, remotePath: string): Promise<void> {
    if (!this.dbx) throw new Error('Not connected');

    const contents = readFileSync(localPath);

    await this.dbx.filesUpload({
      path: `/ai-history-migrator/${remotePath}`,
      contents,
      mode: { '.tag': 'overwrite' },
    });
  }

  async getAccountName(): Promise<string> {
    if (!this.dbx) throw new Error('Not connected');
    const response = await this.dbx.usersGetCurrentAccount();
    return response.result.name?.display_name ?? '';
  }

  async getQuota(): Promise<{ used: number; total: number }> {
    if (!this.dbx) throw new Error('Not connected');
    const response = await this.dbx.usersGetSpaceUsage();
    const usage = response.result;
    const allocation = usage.allocation as { allocated?: number };
    return {
      used: usage.used ?? 0,
      total: allocation?.allocated ?? 0,
    };
  }
}

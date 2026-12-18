import { readFileSync } from 'fs';
import { Client } from '@microsoft/microsoft-graph-client';
import { ConfidentialClientApplication } from '@azure/msal-node';
import type { CloudDrive, CloudFile, OAuthToken } from './types.js';
import { TokenExpiredError } from './types.js';

const FOUR_MB = 4 * 1024 * 1024;

export class OneDrive implements CloudDrive {
  readonly provider = 'onedrive' as const;

  private token: OAuthToken | null = null;
  private client: Client | null = null;

  connect(token: OAuthToken): void {
    this.token = token;
    this.client = Client.initWithMiddleware({
      authProvider: {
        getAccessToken: async () => {
          if (!this.token) throw new Error('No token stored');
          return this.token.accessToken;
        },
      },
    });
  }

  async refreshToken(): Promise<OAuthToken> {
    const clientId = process.env['ONEDRIVE_CLIENT_ID'] ?? '';
    const clientSecret = process.env['ONEDRIVE_CLIENT_SECRET'] ?? '';
    const refreshToken = this.token?.refreshToken ?? '';

    const app = new ConfidentialClientApplication({
      auth: {
        clientId,
        clientSecret,
        authority: 'https://login.microsoftonline.com/common',
      },
    });

    try {
      const result = await app.acquireTokenByRefreshToken({
        refreshToken,
        scopes: ['Files.ReadWrite.AppFolder', 'offline_access'],
      });

      if (!result) throw new Error('No token result returned');

      const newToken: OAuthToken = {
        accessToken: result.accessToken,
        refreshToken: this.token?.refreshToken,
        expiresAt: result.expiresOn ? result.expiresOn.getTime() : Date.now() + 3600_000,
      };
      this.token = newToken;
      this.client = Client.initWithMiddleware({
        authProvider: {
          getAccessToken: async () => newToken.accessToken,
        },
      });
      return newToken;
    } catch (err: unknown) {
      throw new TokenExpiredError();
    }
  }

  async listFiles(folder: string): Promise<CloudFile[]> {
    if (!this.client) throw new Error('Not connected');

    const response = await this.client
      .api(`/me/drive/special/approot:/${folder}:/children`)
      .get() as { value: Array<{ name: string; size: number; lastModifiedDateTime: string; file?: object }> };

    const items = response.value ?? [];
    return items
      .filter((item) => item.file !== undefined)
      .map((item) => ({
        remotePath: item.name,
        size: item.size ?? 0,
        modifiedAt: item.lastModifiedDateTime ?? new Date(0).toISOString(),
      }));
  }

  async uploadFile(localPath: string, remotePath: string): Promise<void> {
    if (!this.client) throw new Error('Not connected');

    const buffer = readFileSync(localPath);

    if (buffer.length > FOUR_MB) {
      // Use upload session for large files
      const uploadSession = await this.client
        .api(`/me/drive/special/approot:/${remotePath}:/createUploadSession`)
        .post({
          item: {
            '@microsoft.graph.conflictBehavior': 'replace',
          },
        }) as { uploadUrl: string };

      const uploadUrl = uploadSession.uploadUrl;
      const chunkSize = FOUR_MB;
      let offset = 0;

      while (offset < buffer.length) {
        const end = Math.min(offset + chunkSize, buffer.length);
        const chunk = buffer.subarray(offset, end);

        await fetch(uploadUrl, {
          method: 'PUT',
          headers: {
            'Content-Length': String(chunk.length),
            'Content-Range': `bytes ${offset}-${end - 1}/${buffer.length}`,
            'Content-Type': 'application/octet-stream',
          },
          body: chunk,
        });

        offset = end;
      }
    } else {
      await this.client
        .api(`/me/drive/special/approot:/${remotePath}:/content`)
        .put(buffer);
    }
  }

  async getAccountName(): Promise<string> {
    if (!this.client) throw new Error('Not connected');
    const me = await this.client.api('/me').get() as { displayName: string };
    return me.displayName ?? '';
  }

  async getQuota(): Promise<{ used: number; total: number }> {
    if (!this.client) throw new Error('Not connected');
    const drive = await this.client.api('/me/drive').get() as {
      quota: { used: number; total: number };
    };
    return {
      used: drive.quota?.used ?? 0,
      total: drive.quota?.total ?? 0,
    };
  }
}

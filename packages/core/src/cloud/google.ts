import { google } from 'googleapis';
import { createReadStream, statSync } from 'fs';
import type { CloudDrive, CloudFile, OAuthToken } from './types.js';
import { TokenExpiredError } from './types.js';

const FIVE_MB = 5 * 1024 * 1024;

export class GoogleDrive implements CloudDrive {
  readonly provider = 'google' as const;

  private oauth2Client = new google.auth.OAuth2(
    process.env['GOOGLE_CLIENT_ID'],
    process.env['GOOGLE_CLIENT_SECRET'],
  );

  private token: OAuthToken | null = null;

  connect(token: OAuthToken): void {
    this.token = token;
    this.oauth2Client.setCredentials({
      access_token: token.accessToken,
      refresh_token: token.refreshToken,
      expiry_date: token.expiresAt,
    });
  }

  async refreshToken(): Promise<OAuthToken> {
    try {
      const { credentials } = await this.oauth2Client.refreshAccessToken();
      const newToken: OAuthToken = {
        accessToken: credentials.access_token ?? '',
        refreshToken: credentials.refresh_token ?? this.token?.refreshToken,
        expiresAt: credentials.expiry_date ?? Date.now() + 3600 * 1000,
      };
      this.token = newToken;
      this.oauth2Client.setCredentials({
        access_token: newToken.accessToken,
        refresh_token: newToken.refreshToken,
        expiry_date: newToken.expiresAt,
      });
      return newToken;
    } catch (err: unknown) {
      const code = (err as { code?: number; status?: number }).code ??
        (err as { code?: number; status?: number }).status;
      if (code === 401) throw new TokenExpiredError();
      throw err;
    }
  }

  async listFiles(folder: string): Promise<CloudFile[]> {
    const drive = google.drive({ version: 'v3', auth: this.oauth2Client });

    // Find folder ID
    const folderRes = await drive.files.list({
      q: `name='${folder}' and mimeType='application/vnd.google-apps.folder' and trashed=false`,
      fields: 'files(id)',
      spaces: 'drive',
    });

    const folderId = folderRes.data.files?.[0]?.id;
    if (!folderId) return [];

    // List files inside the folder
    const filesRes = await drive.files.list({
      q: `'${folderId}' in parents and trashed=false`,
      fields: 'files(name,size,modifiedTime)',
      spaces: 'drive',
    });

    const files = filesRes.data.files ?? [];
    return files.map((f) => ({
      remotePath: f.name ?? '',
      size: parseInt(f.size ?? '0', 10),
      modifiedAt: f.modifiedTime ?? new Date(0).toISOString(),
    }));
  }

  async uploadFile(localPath: string, remotePath: string): Promise<void> {
    const drive = google.drive({ version: 'v3', auth: this.oauth2Client });
    const fileName = remotePath;
    const fileSize = statSync(localPath).size;

    // Check if file already exists
    const existing = await drive.files.list({
      q: `name='${fileName}' and trashed=false`,
      fields: 'files(id)',
      spaces: 'drive',
    });

    const existingId = existing.data.files?.[0]?.id;
    const media = {
      body: createReadStream(localPath),
    };

    if (existingId) {
      // Update existing file
      if (fileSize > FIVE_MB) {
        await drive.files.update({
          fileId: existingId,
          media,
          uploadType: 'resumable',
        });
      } else {
        await drive.files.update({
          fileId: existingId,
          media,
        });
      }
    } else {
      // Create new file
      const requestBody = { name: fileName };
      if (fileSize > FIVE_MB) {
        await drive.files.create({
          requestBody,
          media,
          uploadType: 'resumable',
        });
      } else {
        await drive.files.create({
          requestBody,
          media,
        });
      }
    }
  }

  async getAccountName(): Promise<string> {
    const oauth2 = google.oauth2({ version: 'v2', auth: this.oauth2Client });
    const { data } = await oauth2.userinfo.get();
    return data.email ?? '';
  }

  async getQuota(): Promise<{ used: number; total: number }> {
    const drive = google.drive({ version: 'v3', auth: this.oauth2Client });
    const { data } = await drive.about.get({ fields: 'storageQuota' });
    const quota = data.storageQuota;
    return {
      used: parseInt(quota?.usage ?? '0', 10),
      total: parseInt(quota?.limit ?? '0', 10),
    };
  }
}


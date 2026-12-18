import * as http from 'http';
import { shell } from 'electron';
import type { OAuthToken } from '@ai-history-migrator/core';

const TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes

export async function startOAuthFlow(authUrl: string, port: number): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    let resolved = false;

    const server = http.createServer((req, res) => {
      if (!req.url) return;
      const url = new URL(req.url, `http://localhost:${port}`);
      if (url.pathname !== '/callback') return;

      const code = url.searchParams.get('code');
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end('<html><body><p>Authentication complete. You can close this tab.</p></body></html>');

      if (!resolved && code) {
        resolved = true;
        server.close();
        resolve(code);
      }
    });

    server.listen(port, '127.0.0.1', () => {
      shell.openExternal(authUrl).catch((err) => {
        if (!resolved) {
          resolved = true;
          server.close();
          reject(err);
        }
      });
    });

    const timer = setTimeout(() => {
      if (!resolved) {
        resolved = true;
        server.close();
        reject(new Error('OAuth timeout'));
      }
    }, TIMEOUT_MS);

    // Prevent timer from keeping process alive
    if (timer.unref) timer.unref();
  });
}

export async function exchangeGoogleCode(code: string, redirectUri: string): Promise<OAuthToken> {
  const params = new URLSearchParams({
    code,
    client_id: process.env['GOOGLE_CLIENT_ID'] ?? '',
    client_secret: process.env['GOOGLE_CLIENT_SECRET'] ?? '',
    redirect_uri: redirectUri,
    grant_type: 'authorization_code',
  });

  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Token exchange failed: ${response.status} ${text}`);
  }

  const data = (await response.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in?: number;
  };

  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
  };
}

export async function exchangeOneDriveCode(code: string, redirectUri: string): Promise<OAuthToken> {
  const params = new URLSearchParams({
    code,
    client_id: process.env['ONEDRIVE_CLIENT_ID'] ?? '',
    client_secret: process.env['ONEDRIVE_CLIENT_SECRET'] ?? '',
    redirect_uri: redirectUri,
    grant_type: 'authorization_code',
    scope: 'Files.ReadWrite.AppFolder offline_access',
  });

  const response = await fetch('https://login.microsoftonline.com/common/oauth2/v2.0/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`OneDrive token exchange failed: ${response.status} ${text}`);
  }

  const data = (await response.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in?: number;
  };

  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
  };
}

export async function exchangeDropboxCode(code: string, redirectUri: string): Promise<OAuthToken> {
  const params = new URLSearchParams({
    code,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code',
  });

  const appKey = process.env['DROPBOX_APP_KEY'] ?? '';
  const appSecret = process.env['DROPBOX_APP_SECRET'] ?? '';
  const credentials = Buffer.from(`${appKey}:${appSecret}`).toString('base64');

  const response = await fetch('https://api.dropbox.com/oauth2/token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: `Basic ${credentials}`,
    },
    body: params.toString(),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Dropbox token exchange failed: ${response.status} ${text}`);
  }

  const data = (await response.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in?: number;
  };

  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() + (data.expires_in ?? 14400) * 1000,
  };
}

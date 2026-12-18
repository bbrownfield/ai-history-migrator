import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GoogleDrive } from '../src/cloud/google.js';
import { TokenExpiredError } from '../src/cloud/types.js';

// Mock googleapis
vi.mock('googleapis', () => {
  const mockDriveFilesList = vi.fn();
  const mockDriveFilesCreate = vi.fn();
  const mockDriveFilesUpdate = vi.fn();
  const mockDriveAboutGet = vi.fn();
  const mockOauth2UserinfoGet = vi.fn();
  const mockRefreshAccessToken = vi.fn();
  const mockSetCredentials = vi.fn();
  const mockGenerateAuthUrl = vi.fn();

  const OAuth2 = vi.fn().mockImplementation(() => ({
    setCredentials: mockSetCredentials,
    refreshAccessToken: mockRefreshAccessToken,
    generateAuthUrl: mockGenerateAuthUrl,
  }));

  const google = {
    auth: { OAuth2 },
    drive: vi.fn().mockReturnValue({
      files: {
        list: mockDriveFilesList,
        create: mockDriveFilesCreate,
        update: mockDriveFilesUpdate,
      },
      about: { get: mockDriveAboutGet },
    }),
    oauth2: vi.fn().mockReturnValue({
      userinfo: { get: mockOauth2UserinfoGet },
    }),
  };

  return {
    google,
    __mocks: {
      mockDriveFilesList,
      mockDriveFilesCreate,
      mockDriveFilesUpdate,
      mockDriveAboutGet,
      mockOauth2UserinfoGet,
      mockRefreshAccessToken,
      mockSetCredentials,
      mockGenerateAuthUrl,
      OAuth2,
    },
  };
});

// Mock fs
vi.mock('fs', () => ({
  createReadStream: vi.fn().mockReturnValue({ pipe: vi.fn() }),
  statSync: vi.fn().mockReturnValue({ size: 100 }),
}));

async function getGoogleapisMocks() {
  const mod = await import('googleapis');
  return (mod as unknown as { __mocks: Record<string, ReturnType<typeof vi.fn>> }).__mocks;
}

describe('GoogleDrive', () => {
  const token = {
    accessToken: 'access-token',
    refreshToken: 'refresh-token',
    expiresAt: Date.now() + 3600_000,
  };

  let drive: GoogleDrive;

  beforeEach(async () => {
    vi.clearAllMocks();
    drive = new GoogleDrive();
    drive.connect(token);
  });

  describe('listFiles', () => {
    it('returns mapped CloudFile array', async () => {
      const mocks = await getGoogleapisMocks();
      mocks['mockDriveFilesList']
        .mockResolvedValueOnce({ data: { files: [{ id: 'folder-id-1' }] } })
        .mockResolvedValueOnce({
          data: {
            files: [
              { name: 'convo1.md', size: '1024', modifiedTime: '2024-01-01T00:00:00Z' },
              { name: 'archive.db', size: '4096', modifiedTime: '2024-01-02T00:00:00Z' },
            ],
          },
        });

      const files = await drive.listFiles('ai-history-migrator');

      expect(files).toHaveLength(2);
      expect(files[0]).toEqual({
        remotePath: 'convo1.md',
        size: 1024,
        modifiedAt: '2024-01-01T00:00:00Z',
      });
      expect(files[1]).toEqual({
        remotePath: 'archive.db',
        size: 4096,
        modifiedAt: '2024-01-02T00:00:00Z',
      });
    });

    it('returns empty array when folder does not exist', async () => {
      const mocks = await getGoogleapisMocks();
      mocks['mockDriveFilesList'].mockResolvedValueOnce({ data: { files: [] } });

      const files = await drive.listFiles('nonexistent-folder');
      expect(files).toEqual([]);
    });
  });

  describe('uploadFile', () => {
    it('calls drive.files.create when file does not exist', async () => {
      const mocks = await getGoogleapisMocks();
      mocks['mockDriveFilesList'].mockResolvedValueOnce({ data: { files: [] } });
      mocks['mockDriveFilesCreate'].mockResolvedValueOnce({ data: { id: 'new-file-id' } });

      await drive.uploadFile('/local/path/file.md', 'file.md');

      expect(mocks['mockDriveFilesCreate']).toHaveBeenCalledOnce();
      expect(mocks['mockDriveFilesUpdate']).not.toHaveBeenCalled();
    });

    it('calls drive.files.update (not create) when file already exists', async () => {
      const mocks = await getGoogleapisMocks();
      mocks['mockDriveFilesList'].mockResolvedValueOnce({
        data: { files: [{ id: 'existing-file-id' }] },
      });
      mocks['mockDriveFilesUpdate'].mockResolvedValueOnce({ data: {} });

      await drive.uploadFile('/local/path/file.md', 'file.md');

      expect(mocks['mockDriveFilesUpdate']).toHaveBeenCalledOnce();
      expect(mocks['mockDriveFilesCreate']).not.toHaveBeenCalled();
    });
  });

  describe('getAccountName', () => {
    it('returns email from userinfo', async () => {
      const mocks = await getGoogleapisMocks();
      mocks['mockOauth2UserinfoGet'].mockResolvedValueOnce({
        data: { email: 'user@example.com' },
      });

      const name = await drive.getAccountName();
      expect(name).toBe('user@example.com');
    });
  });

  describe('getQuota', () => {
    it('returns used and total from storageQuota', async () => {
      const mocks = await getGoogleapisMocks();
      mocks['mockDriveAboutGet'].mockResolvedValueOnce({
        data: { storageQuota: { usage: '1000000', limit: '16000000000' } },
      });

      const quota = await drive.getQuota();
      expect(quota).toEqual({ used: 1_000_000, total: 16_000_000_000 });
    });
  });

  describe('refreshToken', () => {
    it('returns new OAuthToken on success', async () => {
      const mocks = await getGoogleapisMocks();
      mocks['mockRefreshAccessToken'].mockResolvedValueOnce({
        credentials: {
          access_token: 'new-access-token',
          refresh_token: 'new-refresh-token',
          expiry_date: Date.now() + 7200_000,
        },
      });

      const newToken = await drive.refreshToken();
      expect(newToken.accessToken).toBe('new-access-token');
      expect(newToken.refreshToken).toBe('new-refresh-token');
    });

    it('throws TokenExpiredError on 401', async () => {
      const mocks = await getGoogleapisMocks();
      const err = Object.assign(new Error('Unauthorized'), { code: 401 });
      mocks['mockRefreshAccessToken'].mockRejectedValueOnce(err);

      await expect(drive.refreshToken()).rejects.toThrow(TokenExpiredError);
    });
  });
});

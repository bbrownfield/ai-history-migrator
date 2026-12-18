import { describe, it, expect, vi, beforeEach } from 'vitest';

// Use vi.hoisted so these vars are available when vi.mock factories are hoisted
const { mockFilesListFolder, mockFilesUpload, mockUsersGetCurrentAccount, mockUsersGetSpaceUsage, MockDropbox } = vi.hoisted(() => {
  const mockFilesListFolder = vi.fn();
  const mockFilesUpload = vi.fn();
  const mockUsersGetCurrentAccount = vi.fn();
  const mockUsersGetSpaceUsage = vi.fn();
  const MockDropbox = vi.fn().mockImplementation(() => ({
    filesListFolder: mockFilesListFolder,
    filesUpload: mockFilesUpload,
    usersGetCurrentAccount: mockUsersGetCurrentAccount,
    usersGetSpaceUsage: mockUsersGetSpaceUsage,
  }));
  return { mockFilesListFolder, mockFilesUpload, mockUsersGetCurrentAccount, mockUsersGetSpaceUsage, MockDropbox };
});

// Mock dropbox
vi.mock('dropbox', () => ({
  Dropbox: MockDropbox,
}));

// Mock fs
vi.mock('fs', () => ({
  readFileSync: vi.fn().mockReturnValue(Buffer.from('file-contents')),
}));

// Mock global fetch for refreshToken
const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

import { DropboxDrive } from '../src/cloud/dropbox.js';
import { TokenExpiredError } from '../src/cloud/types.js';

describe('DropboxDrive', () => {
  const token = {
    accessToken: 'access-token',
    refreshToken: 'refresh-token',
    expiresAt: Date.now() + 3600_000,
  };

  let drive: DropboxDrive;

  beforeEach(() => {
    vi.clearAllMocks();
    MockDropbox.mockImplementation(() => ({
      filesListFolder: mockFilesListFolder,
      filesUpload: mockFilesUpload,
      usersGetCurrentAccount: mockUsersGetCurrentAccount,
      usersGetSpaceUsage: mockUsersGetSpaceUsage,
    }));
    drive = new DropboxDrive();
    drive.connect(token);
  });

  describe('listFiles', () => {
    it('returns mapped CloudFile array from file entries', async () => {
      mockFilesListFolder.mockResolvedValueOnce({
        result: {
          entries: [
            {
              '.tag': 'file',
              name: 'convo1.md',
              path_lower: '/ai-history-migrator/convo1.md',
              size: 1024,
              server_modified: '2024-01-01T00:00:00Z',
            },
            {
              '.tag': 'file',
              name: 'archive.db',
              path_lower: '/ai-history-migrator/archive.db',
              size: 4096,
              server_modified: '2024-01-02T00:00:00Z',
            },
          ],
        },
      });

      const files = await drive.listFiles('ai-history-migrator');

      expect(files).toHaveLength(2);
      expect(files[0]).toEqual({
        remotePath: '/ai-history-migrator/convo1.md',
        size: 1024,
        modifiedAt: '2024-01-01T00:00:00Z',
      });
      expect(files[1]).toEqual({
        remotePath: '/ai-history-migrator/archive.db',
        size: 4096,
        modifiedAt: '2024-01-02T00:00:00Z',
      });
    });

    it('skips folder entries (.tag !== "file")', async () => {
      mockFilesListFolder.mockResolvedValueOnce({
        result: {
          entries: [
            {
              '.tag': 'folder',
              name: 'subfolder',
              path_lower: '/ai-history-migrator/subfolder',
            },
            {
              '.tag': 'file',
              name: 'file.md',
              path_lower: '/ai-history-migrator/file.md',
              size: 512,
              server_modified: '2024-01-01T00:00:00Z',
            },
          ],
        },
      });

      const files = await drive.listFiles('ai-history-migrator');
      expect(files).toHaveLength(1);
      expect(files[0]?.remotePath).toBe('/ai-history-migrator/file.md');
    });

    it('calls filesListFolder with the correct path', async () => {
      mockFilesListFolder.mockResolvedValueOnce({ result: { entries: [] } });

      await drive.listFiles('ai-history-migrator');

      expect(mockFilesListFolder).toHaveBeenCalledWith({ path: '/ai-history-migrator' });
    });
  });

  describe('uploadFile', () => {
    it('calls filesUpload with overwrite mode', async () => {
      mockFilesUpload.mockResolvedValueOnce({ result: {} });

      await drive.uploadFile('/local/path/file.md', 'file.md');

      expect(mockFilesUpload).toHaveBeenCalledWith(
        expect.objectContaining({
          path: '/ai-history-migrator/file.md',
          mode: { '.tag': 'overwrite' },
        }),
      );
    });

    it('passes file contents to filesUpload', async () => {
      mockFilesUpload.mockResolvedValueOnce({ result: {} });

      await drive.uploadFile('/local/path/file.md', 'file.md');

      const call = mockFilesUpload.mock.calls[0]?.[0];
      expect(call.contents).toBeDefined();
    });
  });

  describe('getAccountName', () => {
    it('returns name.display_name from usersGetCurrentAccount', async () => {
      mockUsersGetCurrentAccount.mockResolvedValueOnce({
        result: {
          name: { display_name: 'Bob Jones', given_name: 'Bob', surname: 'Jones' },
          email: 'bob@example.com',
          account_id: 'dbid:123',
        },
      });

      const name = await drive.getAccountName();

      expect(name).toBe('Bob Jones');
    });
  });

  describe('getQuota', () => {
    it('returns used and allocated from usersGetSpaceUsage', async () => {
      mockUsersGetSpaceUsage.mockResolvedValueOnce({
        result: {
          used: 500_000_000,
          allocation: {
            '.tag': 'individual',
            allocated: 2_000_000_000,
          },
        },
      });

      const quota = await drive.getQuota();

      expect(quota).toEqual({ used: 500_000_000, total: 2_000_000_000 });
    });
  });

  describe('refreshToken', () => {
    beforeEach(() => {
      process.env['DROPBOX_APP_KEY'] = 'test-app-key';
      process.env['DROPBOX_APP_SECRET'] = 'test-app-secret';
    });

    it('returns new OAuthToken on success', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          access_token: 'new-access-token',
          expires_in: 14400,
        }),
      });

      const newToken = await drive.refreshToken();

      expect(newToken.accessToken).toBe('new-access-token');
      expect(newToken.refreshToken).toBe('refresh-token');
      expect(newToken.expiresAt).toBeGreaterThan(Date.now());
    });

    it('POSTs to the Dropbox token endpoint', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          access_token: 'new-access-token',
          expires_in: 14400,
        }),
      });

      await drive.refreshToken();

      expect(mockFetch).toHaveBeenCalledWith(
        'https://api.dropbox.com/oauth2/token',
        expect.objectContaining({ method: 'POST' }),
      );
    });

    it('throws TokenExpiredError on HTTP failure', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 401,
        text: async () => 'invalid_grant',
      });

      await expect(drive.refreshToken()).rejects.toThrow(TokenExpiredError);
    });

    it('throws TokenExpiredError when response contains error field', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ error: 'invalid_grant', error_description: 'Token expired' }),
      });

      await expect(drive.refreshToken()).rejects.toThrow(TokenExpiredError);
    });
  });
});

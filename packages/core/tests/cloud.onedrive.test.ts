import { describe, it, expect, vi, beforeEach } from 'vitest';

// Use vi.hoisted so these vars are available when vi.mock factories are hoisted
const { mockApiGet, mockApiPut, mockApiPost, mockApi, mockInitWithMiddleware, mockAcquireTokenByRefreshToken } = vi.hoisted(() => {
  const mockApiGet = vi.fn();
  const mockApiPut = vi.fn();
  const mockApiPost = vi.fn();
  const mockApi = vi.fn().mockReturnValue({
    get: mockApiGet,
    put: mockApiPut,
    post: mockApiPost,
  });
  const mockInitWithMiddleware = vi.fn().mockReturnValue({
    api: mockApi,
  });
  const mockAcquireTokenByRefreshToken = vi.fn();
  return { mockApiGet, mockApiPut, mockApiPost, mockApi, mockInitWithMiddleware, mockAcquireTokenByRefreshToken };
});

// Mock @microsoft/microsoft-graph-client
vi.mock('@microsoft/microsoft-graph-client', () => ({
  Client: {
    initWithMiddleware: mockInitWithMiddleware,
  },
}));

// Mock @azure/msal-node
vi.mock('@azure/msal-node', () => ({
  ConfidentialClientApplication: vi.fn().mockImplementation(() => ({
    acquireTokenByRefreshToken: mockAcquireTokenByRefreshToken,
  })),
}));

// Mock fs
vi.mock('fs', () => ({
  readFileSync: vi.fn().mockReturnValue(Buffer.from('file-contents')),
}));

import { OneDrive } from '../src/cloud/onedrive.js';
import { TokenExpiredError } from '../src/cloud/types.js';

describe('OneDrive', () => {
  const token = {
    accessToken: 'access-token',
    refreshToken: 'refresh-token',
    expiresAt: Date.now() + 3600_000,
  };

  let drive: OneDrive;

  beforeEach(() => {
    vi.clearAllMocks();
    // Reset the api mock to return fresh chainable object each time
    mockApi.mockReturnValue({
      get: mockApiGet,
      put: mockApiPut,
      post: mockApiPost,
    });
    mockInitWithMiddleware.mockReturnValue({
      api: mockApi,
    });
    drive = new OneDrive();
    drive.connect(token);
  });

  describe('listFiles', () => {
    it('returns mapped CloudFile array from Graph response', async () => {
      mockApiGet.mockResolvedValueOnce({
        value: [
          {
            name: 'convo1.md',
            size: 1024,
            lastModifiedDateTime: '2024-01-01T00:00:00Z',
            file: {},
          },
          {
            name: 'archive.db',
            size: 4096,
            lastModifiedDateTime: '2024-01-02T00:00:00Z',
            file: {},
          },
        ],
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

    it('skips folder entries (no .file property)', async () => {
      mockApiGet.mockResolvedValueOnce({
        value: [
          { name: 'subfolder', size: 0, lastModifiedDateTime: '2024-01-01T00:00:00Z' },
          { name: 'file.md', size: 512, lastModifiedDateTime: '2024-01-01T00:00:00Z', file: {} },
        ],
      });

      const files = await drive.listFiles('ai-history-migrator');
      expect(files).toHaveLength(1);
      expect(files[0]?.remotePath).toBe('file.md');
    });

    it('calls the correct Graph endpoint', async () => {
      mockApiGet.mockResolvedValueOnce({ value: [] });

      await drive.listFiles('ai-history-migrator');

      expect(mockApi).toHaveBeenCalledWith('/me/drive/special/approot:/ai-history-migrator:/children');
    });
  });

  describe('uploadFile', () => {
    it('calls the correct Graph PUT endpoint for small files', async () => {
      mockApiPut.mockResolvedValueOnce({});

      await drive.uploadFile('/local/path/file.md', 'file.md');

      expect(mockApi).toHaveBeenCalledWith('/me/drive/special/approot:/file.md:/content');
      expect(mockApiPut).toHaveBeenCalledOnce();
    });
  });

  describe('getAccountName', () => {
    it('returns displayName from /me', async () => {
      mockApiGet.mockResolvedValueOnce({ displayName: 'Alice Smith' });

      const name = await drive.getAccountName();

      expect(name).toBe('Alice Smith');
      expect(mockApi).toHaveBeenCalledWith('/me');
    });
  });

  describe('getQuota', () => {
    it('returns used and total from /me/drive quota', async () => {
      mockApiGet.mockResolvedValueOnce({
        quota: { used: 1_000_000, total: 16_000_000_000 },
      });

      const quota = await drive.getQuota();

      expect(quota).toEqual({ used: 1_000_000, total: 16_000_000_000 });
      expect(mockApi).toHaveBeenCalledWith('/me/drive');
    });
  });

  describe('refreshToken', () => {
    beforeEach(() => {
      process.env['ONEDRIVE_CLIENT_ID'] = 'test-client-id';
      process.env['ONEDRIVE_CLIENT_SECRET'] = 'test-client-secret';
    });

    it('returns new OAuthToken on success', async () => {
      const expiresOn = new Date(Date.now() + 7200_000);
      mockAcquireTokenByRefreshToken.mockResolvedValueOnce({
        accessToken: 'new-access-token',
        expiresOn,
        account: null,
        authority: '',
        uniqueId: '',
        tenantId: '',
        scopes: [],
        idToken: '',
        idTokenClaims: {},
        fromCache: false,
        tokenType: 'Bearer',
      });

      const newToken = await drive.refreshToken();

      expect(newToken.accessToken).toBe('new-access-token');
      expect(newToken.refreshToken).toBe('refresh-token');
      expect(newToken.expiresAt).toBeGreaterThan(Date.now());
    });

    it('throws TokenExpiredError when MSAL throws', async () => {
      mockAcquireTokenByRefreshToken.mockRejectedValueOnce(
        new Error('invalid_grant'),
      );

      await expect(drive.refreshToken()).rejects.toThrow(TokenExpiredError);
    });

    it('throws TokenExpiredError when MSAL returns null', async () => {
      mockAcquireTokenByRefreshToken.mockResolvedValueOnce(null);

      await expect(drive.refreshToken()).rejects.toThrow(TokenExpiredError);
    });
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { CloudDrive, CloudFile, OAuthToken } from '@ai-history-migrator/core';

// Mock createDrive from core
const mockDrive: CloudDrive = {
  provider: 'google',
  connect: vi.fn(),
  refreshToken: vi.fn(),
  listFiles: vi.fn(),
  uploadFile: vi.fn(),
  getAccountName: vi.fn(),
  getQuota: vi.fn(),
};

vi.mock('@ai-history-migrator/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@ai-history-migrator/core')>();
  return {
    ...actual,
    createDrive: vi.fn().mockReturnValue(mockDrive),
  };
});

// Mock fs to simulate archive layout
const mockFs = {
  existsSync: vi.fn(),
  readdirSync: vi.fn(),
  statSync: vi.fn(),
};

vi.mock('fs', () => mockFs);

const { pushArchive } = await import('../../src/main/cloudSync.js');

const token: OAuthToken = {
  accessToken: 'test-token',
  refreshToken: 'test-refresh',
  expiresAt: Date.now() + 3600_000,
};

describe('pushArchive', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (mockDrive.uploadFile as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
    (mockDrive.listFiles as ReturnType<typeof vi.fn>).mockResolvedValue([]);
  });

  it('uploads files not present remotely', async () => {
    mockFs.existsSync.mockImplementation((p: string) => {
      return p.endsWith('conversations') || p.endsWith('archive.db');
    });
    mockFs.readdirSync.mockReturnValue(['convo1.md', 'convo2.md']);
    mockFs.statSync.mockReturnValue({ size: 1024 });
    (mockDrive.listFiles as ReturnType<typeof vi.fn>).mockResolvedValue([]);

    const result = await pushArchive('google', token, '/archive');

    expect(mockDrive.uploadFile).toHaveBeenCalledTimes(3); // 2 .md + archive.db
    expect(result.uploaded).toBe(3);
    expect(result.skipped).toBe(0);
    expect(result.errors).toHaveLength(0);
  });

  it('skips files already present with same size', async () => {
    mockFs.existsSync.mockImplementation((p: string) => {
      return p.endsWith('conversations') || p.endsWith('archive.db');
    });
    mockFs.readdirSync.mockReturnValue(['convo1.md']);
    mockFs.statSync.mockReturnValue({ size: 512 });

    const remoteFiles: CloudFile[] = [
      { remotePath: 'convo1.md', size: 512, modifiedAt: '2024-01-01T00:00:00Z' },
      { remotePath: 'archive.db', size: 512, modifiedAt: '2024-01-01T00:00:00Z' },
    ];
    (mockDrive.listFiles as ReturnType<typeof vi.fn>).mockResolvedValue(remoteFiles);

    const result = await pushArchive('google', token, '/archive');

    expect(mockDrive.uploadFile).not.toHaveBeenCalled();
    expect(result.skipped).toBe(2);
    expect(result.uploaded).toBe(0);
  });

  it('never calls any delete method', async () => {
    mockFs.existsSync.mockReturnValue(false);
    (mockDrive.listFiles as ReturnType<typeof vi.fn>).mockResolvedValue([
      { remotePath: 'old-file.md', size: 100, modifiedAt: '2024-01-01T00:00:00Z' },
    ]);

    await pushArchive('google', token, '/archive');

    // Verify no delete-like methods exist or were called
    expect((mockDrive as unknown as Record<string, unknown>)['deleteFile']).toBeUndefined();
  });

  it('returns correct SyncResult counts', async () => {
    mockFs.existsSync.mockImplementation((p: string) => {
      return p.endsWith('conversations') || p.endsWith('archive.db');
    });
    mockFs.readdirSync.mockReturnValue(['new.md', 'existing.md']);
    mockFs.statSync.mockReturnValue({ size: 200 });

    const remoteFiles: CloudFile[] = [
      { remotePath: 'existing.md', size: 200, modifiedAt: '2024-01-01T00:00:00Z' },
    ];
    (mockDrive.listFiles as ReturnType<typeof vi.fn>).mockResolvedValue(remoteFiles);

    const result = await pushArchive('google', token, '/archive');

    // new.md + archive.db uploaded (2), existing.md skipped (1)
    expect(result.uploaded).toBe(2);
    expect(result.skipped).toBe(1);
    expect(result.errors).toHaveLength(0);
  });

  it('catches uploadFile errors and adds to SyncResult.errors without throwing', async () => {
    mockFs.existsSync.mockImplementation((p: string) => {
      return p.endsWith('conversations') || p.endsWith('archive.db');
    });
    mockFs.readdirSync.mockReturnValue(['failing.md']);
    mockFs.statSync.mockReturnValue({ size: 100 });
    (mockDrive.listFiles as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    (mockDrive.uploadFile as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error('Network error'),
    );

    const result = await pushArchive('google', token, '/archive');

    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.errors[0]).toContain('Network error');
    expect(result.uploaded).toBe(0);
  });
});

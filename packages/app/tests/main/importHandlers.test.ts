import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { SyncResult } from '@ai-history-migrator/core';

// Use vi.hoisted so the mock variable is initialized before vi.mock is called
const { mockPushArchive, mockStopWatcher } = vi.hoisted(() => {
  return {
    mockPushArchive: vi.fn<[string, unknown, string], Promise<SyncResult>>(),
    mockStopWatcher: vi.fn(),
  };
});

// Mock cloudSync before importing the module under test
vi.mock('../../src/main/cloudSync.js', () => ({
  pushArchive: mockPushArchive,
}));

// Mock watcher: capture the callback passed to startDownloadsWatcher
let capturedWatchCallback: ((event: { service: string; filePath: string }) => Promise<void>) | null = null;

vi.mock('../../src/main/watcher.js', () => ({
  startDownloadsWatcher: vi.fn((cb: (event: { service: string; filePath: string }) => Promise<void>) => {
    capturedWatchCallback = cb;
    return mockStopWatcher;
  }),
  cloudSyncFolder: vi.fn(() => null),
}));

import { createImportHandlers } from '../../src/main/importHandlers.js';
import type { OAuthToken } from '@ai-history-migrator/core';

const googleToken: OAuthToken = {
  accessToken: 'test-access-token',
  refreshToken: 'test-refresh-token',
  expiresAt: Date.now() + 3_600_000,
};

function makeDeps(overrides: Partial<Parameters<typeof createImportHandlers>[0]> = {}) {
  const sentMessages: Array<{ channel: string; data: unknown }> = [];
  const mockWebContents = {
    send: vi.fn((channel: string, data: unknown) => {
      sentMessages.push({ channel, data });
    }),
  };

  const deps = {
    getWebContents: vi.fn(() => mockWebContents),
    importExport: vi.fn().mockResolvedValue({ added: 5, updated: 2, unchanged: 1, skipped: 0 }),
    getCloudToken: vi.fn(() => null),
    ...overrides,
  };

  return { deps, sentMessages, mockWebContents };
}

describe('createImportHandlers — cloud sync', () => {
  beforeEach(() => {
    capturedWatchCallback = null;
    vi.clearAllMocks();
  });

  it('does NOT call pushArchive when no cloud token is stored', async () => {
    const { deps } = makeDeps({ getCloudToken: vi.fn(() => null) });
    const handlers = createImportHandlers(deps);

    await handlers.handleStart('/archive', ['chatgpt']);

    // Simulate a matching watch event
    await capturedWatchCallback?.({ service: 'chatgpt', filePath: '/downloads/export.zip' });

    expect(mockPushArchive).not.toHaveBeenCalled();
  });

  it('calls pushArchive after successful import when a cloud token is stored', async () => {
    const syncResult: SyncResult = { uploaded: 10, skipped: 2, errors: [] };
    mockPushArchive.mockResolvedValueOnce(syncResult);

    const { deps } = makeDeps({
      getCloudToken: vi.fn(() => ({ provider: 'google' as const, token: googleToken })),
    });
    const handlers = createImportHandlers(deps);

    await handlers.handleStart('/archive', ['chatgpt']);
    await capturedWatchCallback?.({ service: 'chatgpt', filePath: '/downloads/export.zip' });

    expect(mockPushArchive).toHaveBeenCalledWith('google', googleToken, '/archive');
  });

  it('emits syncing progress event before push and synced event after success', async () => {
    const syncResult: SyncResult = { uploaded: 3, skipped: 1, errors: [] };
    mockPushArchive.mockResolvedValueOnce(syncResult);

    const { deps, sentMessages } = makeDeps({
      getCloudToken: vi.fn(() => ({ provider: 'google' as const, token: googleToken })),
    });
    const handlers = createImportHandlers(deps);

    await handlers.handleStart('/archive', ['chatgpt']);
    await capturedWatchCallback?.({ service: 'chatgpt', filePath: '/downloads/export.zip' });

    const statuses = sentMessages
      .filter((m) => m.channel === 'import:progress')
      .map((m) => (m.data as { status: string }).status);

    expect(statuses).toContain('syncing');
    expect(statuses).toContain('synced');

    // syncing must come before synced
    const syncingIdx = statuses.indexOf('syncing');
    const syncedIdx = statuses.indexOf('synced');
    expect(syncingIdx).toBeLessThan(syncedIdx);

    // synced event includes syncResult
    const syncedMsg = sentMessages
      .filter((m) => m.channel === 'import:progress')
      .find((m) => (m.data as { status: string }).status === 'synced');
    expect(syncedMsg?.data).toMatchObject({ service: 'chatgpt', status: 'synced', syncResult });
  });

  it('emits sync-error event when pushArchive throws', async () => {
    mockPushArchive.mockRejectedValueOnce(new Error('Network failure'));

    const { deps, sentMessages } = makeDeps({
      getCloudToken: vi.fn(() => ({ provider: 'google' as const, token: googleToken })),
    });
    const handlers = createImportHandlers(deps);

    await handlers.handleStart('/archive', ['chatgpt']);
    await capturedWatchCallback?.({ service: 'chatgpt', filePath: '/downloads/export.zip' });

    const statuses = sentMessages
      .filter((m) => m.channel === 'import:progress')
      .map((m) => (m.data as { status: string }).status);

    expect(statuses).toContain('sync-error');

    const syncErrorMsg = sentMessages
      .filter((m) => m.channel === 'import:progress')
      .find((m) => (m.data as { status: string }).status === 'sync-error');
    expect((syncErrorMsg?.data as { message?: string }).message).toContain('Network failure');
  });

  it('import still completes successfully even when sync throws', async () => {
    mockPushArchive.mockRejectedValueOnce(new Error('Sync boom'));

    const { deps, sentMessages } = makeDeps({
      getCloudToken: vi.fn(() => ({ provider: 'google' as const, token: googleToken })),
    });
    const handlers = createImportHandlers(deps);

    await handlers.handleStart('/archive', ['chatgpt']);
    // Should not throw
    await expect(
      capturedWatchCallback?.({ service: 'chatgpt', filePath: '/downloads/export.zip' })
    ).resolves.toBeUndefined();

    // done status was emitted before the sync error
    const statuses = sentMessages
      .filter((m) => m.channel === 'import:progress')
      .map((m) => (m.data as { status: string }).status);

    expect(statuses).toContain('done');
    expect(statuses).toContain('sync-error');
    // done before sync-error
    expect(statuses.indexOf('done')).toBeLessThan(statuses.indexOf('sync-error'));
  });

  it('does not call pushArchive when importExport throws', async () => {
    const { deps } = makeDeps({
      importExport: vi.fn().mockRejectedValue(new Error('Import failed')),
      getCloudToken: vi.fn(() => ({ provider: 'google' as const, token: googleToken })),
    });
    const handlers = createImportHandlers(deps);

    await handlers.handleStart('/archive', ['chatgpt']);
    await capturedWatchCallback?.({ service: 'chatgpt', filePath: '/downloads/export.zip' });

    expect(mockPushArchive).not.toHaveBeenCalled();
  });
});

describe('createImportHandlers — handleImportFile', () => {
  it('emits received, importing, done for a directly imported file', async () => {
    const { deps, sentMessages } = makeDeps();
    const handlers = createImportHandlers(deps);
    await handlers.handleImportFile('/path/to/file.zip', 'claude', '/archive');
    const statuses = sentMessages
      .filter(m => m.channel === 'import:progress')
      .map(m => (m.data as { status: string }).status);
    expect(statuses).toContain('received');
    expect(statuses).toContain('importing');
    expect(statuses).toContain('done');
  });

  it('emits downloading events when onDownloadProgress is called', async () => {
    const { deps, sentMessages } = makeDeps({
      importExport: vi.fn().mockImplementation(async (_fp, _ap, onProgress) => {
        onProgress?.({ filename: 'conversations-000.zip', index: 1, total: 5 });
        return { added: 3, updated: 0, unchanged: 0, skipped: 0 };
      }),
    });
    const handlers = createImportHandlers(deps);
    await handlers.handleImportFile('/manifest.json', 'claude', '/archive');
    const downloadingMsg = sentMessages
      .filter(m => m.channel === 'import:progress')
      .find(m => (m.data as { status: string }).status === 'downloading');
    expect(downloadingMsg?.data).toMatchObject({
      status: 'downloading',
      downloadProgress: { filename: 'conversations-000.zip', index: 1, total: 5 },
    });
  });
});

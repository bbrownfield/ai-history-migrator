import { describe, it, expect, afterEach, vi } from 'vitest';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { startDownloadsWatcher, cloudSyncFolder } from '../../src/main/watcher';
import type { WatchEvent } from '../../src/main/watcher';

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'watcher-test-'));
}

function writeFileAndWait(dir: string, filename: string, waitMs = 200): Promise<void> {
  return new Promise((resolve) => {
    fs.writeFileSync(path.join(dir, filename), 'test');
    setTimeout(resolve, waitMs);
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Pass a non-existent path as downloadsDir so tests are not affected by the
// real ~/Downloads folder (which may already contain matching export zips).
const FAKE_DOWNLOADS = path.join(os.tmpdir(), 'watcher-test-no-downloads-dir');

describe('startDownloadsWatcher', () => {
  const cleanupFns: Array<() => void> = [];
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const fn of cleanupFns) {
      try { fn(); } catch { /* ignore */ }
    }
    cleanupFns.length = 0;
    for (const dir of tempDirs) {
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
    }
    tempDirs.length = 0;
  });

  it('emits an event when a matching ChatGPT zip appears', async () => {
    const dir = makeTempDir();
    tempDirs.push(dir);
    const events: WatchEvent[] = [];

    const stop = startDownloadsWatcher((e) => events.push(e), [dir], FAKE_DOWNLOADS);
    cleanupFns.push(stop);

    await writeFileAndWait(dir, 'conversations.zip');

    expect(events).toHaveLength(1);
    expect(events[0].service).toBe('chatgpt');
    expect(events[0].filePath).toBe(path.join(dir, 'conversations.zip'));
  });

  it('emits an event for a ChatGPT export with chatgpt prefix', async () => {
    const dir = makeTempDir();
    tempDirs.push(dir);
    const events: WatchEvent[] = [];

    const stop = startDownloadsWatcher((e) => events.push(e), [dir], FAKE_DOWNLOADS);
    cleanupFns.push(stop);

    await writeFileAndWait(dir, 'chatgpt-export-2024.zip');

    expect(events).toHaveLength(1);
    expect(events[0].service).toBe('chatgpt');
  });

  it('emits an event for a Claude export matching conversations-NNN.zip', async () => {
    const dir = makeTempDir();
    tempDirs.push(dir);
    const events: WatchEvent[] = [];

    const stop = startDownloadsWatcher((e) => events.push(e), [dir], FAKE_DOWNLOADS);
    cleanupFns.push(stop);

    await writeFileAndWait(dir, 'conversations-20241201.zip');

    expect(events).toHaveLength(1);
    expect(events[0].service).toBe('claude');
  });

  it('emits an event for a Gemini takeout export', async () => {
    const dir = makeTempDir();
    tempDirs.push(dir);
    const events: WatchEvent[] = [];

    const stop = startDownloadsWatcher((e) => events.push(e), [dir], FAKE_DOWNLOADS);
    cleanupFns.push(stop);

    await writeFileAndWait(dir, 'takeout-20241201T123456Z-001.zip');

    expect(events).toHaveLength(1);
    expect(events[0].service).toBe('gemini');
  });

  it('does NOT re-emit for the same file path', async () => {
    const dir = makeTempDir();
    tempDirs.push(dir);
    const events: WatchEvent[] = [];

    const stop = startDownloadsWatcher((e) => events.push(e), [dir], FAKE_DOWNLOADS);
    cleanupFns.push(stop);

    // Write the file once
    fs.writeFileSync(path.join(dir, 'conversations.zip'), 'v1');
    await sleep(200);

    // Trigger another rename event by overwriting (simulates partial download rename)
    fs.writeFileSync(path.join(dir, 'conversations.zip'), 'v2');
    await sleep(200);

    // Should only fire once because path is deduplicated
    expect(events).toHaveLength(1);
  });

  it('does NOT emit for a file that does not match any pattern', async () => {
    const dir = makeTempDir();
    tempDirs.push(dir);
    const events: WatchEvent[] = [];

    const stop = startDownloadsWatcher((e) => events.push(e), [dir], FAKE_DOWNLOADS);
    cleanupFns.push(stop);

    await writeFileAndWait(dir, 'my-document.pdf');

    expect(events).toHaveLength(0);
  });

  it('does NOT emit for a random zip file', async () => {
    const dir = makeTempDir();
    tempDirs.push(dir);
    const events: WatchEvent[] = [];

    const stop = startDownloadsWatcher((e) => events.push(e), [dir], FAKE_DOWNLOADS);
    cleanupFns.push(stop);

    await writeFileAndWait(dir, 'archive.zip');

    expect(events).toHaveLength(0);
  });

  it('returns a stop function that prevents further events', async () => {
    const dir = makeTempDir();
    tempDirs.push(dir);
    const events: WatchEvent[] = [];

    const stop = startDownloadsWatcher((e) => events.push(e), [dir], FAKE_DOWNLOADS);

    // Stop immediately
    stop();

    // Write a file after stopping
    await writeFileAndWait(dir, 'conversations.zip');

    expect(events).toHaveLength(0);
  });

  it('correctly identifies chatgpt / claude / gemini patterns', () => {
    // Test pattern matching by writing each type to separate temp dirs
    const cases: Array<{ filename: string; expectedService: string }> = [
      { filename: 'conversations.zip', expectedService: 'chatgpt' },
      { filename: 'chatgpt-history.zip', expectedService: 'chatgpt' },
      { filename: 'ChatGPT-export.zip', expectedService: 'chatgpt' },
      { filename: 'conversations-123456.zip', expectedService: 'claude' },
      { filename: 'takeout-20240101T000000Z-001.zip', expectedService: 'gemini' },
      { filename: 'Takeout-2024.zip', expectedService: 'gemini' },
    ];

    // We test the pattern matching logic indirectly through the watcher
    // Each case creates a fresh temp dir and checks the service detected
    const promises = cases.map(async ({ filename, expectedService }) => {
      const dir = makeTempDir();
      tempDirs.push(dir);
      const events: WatchEvent[] = [];

      const stop = startDownloadsWatcher((e) => events.push(e), [dir], FAKE_DOWNLOADS);
      cleanupFns.push(stop);

      await writeFileAndWait(dir, filename);

      expect(events).toHaveLength(1);
      expect(events[0].service).toBe(expectedService);
    });

    return Promise.all(promises);
  });

  it('emits for a matching file written to extraDirs[0]', async () => {
    const mainDir = makeTempDir();
    const extraDir = makeTempDir();
    tempDirs.push(mainDir, extraDir);
    const events: WatchEvent[] = [];

    const stop = startDownloadsWatcher((e) => events.push(e), [mainDir, extraDir], FAKE_DOWNLOADS);
    cleanupFns.push(stop);

    await writeFileAndWait(extraDir, 'conversations.zip');

    expect(events).toHaveLength(1);
    expect(events[0].service).toBe('chatgpt');
    expect(events[0].filePath).toBe(path.join(extraDir, 'conversations.zip'));
  });

  it('deduplication works across dirs — two different files each trigger once', async () => {
    const dir1 = makeTempDir();
    const dir2 = makeTempDir();
    tempDirs.push(dir1, dir2);
    const events: WatchEvent[] = [];

    const stop = startDownloadsWatcher((e) => events.push(e), [dir1, dir2], FAKE_DOWNLOADS);
    cleanupFns.push(stop);

    await writeFileAndWait(dir1, 'conversations.zip');
    await writeFileAndWait(dir2, 'chatgpt-export.zip');

    expect(events).toHaveLength(2);
    expect(events[0].filePath).toBe(path.join(dir1, 'conversations.zip'));
    expect(events[1].filePath).toBe(path.join(dir2, 'chatgpt-export.zip'));
  });

  it('emits for a matching file that already existed when the watcher starts', async () => {
    const dir = makeTempDir();
    tempDirs.push(dir);
    const events: WatchEvent[] = [];

    // Write the file BEFORE starting the watcher
    fs.writeFileSync(path.join(dir, 'takeout-20241201T000000Z-001.zip'), 'data');

    const stop = startDownloadsWatcher((e) => events.push(e), [dir], FAKE_DOWNLOADS);
    cleanupFns.push(stop);

    expect(events).toHaveLength(1);
    expect(events[0].service).toBe('gemini');
    expect(events[0].filePath).toBe(path.join(dir, 'takeout-20241201T000000Z-001.zip'));
  });

  it('does not re-emit a pre-existing file when it is later renamed again', async () => {
    const dir = makeTempDir();
    tempDirs.push(dir);
    const events: WatchEvent[] = [];

    fs.writeFileSync(path.join(dir, 'conversations.zip'), 'v1');

    const stop = startDownloadsWatcher((e) => events.push(e), [dir], FAKE_DOWNLOADS);
    cleanupFns.push(stop);

    // Overwrite — triggers another rename event
    fs.writeFileSync(path.join(dir, 'conversations.zip'), 'v2');
    await sleep(200);

    expect(events).toHaveLength(1);
  });

  it('skips extra dirs that do not exist', async () => {
    const dir = makeTempDir();
    tempDirs.push(dir);
    const events: WatchEvent[] = [];
    const nonExistent = path.join(os.tmpdir(), 'does-not-exist-' + Date.now());

    // Should not throw even though nonExistent doesn't exist
    const stop = startDownloadsWatcher((e) => events.push(e), [dir, nonExistent], FAKE_DOWNLOADS);
    cleanupFns.push(stop);

    await writeFileAndWait(dir, 'conversations.zip');

    expect(events).toHaveLength(1);
  });
});

describe('cloudSyncFolder', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns null for google when none of the candidate paths exist', () => {
    vi.spyOn(fs, 'existsSync').mockReturnValue(false);
    expect(cloudSyncFolder('google')).toBeNull();
  });

  it('returns the first existing google path', () => {
    const home = os.homedir();
    vi.spyOn(fs, 'existsSync').mockImplementation((p) => {
      return p === path.join(home, 'Google Drive', 'My Drive');
    });
    expect(cloudSyncFolder('google')).toBe(path.join(home, 'Google Drive', 'My Drive'));
  });

  it('returns ~/OneDrive when it exists', () => {
    const home = os.homedir();
    vi.spyOn(fs, 'existsSync').mockImplementation((p) => {
      return p === path.join(home, 'OneDrive');
    });
    expect(cloudSyncFolder('onedrive')).toBe(path.join(home, 'OneDrive'));
  });

  it('returns null for onedrive when ~/OneDrive does not exist', () => {
    vi.spyOn(fs, 'existsSync').mockReturnValue(false);
    expect(cloudSyncFolder('onedrive')).toBeNull();
  });

  it('returns ~/Dropbox when it exists', () => {
    const home = os.homedir();
    vi.spyOn(fs, 'existsSync').mockImplementation((p) => {
      return p === path.join(home, 'Dropbox');
    });
    expect(cloudSyncFolder('dropbox')).toBe(path.join(home, 'Dropbox'));
  });

  it('returns null for an unknown provider', () => {
    // TypeScript won't allow calling with an invalid provider, but we test runtime safety
    // by casting to any
    expect(cloudSyncFolder('unknown' as never)).toBeNull();
  });
});

import { describe, it, expect, afterEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { startDownloadsWatcher } from '../../src/main/watcher';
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

    const stop = startDownloadsWatcher((e) => events.push(e), dir);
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

    const stop = startDownloadsWatcher((e) => events.push(e), dir);
    cleanupFns.push(stop);

    await writeFileAndWait(dir, 'chatgpt-export-2024.zip');

    expect(events).toHaveLength(1);
    expect(events[0].service).toBe('chatgpt');
  });

  it('emits an event for a Claude export matching conversations-NNN.zip', async () => {
    const dir = makeTempDir();
    tempDirs.push(dir);
    const events: WatchEvent[] = [];

    const stop = startDownloadsWatcher((e) => events.push(e), dir);
    cleanupFns.push(stop);

    await writeFileAndWait(dir, 'conversations-20241201.zip');

    expect(events).toHaveLength(1);
    expect(events[0].service).toBe('claude');
  });

  it('emits an event for a Gemini takeout export', async () => {
    const dir = makeTempDir();
    tempDirs.push(dir);
    const events: WatchEvent[] = [];

    const stop = startDownloadsWatcher((e) => events.push(e), dir);
    cleanupFns.push(stop);

    await writeFileAndWait(dir, 'takeout-20241201T123456Z-001.zip');

    expect(events).toHaveLength(1);
    expect(events[0].service).toBe('gemini');
  });

  it('does NOT re-emit for the same file path', async () => {
    const dir = makeTempDir();
    tempDirs.push(dir);
    const events: WatchEvent[] = [];

    const stop = startDownloadsWatcher((e) => events.push(e), dir);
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

    const stop = startDownloadsWatcher((e) => events.push(e), dir);
    cleanupFns.push(stop);

    await writeFileAndWait(dir, 'my-document.pdf');

    expect(events).toHaveLength(0);
  });

  it('does NOT emit for a random zip file', async () => {
    const dir = makeTempDir();
    tempDirs.push(dir);
    const events: WatchEvent[] = [];

    const stop = startDownloadsWatcher((e) => events.push(e), dir);
    cleanupFns.push(stop);

    await writeFileAndWait(dir, 'archive.zip');

    expect(events).toHaveLength(0);
  });

  it('returns a stop function that prevents further events', async () => {
    const dir = makeTempDir();
    tempDirs.push(dir);
    const events: WatchEvent[] = [];

    const stop = startDownloadsWatcher((e) => events.push(e), dir);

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

      const stop = startDownloadsWatcher((e) => events.push(e), dir);
      cleanupFns.push(stop);

      await writeFileAndWait(dir, filename);

      expect(events).toHaveLength(1);
      expect(events[0].service).toBe(expectedService);
    });

    return Promise.all(promises);
  });
});

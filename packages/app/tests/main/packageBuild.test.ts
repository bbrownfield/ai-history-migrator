import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { PackageManifest, Summarizer, SyncResult } from '@ai-history-migrator/core';

// ---------------------------------------------------------------------------
// Hoisted mocks — must be initialised before vi.mock factories run
// ---------------------------------------------------------------------------
const {
  mockWritePackage,
  mockCreateSummarizer,
  mockPushArchive,
  mockMkdirSync,
} = vi.hoisted(() => {
  const mockSummarizer: Summarizer = {
    provider: 'anthropic',
    summarize: vi.fn().mockResolvedValue('summary'),
  };

  return {
    mockWritePackage: vi.fn<[unknown, unknown], Promise<PackageManifest>>(),
    mockCreateSummarizer: vi.fn(() => mockSummarizer),
    mockPushArchive: vi.fn<[string, unknown, string], Promise<SyncResult>>(),
    mockMkdirSync: vi.fn(),
  };
});

// Mock fs so mkdirSync is a no-op in tests
vi.mock('fs', () => ({
  mkdirSync: mockMkdirSync,
}));

// Mock @ai-history-migrator/core
vi.mock('@ai-history-migrator/core', async () => {
  const extractiveSummarizer: Summarizer = {
    provider: 'extractive',
    summarize: vi.fn().mockResolvedValue('extractive summary'),
  };

  const mockManifest: PackageManifest = {
    destination: 'claude',
    createdAt: '2024-01-01T00:00:00.000Z',
    masterCheckCode: 'abc123',
    files: ['archive-part-01.md'],
    memoryFile: null,
    startersFile: null,
    full: [],
    summarized: [],
    indexed: [],
    omitted: [],
    warnings: [],
    starters: [],
    checklist: [
      { id: 'step1', text: 'Upload file', verify: 'manual' as const },
    ],
  };

  mockWritePackage.mockResolvedValue(mockManifest);

  return {
    writePackage: mockWritePackage,
    createSummarizer: mockCreateSummarizer,
    extractiveSummarizer,
    ArchiveStore: vi.fn().mockImplementation(() => ({})),
  };
});

// Mock cloudSync
vi.mock('../../src/main/cloudSync.js', () => ({
  pushArchive: mockPushArchive,
}));

// ---------------------------------------------------------------------------
// Import the module under test after mocks are set up
// ---------------------------------------------------------------------------
import {
  handlePackageBuild,
  getActiveSummarizerInfo,
} from '../../src/main/packageBuildHandler.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeStoreLookup(data: Record<string, unknown>) {
  return (key: string): unknown => data[key];
}

function makeStringLookup(data: Record<string, unknown>) {
  return (key: string): string | undefined => {
    const v = data[key];
    return typeof v === 'string' ? v : undefined;
  };
}

function makeBoolLookup(data: Record<string, unknown>) {
  return (key: string): boolean => {
    const v = data[key];
    return typeof v === 'boolean' ? v : false;
  };
}

function makeDeps(
  aiStore: Record<string, unknown> = {},
  cloudToken: { provider: 'google' | 'onedrive' | 'dropbox'; token: unknown } | null = null,
) {
  return {
    getAiKey: makeStringLookup(aiStore),
    getAiConsent: makeBoolLookup(aiStore),
    getCloudToken: () => cloudToken as ReturnType<typeof makeDeps>['getCloudToken'] extends () => infer R ? R : never,
    writePackageFn: mockWritePackage,
    createSummarizerFn: mockCreateSummarizer,
    pushArchiveFn: mockPushArchive,
  };
}

// ---------------------------------------------------------------------------
// Tests: getActiveSummarizerInfo
// ---------------------------------------------------------------------------

describe('getActiveSummarizerInfo', () => {
  it('returns null when no keys are set', () => {
    const result = getActiveSummarizerInfo(() => undefined, () => false);
    expect(result).toBeNull();
  });

  it('returns null when key is set but no consent', () => {
    const result = getActiveSummarizerInfo(
      (p) => (p === 'anthropic' ? 'sk-ant-xxx' : undefined),
      () => false,
    );
    expect(result).toBeNull();
  });

  it('returns null when consent is set but no key', () => {
    const result = getActiveSummarizerInfo(
      () => undefined,
      (p) => p === 'anthropic',
    );
    expect(result).toBeNull();
  });

  it('returns anthropic when anthropic key+consent present', () => {
    const result = getActiveSummarizerInfo(
      (p) => (p === 'anthropic' ? 'sk-ant-xxx' : undefined),
      (p) => p === 'anthropic',
    );
    expect(result).toEqual({ provider: 'anthropic', key: 'sk-ant-xxx' });
  });

  it('returns openai when openai key+consent present', () => {
    const result = getActiveSummarizerInfo(
      (p) => (p === 'openai' ? 'sk-openai-xxx' : undefined),
      (p) => p === 'openai',
    );
    expect(result).toEqual({ provider: 'openai', key: 'sk-openai-xxx' });
  });

  it('returns google when google key+consent present', () => {
    const result = getActiveSummarizerInfo(
      (p) => (p === 'google' ? 'google-key-xxx' : undefined),
      (p) => p === 'google',
    );
    expect(result).toEqual({ provider: 'google', key: 'google-key-xxx' });
  });

  it('prefers anthropic over openai when multiple providers have keys', () => {
    const result = getActiveSummarizerInfo(
      (p) => (p === 'anthropic' || p === 'openai' ? 'some-key' : undefined),
      () => true,
    );
    expect(result?.provider).toBe('anthropic');
  });

  it('prefers openai over google when anthropic is not set', () => {
    const result = getActiveSummarizerInfo(
      (p) => (p === 'openai' || p === 'google' ? 'some-key' : undefined),
      () => true,
    );
    expect(result?.provider).toBe('openai');
  });
});

// ---------------------------------------------------------------------------
// Tests: handlePackageBuild
// ---------------------------------------------------------------------------

describe('handlePackageBuild — no AI key', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Reset writePackage to return a valid manifest
    const { extractiveSummarizer: ext } = vi.mocked(
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('@ai-history-migrator/core'),
    );
    void ext; // keep reference
  });

  it('calls writePackage without an AI summarizer when no key+consent stored', async () => {
    const deps = makeDeps({});
    await handlePackageBuild('/archive', 'claude', deps);

    expect(mockCreateSummarizer).not.toHaveBeenCalled();
    // writePackage should be called with extractiveSummarizer (provider 'extractive')
    expect(mockWritePackage).toHaveBeenCalledOnce();
    const opts = mockWritePackage.mock.calls[0]?.[1] as { summarizer: Summarizer };
    expect(opts.summarizer.provider).toBe('extractive');
  });
});

describe('handlePackageBuild — with AI key', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockWritePackage.mockResolvedValue({
      destination: 'claude',
      createdAt: '2024-01-01T00:00:00.000Z',
      masterCheckCode: 'abc123',
      files: [],
      memoryFile: null,
      startersFile: null,
      full: [],
      summarized: [],
      indexed: [],
      omitted: [],
      warnings: [],
      starters: [],
      checklist: [{ id: 'step1', text: 'Upload file', verify: 'manual' as const }],
    });
  });

  it('creates anthropic summarizer when anthropic key+consent stored', async () => {
    const deps = makeDeps({ anthropic: 'sk-ant-xxx', 'anthropic-consented': true });
    // override lookups
    deps.getAiKey = (p) => (p === 'anthropic' ? 'sk-ant-xxx' : undefined);
    deps.getAiConsent = (p) => p === 'anthropic';
    await handlePackageBuild('/archive', 'claude', deps);

    expect(mockCreateSummarizer).toHaveBeenCalledWith('anthropic', 'sk-ant-xxx');
    expect(mockWritePackage).toHaveBeenCalledOnce();
    const opts = mockWritePackage.mock.calls[0]?.[1] as { summarizer: Summarizer };
    expect(opts.summarizer.provider).toBe('anthropic');
  });

  it('creates openai summarizer when openai key+consent stored', async () => {
    const deps = makeDeps();
    deps.getAiKey = (p) => (p === 'openai' ? 'sk-openai-xxx' : undefined);
    deps.getAiConsent = (p) => p === 'openai';
    await handlePackageBuild('/archive', 'claude', deps);

    expect(mockCreateSummarizer).toHaveBeenCalledWith('openai', 'sk-openai-xxx');
  });

  it('creates google summarizer when google key+consent stored', async () => {
    const deps = makeDeps();
    deps.getAiKey = (p) => (p === 'google' ? 'google-key-xxx' : undefined);
    deps.getAiConsent = (p) => p === 'google';
    await handlePackageBuild('/archive', 'claude', deps);

    expect(mockCreateSummarizer).toHaveBeenCalledWith('google', 'google-key-xxx');
  });

  it('uses first provider (anthropic → openai → google) when multiple keys present', async () => {
    const deps = makeDeps();
    deps.getAiKey = (p) => (p === 'openai' || p === 'anthropic' ? 'some-key' : undefined);
    deps.getAiConsent = () => true;
    await handlePackageBuild('/archive', 'claude', deps);

    expect(mockCreateSummarizer).toHaveBeenCalledWith('anthropic', 'some-key');
  });
});

describe('handlePackageBuild — summarizer fallback', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('falls back to extractive and sets summaryWarning when writePackage throws with AI summarizer', async () => {
    const aiError = new Error('Rate limit exceeded');
    // First call throws, second call succeeds
    mockWritePackage
      .mockRejectedValueOnce(aiError)
      .mockResolvedValueOnce({
        destination: 'claude',
        createdAt: '2024-01-01T00:00:00.000Z',
        masterCheckCode: 'abc123',
        files: [],
        memoryFile: null,
        startersFile: null,
        full: [],
        summarized: [],
        indexed: [],
        omitted: [],
        warnings: [],
        starters: [],
        checklist: [],
      });

    const deps = makeDeps();
    deps.getAiKey = (p) => (p === 'anthropic' ? 'sk-ant-xxx' : undefined);
    deps.getAiConsent = (p) => p === 'anthropic';

    const result = await handlePackageBuild('/archive', 'claude', deps);

    expect(result.summaryWarning).toContain('Rate limit exceeded');
    expect(result.summaryWarning).toContain('extractive summaries used instead');
    // writePackage called twice: once with AI, once with extractive fallback
    expect(mockWritePackage).toHaveBeenCalledTimes(2);
    const secondOpts = mockWritePackage.mock.calls[1]?.[1] as { summarizer: Summarizer };
    expect(secondOpts.summarizer.provider).toBe('extractive');
  });

  it('re-throws when writePackage throws without an AI summarizer', async () => {
    const error = new Error('Archive corrupt');
    mockWritePackage.mockRejectedValueOnce(error);

    const deps = makeDeps(); // no AI key
    deps.getAiKey = () => undefined;
    deps.getAiConsent = () => false;

    await expect(handlePackageBuild('/archive', 'claude', deps)).rejects.toThrow('Archive corrupt');
  });
});

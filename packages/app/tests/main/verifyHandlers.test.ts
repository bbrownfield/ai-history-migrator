import { describe, it, expect, vi, beforeEach } from 'vitest';
import { join } from 'node:path';

// ---------------------------------------------------------------------------
// Hoisted mocks
// ---------------------------------------------------------------------------
const { mockParseCheckCode, mockListFiles, mockCreateDrive, mockExistsSync, mockReadFileSync } =
  vi.hoisted(() => ({
    mockParseCheckCode: vi.fn<[string, string], boolean>(),
    mockListFiles: vi.fn(),
    mockCreateDrive: vi.fn(),
    mockExistsSync: vi.fn<[string], boolean>(),
    mockReadFileSync: vi.fn<[string, string], string>(),
  }));

vi.mock('@ai-history-migrator/core', () => ({
  parseCheckCode: mockParseCheckCode,
  createDrive: mockCreateDrive,
}));

vi.mock('fs', () => ({
  existsSync: mockExistsSync,
  readFileSync: mockReadFileSync,
}));

// ---------------------------------------------------------------------------
// Import handlers under test
// ---------------------------------------------------------------------------
import { verifyCode, checkCloud } from '../../src/main/verifyHandlers.js';

// ---------------------------------------------------------------------------
// Tests: verifyCode
// ---------------------------------------------------------------------------

describe('verifyCode', () => {
  beforeEach(() => vi.clearAllMocks());

  it('returns { verified: true } when parseCheckCode matches', async () => {
    mockParseCheckCode.mockReturnValue(true);
    const result = await verifyCode('MIG-ABC123', 'Your code is MIG-ABC123.');
    expect(result).toEqual({ verified: true });
    expect(mockParseCheckCode).toHaveBeenCalledWith('Your code is MIG-ABC123.', 'MIG-ABC123');
  });

  it('returns { verified: false } when parseCheckCode does not match', async () => {
    mockParseCheckCode.mockReturnValue(false);
    const result = await verifyCode('MIG-ABC123', 'No code here.');
    expect(result).toEqual({ verified: false });
  });
});

// ---------------------------------------------------------------------------
// Tests: checkCloud
// ---------------------------------------------------------------------------

describe('checkCloud', () => {
  const OUTPUT_PATH = join('/', 'archive', 'packages', 'claude');
  const MANIFEST_PATH = join(OUTPUT_PATH, 'manifest.json');
  const MANIFEST = JSON.stringify({
    files: ['archive-part-01.md', 'archive-part-02.md'],
  });

  const DRIVE = { listFiles: mockListFiles };

  beforeEach(() => {
    vi.clearAllMocks();
    mockCreateDrive.mockReturnValue(DRIVE);
  });

  it('returns { verified: false, missing: [] } when no cloud token', async () => {
    const result = await checkCloud(OUTPUT_PATH, null);
    expect(result).toEqual({ verified: false, missing: [] });
  });

  it('returns { verified: false, missing: [] } when manifest does not exist', async () => {
    mockExistsSync.mockReturnValue(false);
    const result = await checkCloud(OUTPUT_PATH, { provider: 'google', token: {} });
    expect(result).toEqual({ verified: false, missing: [] });
    expect(mockExistsSync).toHaveBeenCalledWith(MANIFEST_PATH);
  });

  it('returns { verified: true, missing: [] } when all manifest files are present', async () => {
    mockExistsSync.mockReturnValue(true);
    mockReadFileSync.mockReturnValue(MANIFEST);
    mockListFiles.mockResolvedValue([
      { remotePath: 'ai-history-migrator/archive-part-01.md' },
      { remotePath: 'ai-history-migrator/archive-part-02.md' },
    ]);

    const result = await checkCloud(OUTPUT_PATH, { provider: 'google', token: {} });
    expect(result).toEqual({ verified: true, missing: [] });
  });

  it('returns { verified: false, missing: [...] } when a file is absent', async () => {
    mockExistsSync.mockReturnValue(true);
    mockReadFileSync.mockReturnValue(MANIFEST);
    mockListFiles.mockResolvedValue([
      { remotePath: 'ai-history-migrator/archive-part-01.md' },
      // archive-part-02.md is missing
    ]);

    const result = await checkCloud(OUTPUT_PATH, { provider: 'google', token: {} });
    expect(result).toEqual({ verified: false, missing: ['archive-part-02.md'] });
  });

  it('returns { verified: false, missing: [] } when listFiles throws', async () => {
    mockExistsSync.mockReturnValue(true);
    mockReadFileSync.mockReturnValue(MANIFEST);
    mockListFiles.mockRejectedValue(new Error('Network error'));

    const result = await checkCloud(OUTPUT_PATH, { provider: 'google', token: {} });
    expect(result).toEqual({ verified: false, missing: [] });
  });
});

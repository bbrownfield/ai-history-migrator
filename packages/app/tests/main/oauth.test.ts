import { describe, it, expect, vi, beforeEach } from 'vitest';

// We need to mock electron before importing our module
vi.mock('electron', () => ({
  shell: {
    openExternal: vi.fn().mockResolvedValue(undefined),
  },
}));

// Mock http with controllable server
let capturedRequestHandler: ((req: MockRequest, res: MockResponse) => void) | null = null;
let serverListenCallback: (() => void) | null = null;
let closeCallback: (() => void) | null = null;
let mockServerClosed = false;

interface MockRequest {
  url: string | undefined;
}

interface MockResponse {
  writeHead: ReturnType<typeof vi.fn>;
  end: ReturnType<typeof vi.fn>;
}

const mockServer = {
  listen: vi.fn((port: number, host: string, cb: () => void) => {
    serverListenCallback = cb;
    return mockServer;
  }),
  close: vi.fn((cb?: () => void) => {
    mockServerClosed = true;
    if (cb) cb();
    if (closeCallback) closeCallback();
  }),
  on: vi.fn().mockReturnThis(),
};

vi.mock('http', () => ({
  createServer: vi.fn((handler: (req: MockRequest, res: MockResponse) => void) => {
    capturedRequestHandler = handler;
    return mockServer;
  }),
}));

// Import after mocks
const { startOAuthFlow } = await import('../../src/main/oauth.js');

describe('startOAuthFlow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    capturedRequestHandler = null;
    serverListenCallback = null;
    closeCallback = null;
    mockServerClosed = false;
    mockServer.listen.mockImplementation((_port: number, _host: string, cb: () => void) => {
      serverListenCallback = cb;
      return mockServer;
    });
    mockServer.close.mockImplementation((cb?: () => void) => {
      mockServerClosed = true;
      if (cb) cb();
    });
  });

  it('resolves with code when callback received', async () => {
    const promise = startOAuthFlow('http://auth-url.example.com', 9876);

    // Simulate server listening
    serverListenCallback?.();

    // Simulate callback request
    const mockReq: MockRequest = { url: '/callback?code=abc123' };
    const mockRes: MockResponse = {
      writeHead: vi.fn(),
      end: vi.fn(),
    };
    capturedRequestHandler?.(mockReq, mockRes);

    const code = await promise;
    expect(code).toBe('abc123');
    expect(mockRes.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
    expect(mockRes.end).toHaveBeenCalledWith(expect.stringContaining('Authentication complete'));
  });

  it('closes the server after success', async () => {
    const promise = startOAuthFlow('http://auth-url.example.com', 9877);

    serverListenCallback?.();
    const mockReq: MockRequest = { url: '/callback?code=xyz' };
    const mockRes: MockResponse = { writeHead: vi.fn(), end: vi.fn() };
    capturedRequestHandler?.(mockReq, mockRes);

    await promise;
    expect(mockServer.close).toHaveBeenCalled();
  });

  it('rejects with OAuth timeout after 5 minutes', async () => {
    vi.useFakeTimers();

    const promise = startOAuthFlow('http://auth-url.example.com', 9878);

    serverListenCallback?.();

    // Advance time past 5 minutes
    vi.advanceTimersByTime(5 * 60 * 1000 + 1000);

    await expect(promise).rejects.toThrow('OAuth timeout');

    vi.useRealTimers();
  });

  it('closes the server after timeout', async () => {
    vi.useFakeTimers();

    const promise = startOAuthFlow('http://auth-url.example.com', 9879);

    serverListenCallback?.();

    vi.advanceTimersByTime(5 * 60 * 1000 + 1000);

    await expect(promise).rejects.toThrow('OAuth timeout');
    expect(mockServer.close).toHaveBeenCalled();

    vi.useRealTimers();
  });
});

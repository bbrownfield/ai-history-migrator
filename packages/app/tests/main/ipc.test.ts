import { describe, it, expect, vi } from 'vitest';
import { createStateHandlers } from '../../src/main/stateHandlers';

function makeMockStore(initialData: Record<string, unknown> = {}) {
  const data: Record<string, unknown> = { ...initialData };
  return {
    get: vi.fn((key: string, defaultValue: unknown) => {
      return key in data ? data[key] : defaultValue;
    }),
    set: vi.fn((key: string, value: unknown) => {
      data[key] = value;
    }),
    _data: data,
  };
}

describe('state:load handler', () => {
  it('returns the stored value when present', () => {
    const mockState = { activeStage: 3, chosenSources: ['chatgpt'] };
    const store = makeMockStore({ dashboardState: mockState });
    const handlers = createStateHandlers(store);

    const result = handlers.load();
    expect(result).toEqual(mockState);
    expect(store.get).toHaveBeenCalledWith('dashboardState', null);
  });

  it('returns null when nothing is stored', () => {
    const store = makeMockStore();
    const handlers = createStateHandlers(store);

    const result = handlers.load();
    expect(result).toBeNull();
    expect(store.get).toHaveBeenCalledWith('dashboardState', null);
  });
});

describe('state:save handler', () => {
  it('writes the state to the store', () => {
    const store = makeMockStore();
    const handlers = createStateHandlers(store);

    const state = {
      stageStatuses: { 1: 'done', 2: 'waiting', 3: 'waiting', 4: 'waiting', 5: 'waiting', 6: 'waiting' },
      activeStage: 2,
      chosenSources: ['chatgpt'],
      chosenDest: 'claude',
      archivePath: '/home/user/archive',
    };

    handlers.save(state);
    expect(store.set).toHaveBeenCalledWith('dashboardState', state);
  });

  it('overwrites previously stored state', () => {
    const store = makeMockStore({ dashboardState: { activeStage: 1 } });
    const handlers = createStateHandlers(store);

    const newState = { activeStage: 4 };
    handlers.save(newState);
    expect(store.set).toHaveBeenCalledWith('dashboardState', newState);

    // Verify the new state is returned on load
    expect(handlers.load()).toEqual(newState);
  });
});

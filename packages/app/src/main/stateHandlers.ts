/**
 * Plain functions for the state:load and state:save IPC handlers.
 * Extracted for testability — no Electron imports here.
 */

export interface StateStore {
  get(key: string, defaultValue: unknown): unknown;
  set(key: string, value: unknown): void;
}

const STATE_KEY = 'dashboardState';

export function createStateHandlers(store: StateStore) {
  return {
    load(): unknown {
      return store.get(STATE_KEY, null);
    },
    save(state: unknown): void {
      store.set(STATE_KEY, state);
    },
  };
}

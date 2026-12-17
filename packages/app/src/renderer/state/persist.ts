import { useStore } from './store';
import type { RunState } from './types';

/**
 * Loads persisted state from the main process via IPC and hydrates the store.
 * Call this once on app startup, before rendering.
 */
export async function loadPersistedState(): Promise<void> {
  const persisted = await window.api.loadState();
  if (persisted != null) {
    const state = persisted as RunState;
    const store = useStore.getState();
    store.setActiveStage(state.activeStage);
    store.setChosenSources(state.chosenSources);
    store.setChosenDest(state.chosenDest);
    store.setArchivePath(state.archivePath);
    // Restore all stage statuses
    for (const key of [1, 2, 3, 4, 5, 6] as const) {
      store.setStageStatus(key, state.stageStatuses[key]);
    }
  }
}

/**
 * Subscribes to store changes and writes updated state to electron-store via IPC.
 * Returns an unsubscribe function.
 */
export function subscribeToStore(): () => void {
  return useStore.subscribe((state) => {
    const runState: RunState = {
      stageStatuses: state.stageStatuses,
      activeStage: state.activeStage,
      chosenSources: state.chosenSources,
      chosenDest: state.chosenDest,
      archivePath: state.archivePath,
    };
    window.api.saveState(runState).catch(() => {
      // Best-effort persistence — ignore transient IPC errors
    });
  });
}

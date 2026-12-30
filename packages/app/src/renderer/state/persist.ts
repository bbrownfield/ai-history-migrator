import { useStore } from './store';
import type { RunState, VerificationStep } from './types';

/**
 * Loads persisted state from the main process via IPC and hydrates the store.
 * Call this once on app startup, before rendering.
 */
export async function loadPersistedState(): Promise<void> {
  const persisted = await window.api.loadState();
  if (persisted != null) {
    const state = persisted as RunState & { checklist?: unknown };
    const store = useStore.getState();
    store.setActiveStage(state.activeStage);
    store.setChosenSources(state.chosenSources);
    store.setChosenDest(state.chosenDest);
    store.setArchivePath(state.archivePath);
    if (state.outputPath != null) store.setOutputPath(state.outputPath);
    if (state.cloudProvider != null) store.setCloudProvider(state.cloudProvider);
    if (state.cloudAccountName != null) store.setCloudAccountName(state.cloudAccountName);
    // Migrate: old persisted state used `checklist`; new state uses `verificationSteps`
    if (Array.isArray(state.verificationSteps)) {
      store.setVerificationSteps(state.verificationSteps as VerificationStep[]);
    }
    // Restore all stage statuses
    for (const key of [1, 2, 3, 4, 5, 6] as const) {
      store.setStageStatus(key, state.stageStatuses[key]);
    }
  }
  if (!useStore.getState().archivePath) {
    try {
      const defaultPath = await window.api.getDefaultArchivePath()
      useStore.getState().setArchivePath(defaultPath)
    } catch {
      // best-effort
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
      verificationSteps: state.verificationSteps,
      outputPath: state.outputPath,
      cloudProvider: state.cloudProvider,
      cloudAccountName: state.cloudAccountName,
    };
    window.api.saveState(runState).catch(() => {
      // Best-effort persistence — ignore transient IPC errors
    });
  });
}

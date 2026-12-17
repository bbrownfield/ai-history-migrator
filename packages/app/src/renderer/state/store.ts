import { create } from 'zustand';
import type { RunState } from './types';

export const useStore = create<RunState>(() => ({
  stageStatuses: {
    1: 'waiting',
    2: 'waiting',
    3: 'waiting',
    4: 'waiting',
    5: 'waiting',
    6: 'waiting',
  },
  activeStage: 1,
  chosenSources: [],
  chosenDest: null,
  archivePath: null,
}));

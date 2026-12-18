import { create } from 'zustand';
import type { RunState, StageStatus, VerificationStep } from './types';

const initialState: RunState = {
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
  verificationSteps: [],
  outputPath: null,
  cloudProvider: null,
  cloudAccountName: null,
};

interface StoreActions {
  setActiveStage: (n: 1 | 2 | 3 | 4 | 5 | 6) => void;
  setStageStatus: (stage: 1 | 2 | 3 | 4 | 5 | 6, status: StageStatus) => void;
  setChosenSources: (ids: string[]) => void;
  setChosenDest: (id: string | null) => void;
  setArchivePath: (path: string | null) => void;
  setVerificationSteps: (steps: VerificationStep[]) => void;
  setStepVerified: (id: string) => void;
  resetStep: (id: string) => void;
  setOutputPath: (path: string | null) => void;
  setCloudProvider: (p: 'google' | 'onedrive' | 'dropbox' | null) => void;
  setCloudAccountName: (name: string | null) => void;
  resetDashboard: () => void;
}

export const useStore = create<RunState & StoreActions>((set) => ({
  ...initialState,

  setActiveStage: (n) => set({ activeStage: n }),

  setStageStatus: (stage, status) =>
    set((state) => ({
      stageStatuses: { ...state.stageStatuses, [stage]: status },
    })),

  setChosenSources: (ids) => set({ chosenSources: ids }),

  setChosenDest: (id) => set({ chosenDest: id }),

  setArchivePath: (path) => set({ archivePath: path }),

  setVerificationSteps: (steps) => set({ verificationSteps: steps }),

  setStepVerified: (id) =>
    set((state) => ({
      verificationSteps: state.verificationSteps.map((s) =>
        s.id === id ? { ...s, status: 'verified' as const } : s,
      ),
    })),

  resetStep: (id) =>
    set((state) => ({
      verificationSteps: state.verificationSteps.map((s) =>
        s.id === id ? { ...s, status: 'waiting' as const } : s,
      ),
    })),

  setOutputPath: (path) => set({ outputPath: path }),

  setCloudProvider: (p) => set({ cloudProvider: p }),

  setCloudAccountName: (name) => set({ cloudAccountName: name }),

  resetDashboard: () => set({ ...initialState }),
}));

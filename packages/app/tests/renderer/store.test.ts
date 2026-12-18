import { describe, it, expect, beforeEach } from 'vitest';
import { useStore } from '../../src/renderer/state/store';

function getState() {
  return useStore.getState();
}

beforeEach(() => {
  getState().resetDashboard();
});

describe('resetDashboard', () => {
  it('returns all stages to waiting and activeStage to 1', () => {
    // First dirty the store
    getState().setStageStatus(1, 'done');
    getState().setStageStatus(3, 'in-progress');
    getState().setActiveStage(3);
    getState().setChosenSources(['chatgpt']);
    getState().setChosenDest('claude');
    getState().setArchivePath('/some/path');

    getState().resetDashboard();

    const state = getState();
    expect(state.activeStage).toBe(1);
    expect(state.chosenSources).toEqual([]);
    expect(state.chosenDest).toBeNull();
    expect(state.archivePath).toBeNull();
    for (const stage of [1, 2, 3, 4, 5, 6] as const) {
      expect(state.stageStatuses[stage]).toBe('waiting');
    }
  });
});

describe('setStageStatus', () => {
  it('updates the correct stage without affecting others', () => {
    getState().setStageStatus(2, 'in-progress');

    const state = getState();
    expect(state.stageStatuses[2]).toBe('in-progress');
    expect(state.stageStatuses[1]).toBe('waiting');
    expect(state.stageStatuses[3]).toBe('waiting');
    expect(state.stageStatuses[4]).toBe('waiting');
    expect(state.stageStatuses[5]).toBe('waiting');
    expect(state.stageStatuses[6]).toBe('waiting');
  });

  it('can set a stage to done', () => {
    getState().setStageStatus(5, 'done');
    expect(getState().stageStatuses[5]).toBe('done');
  });

  it('can set a stage to verified', () => {
    getState().setStageStatus(6, 'verified');
    expect(getState().stageStatuses[6]).toBe('verified');
  });
});

describe('setChosenSources', () => {
  it('replaces the array', () => {
    getState().setChosenSources(['chatgpt']);
    expect(getState().chosenSources).toEqual(['chatgpt']);

    getState().setChosenSources(['chatgpt', 'gemini']);
    expect(getState().chosenSources).toEqual(['chatgpt', 'gemini']);

    getState().setChosenSources([]);
    expect(getState().chosenSources).toEqual([]);
  });
});

describe('setChosenDest', () => {
  it('sets the value', () => {
    getState().setChosenDest('claude');
    expect(getState().chosenDest).toBe('claude');
  });

  it('can be set to null', () => {
    getState().setChosenDest('claude');
    getState().setChosenDest(null);
    expect(getState().chosenDest).toBeNull();
  });
});

describe('setArchivePath', () => {
  it('sets the value', () => {
    getState().setArchivePath('/home/user/archive');
    expect(getState().archivePath).toBe('/home/user/archive');
  });

  it('can be set to null', () => {
    getState().setArchivePath('/home/user/archive');
    getState().setArchivePath(null);
    expect(getState().archivePath).toBeNull();
  });
});

describe('setActiveStage', () => {
  it('sets the value', () => {
    getState().setActiveStage(4);
    expect(getState().activeStage).toBe(4);
  });

  it('can be set to any valid stage', () => {
    for (const stage of [1, 2, 3, 4, 5, 6] as const) {
      getState().setActiveStage(stage);
      expect(getState().activeStage).toBe(stage);
    }
  });
});

describe('setVerificationSteps', () => {
  it('sets the steps', () => {
    const steps = [
      { id: 'step-1', text: 'Do step 1', verify: 'manual' as const, status: 'waiting' as const },
      { id: 'step-2', text: 'Auto step', verify: 'auto' as const, status: 'waiting' as const },
    ];
    getState().setVerificationSteps(steps);
    expect(getState().verificationSteps).toEqual(steps);
  });

  it('replaces any previous steps', () => {
    getState().setVerificationSteps([{ id: 'old', text: 'Old', verify: 'manual' as const, status: 'waiting' as const }]);
    const newSteps = [{ id: 'new', text: 'New', verify: 'code' as const, status: 'waiting' as const }];
    getState().setVerificationSteps(newSteps);
    expect(getState().verificationSteps).toEqual(newSteps);
  });

  it('can be set to an empty array', () => {
    getState().setVerificationSteps([{ id: 'x', text: 'x', verify: 'manual' as const, status: 'waiting' as const }]);
    getState().setVerificationSteps([]);
    expect(getState().verificationSteps).toEqual([]);
  });
});

describe('setStepVerified', () => {
  it('sets a single step to verified', () => {
    getState().setVerificationSteps([
      { id: 'a', text: 'A', verify: 'manual' as const, status: 'waiting' as const },
      { id: 'b', text: 'B', verify: 'code' as const, status: 'waiting' as const },
    ]);
    getState().setStepVerified('a');
    expect(getState().verificationSteps[0]!.status).toBe('verified');
    expect(getState().verificationSteps[1]!.status).toBe('waiting');
  });
});

describe('resetStep', () => {
  it('resets a verified step back to waiting', () => {
    getState().setVerificationSteps([
      { id: 'a', text: 'A', verify: 'code' as const, status: 'waiting' as const },
    ]);
    getState().setStepVerified('a');
    expect(getState().verificationSteps[0]!.status).toBe('verified');
    getState().resetStep('a');
    expect(getState().verificationSteps[0]!.status).toBe('waiting');
  });
});

describe('setOutputPath', () => {
  it('sets the output path', () => {
    getState().setOutputPath('/archive/packages/claude');
    expect(getState().outputPath).toBe('/archive/packages/claude');
  });

  it('can be set to null', () => {
    getState().setOutputPath('/archive/packages/claude');
    getState().setOutputPath(null);
    expect(getState().outputPath).toBeNull();
  });
});

describe('resetDashboard clears verificationSteps and outputPath', () => {
  it('resets verificationSteps to empty array', () => {
    getState().setVerificationSteps([{ id: 'step-1', text: 'Do step 1', verify: 'manual' as const, status: 'waiting' as const }]);
    getState().resetDashboard();
    expect(getState().verificationSteps).toEqual([]);
  });

  it('resets outputPath to null', () => {
    getState().setOutputPath('/archive/packages/claude');
    getState().resetDashboard();
    expect(getState().outputPath).toBeNull();
  });
});

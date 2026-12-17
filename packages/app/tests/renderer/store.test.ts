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

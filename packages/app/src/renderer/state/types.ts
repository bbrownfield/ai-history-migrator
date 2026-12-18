export type StageStatus = 'waiting' | 'in-progress' | 'done' | 'verified';

export interface ChecklistItem {
  id: string;
  text: string;
  autoVerified: boolean;
}

export interface RunState {
  stageStatuses: Record<1 | 2 | 3 | 4 | 5 | 6, StageStatus>;
  activeStage: 1 | 2 | 3 | 4 | 5 | 6;
  chosenSources: string[];   // service IDs
  chosenDest: string | null;
  archivePath: string | null;
  checklist: ChecklistItem[];
  outputPath: string | null;
  cloudProvider: 'google' | 'onedrive' | 'dropbox' | null;
  cloudAccountName: string | null;
}

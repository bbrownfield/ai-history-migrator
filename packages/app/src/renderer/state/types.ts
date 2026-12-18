export type StageStatus = 'waiting' | 'in-progress' | 'done' | 'verified';

export interface VerificationStep {
  id: string;
  text: string;
  verify: 'auto' | 'code' | 'manual';
  expectedCode?: string;
  archiveId?: string;
  status: 'waiting' | 'verified';
}

export interface RunState {
  stageStatuses: Record<1 | 2 | 3 | 4 | 5 | 6, StageStatus>;
  activeStage: 1 | 2 | 3 | 4 | 5 | 6;
  chosenSources: string[];   // service IDs
  chosenDest: string | null;
  archivePath: string | null;
  verificationSteps: VerificationStep[];
  outputPath: string | null;
  cloudProvider: 'google' | 'onedrive' | 'dropbox' | null;
  cloudAccountName: string | null;
}

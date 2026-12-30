import { mkdirSync } from 'fs'
import { join } from 'path'
import { writePackage, createSummarizer, extractiveSummarizer, ArchiveStore } from '@ai-history-migrator/core'
import type { ServiceId, Summarizer } from '@ai-history-migrator/core'
import { pushArchive } from './cloudSync.js'
import type { OAuthToken } from '@ai-history-migrator/core'

export interface PackageBuildDeps {
  /** Look up an AI key from the store. Returns undefined if not set. */
  getAiKey: (provider: string) => string | undefined;
  /** Look up AI consent from the store. Returns false if not set. */
  getAiConsent: (provider: string) => boolean;
  /** Look up a stored cloud token+provider, or null if none. */
  getCloudToken: () => { provider: 'google' | 'onedrive' | 'dropbox'; token: OAuthToken } | null;
  /** writePackage implementation — injected for testability. */
  writePackageFn?: typeof writePackage;
  /** createSummarizer implementation — injected for testability. */
  createSummarizerFn?: typeof createSummarizer;
  /** pushArchive implementation — injected for testability. */
  pushArchiveFn?: typeof pushArchive;
}

export interface VerificationStepResult {
  id: string;
  text: string;
  verify: 'auto' | 'code' | 'manual';
  expectedCode?: string;
  archiveId?: string;
  status: 'waiting';
}

export interface PackageBuildResult {
  outputPath: string;
  checklist: VerificationStepResult[];
  syncResult?: { uploaded: number; skipped: number; errors: string[] };
  syncError?: string;
  summaryWarning?: string;
}

const AI_PROVIDERS = ['anthropic', 'openai', 'google'] as const

export function getActiveSummarizerInfo(
  getAiKey: (p: string) => string | undefined,
  getAiConsent: (p: string) => boolean,
): { provider: 'anthropic' | 'openai' | 'google'; key: string } | null {
  for (const p of AI_PROVIDERS) {
    const key = getAiKey(p)
    const consented = getAiConsent(p)
    if (key && consented) return { provider: p, key }
  }
  return null
}

export async function handlePackageBuild(
  archivePath: string,
  dest: string,
  deps: PackageBuildDeps,
): Promise<PackageBuildResult> {
  const outDir = join(archivePath, 'packages', dest)
  mkdirSync(outDir, { recursive: true })

  const wp = deps.writePackageFn ?? writePackage
  const cs = deps.createSummarizerFn ?? createSummarizer
  const pa = deps.pushArchiveFn ?? pushArchive

  const result: PackageBuildResult = {
    outputPath: outDir,
    checklist: [],
  }

  // Determine summarizer
  const aiInfo = getActiveSummarizerInfo(deps.getAiKey, deps.getAiConsent)
  let summarizer: Summarizer = extractiveSummarizer
  if (aiInfo) {
    summarizer = cs(aiInfo.provider, aiInfo.key)
  }

  const archiveStore = ArchiveStore.open(archivePath)

  let manifest
  try {
    manifest = await wp(archiveStore, {
      destination: dest as ServiceId,
      outDir,
      summarizer,
    })
  } catch (err) {
    if (aiInfo) {
      // Summarizer threw — fall back to extractive
      result.summaryWarning = `AI summary failed (${err instanceof Error ? err.message : String(err)}); extractive summaries used instead.`
      manifest = await wp(archiveStore, {
        destination: dest as ServiceId,
        outDir,
        summarizer: extractiveSummarizer,
      })
    } else {
      throw err
    }
  }

  result.checklist = manifest.checklist.map((step) => ({
    id: step.id,
    text: step.text,
    verify: step.verify,
    ...(step.expectedCode !== undefined ? { expectedCode: step.expectedCode } : {}),
    ...(step.archiveId !== undefined ? { archiveId: step.archiveId } : {}),
    status: 'waiting' as const,
  }))

  // Trigger cloud sync if a provider is connected
  const cloudInfo = deps.getCloudToken()
  if (cloudInfo) {
    try {
      const syncResult = await pa(cloudInfo.provider, cloudInfo.token, archivePath)
      result.syncResult = syncResult
    } catch (err) {
      result.syncError = err instanceof Error ? err.message : String(err)
    }
  }

  return result
}

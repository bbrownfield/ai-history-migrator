import React, { useEffect, useState } from 'react'
import { useStore } from '../../state/store'
import YourTurnCard from '../shared/YourTurnCard'
import ActionButton from '../shared/ActionButton'

import type { VerificationStep } from '../../state/types'

interface SyncResult {
  uploaded: number
  skipped: number
  errors: string[]
}

type BuildStatus = 'idle' | 'building' | 'done' | 'error'

const PROVIDER_NAMES: Record<string, string> = {
  google: 'Google Drive',
  onedrive: 'OneDrive',
  dropbox: 'Dropbox',
}

export default function Stage5Wire(): React.JSX.Element {
  const archivePath = useStore((s) => s.archivePath)
  const chosenDest = useStore((s) => s.chosenDest)
  const stageStatus = useStore((s) => s.stageStatuses[5])
  const setStageStatus = useStore((s) => s.setStageStatus)
  const setActiveStage = useStore((s) => s.setActiveStage)
  const setVerificationSteps = useStore((s) => s.setVerificationSteps)
  const setStoreOutputPath = useStore((s) => s.setOutputPath)
  const cloudProvider = useStore((s) => s.cloudProvider)

  const isReadOnly = stageStatus === 'done'

  const [buildStatus, setBuildStatus] = useState<BuildStatus>('idle')
  const [outputPath, setOutputPath] = useState<string | null>(null)
  const [checklist, setChecklist] = useState<VerificationStep[]>([])
  const [checked, setChecked] = useState<Map<string, boolean>>(new Map())
  const [errorMessage, setErrorMessage] = useState<string>('')
  const [syncResult, setSyncResult] = useState<SyncResult | null>(null)
  const [syncError, setSyncError] = useState<string | null>(null)

  async function runBuild(): Promise<void> {
    if (!archivePath || !chosenDest) return
    setBuildStatus('building')
    setErrorMessage('')
    setSyncResult(null)
    setSyncError(null)
    try {
      const result = await window.api.buildPackage(archivePath, chosenDest)
      setOutputPath(result.outputPath)
      setChecklist(result.checklist)
      setChecked(new Map(result.checklist.map((item) => [item.id, false])))
      setVerificationSteps(result.checklist)
      setStoreOutputPath(result.outputPath)
      if (result.syncResult) setSyncResult(result.syncResult)
      if (result.syncError) setSyncError(result.syncError)
      setBuildStatus('done')
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err))
      setBuildStatus('error')
    }
  }

  useEffect(() => {
    if (!isReadOnly) {
      void runBuild()
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function handleToggle(id: string): void {
    setChecked((prev) => {
      const next = new Map(prev)
      next.set(id, !prev.get(id))
      return next
    })
  }

  function handleOpenFolder(): void {
    if (outputPath) {
      window.api.openOutputFolder(outputPath)
    }
  }

  function handleContinue(): void {
    setStageStatus(5, 'done')
    setActiveStage(6)
  }

  const allChecked = checklist.length > 0 && checklist.every((item) => checked.get(item.id) === true)

  if (isReadOnly) {
    return (
      <div className="flex-1 p-8">
        <YourTurnCard
          title="Wire up your destination"
          description="We've prepared your files. Follow the checklist below to set up your destination."
        >
          <div className="mt-4 space-y-3">
            {checklist.map((item) => (
              <div key={item.id} className="flex items-start gap-3">
                <input
                  type="checkbox"
                  checked={true}
                  disabled
                  readOnly
                  className="mt-0.5 h-4 w-4 rounded border-gray-300 text-amber-600"
                  aria-label={item.text}
                />
                <span className="text-sm text-gray-700">{item.text}</span>
              </div>
            ))}
          </div>
        </YourTurnCard>
      </div>
    )
  }

  return (
    <div className="flex-1 p-8">
      <YourTurnCard
        title="Wire up your destination"
        description="We've prepared your files. Follow the checklist below to set up your destination."
      >
        {buildStatus === 'building' && (
          <div className="mt-4 flex items-center gap-3 text-amber-700">
            <svg
              className="animate-spin h-5 w-5"
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <circle
                className="opacity-25"
                cx="12"
                cy="12"
                r="10"
                stroke="currentColor"
                strokeWidth="4"
              />
              <path
                className="opacity-75"
                fill="currentColor"
                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
              />
            </svg>
            <span>Preparing your files…</span>
          </div>
        )}

        {buildStatus === 'error' && (
          <div className="mt-4">
            <p className="text-red-700 text-sm mb-3" role="alert">
              {errorMessage || 'An error occurred while preparing your files.'}
            </p>
            <button
              type="button"
              onClick={() => void runBuild()}
              className="px-3 py-1.5 text-sm font-medium text-white bg-red-600 rounded-md hover:bg-red-700 focus:outline-none focus:ring-2 focus:ring-red-500"
            >
              Retry
            </button>
          </div>
        )}

        {buildStatus === 'done' && (
          <div className="mt-4">
            <div className="space-y-3 mb-6">
              {checklist.map((item) => (
                <div key={item.id} className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    id={`checklist-${item.id}`}
                    checked={checked.get(item.id) ?? false}
                    onChange={() => handleToggle(item.id)}
                    className="mt-0.5 h-4 w-4 rounded border-gray-300 text-amber-600 focus:ring-amber-500"
                  />
                  <label
                    htmlFor={`checklist-${item.id}`}
                    className="text-sm text-gray-700 cursor-pointer"
                  >
                    {item.text}
                  </label>
                </div>
              ))}
            </div>

            {syncResult && cloudProvider && (
              <div className="mb-4 text-sm text-green-700">
                Archive synced to {PROVIDER_NAMES[cloudProvider] ?? cloudProvider}: {syncResult.uploaded} files uploaded, {syncResult.skipped} skipped.
              </div>
            )}

            {syncError && (
              <div className="mb-4 text-sm text-yellow-700" role="alert">
                Cloud sync failed: {syncError}. Your local archive is intact.
              </div>
            )}

            {outputPath && (
              <div className="mb-6">
                <div className="flex items-center gap-4 mb-2">
                  <button
                    type="button"
                    onClick={handleOpenFolder}
                    className="text-sm text-amber-700 underline hover:text-amber-900 focus:outline-none"
                  >
                    Open output folder
                  </button>
                  <button
                    type="button"
                    onClick={() => window.api.showItemInFolder(`${outputPath}/setup-checklist.md`)}
                    className="text-sm text-amber-700 underline hover:text-amber-900 focus:outline-none"
                  >
                    Show setup checklist in folder
                  </button>
                </div>
                <p className="text-xs text-gray-400">
                  The setup checklist is saved locally. Your conversation archive is separately synced to Google Drive.
                </p>
              </div>
            )}

            <ActionButton
              variant="amber"
              onClick={handleContinue}
              disabled={!allChecked}
            >
              Continue
            </ActionButton>
          </div>
        )}
      </YourTurnCard>
    </div>
  )
}

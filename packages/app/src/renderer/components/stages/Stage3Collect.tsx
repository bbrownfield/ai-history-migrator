import React, { useEffect, useState } from 'react'
import { useStore } from '../../state/store'
import { get } from '../../services/index'
import type { ImportProgressData } from '../../types'

const PROVIDER_NAMES: Record<string, string> = {
  google: 'Google Drive',
  onedrive: 'OneDrive',
  dropbox: 'Dropbox',
}

export default function Stage3Collect(): React.JSX.Element {
  const chosenSources = useStore((s) => s.chosenSources)
  const archivePath = useStore((s) => s.archivePath)
  const stageStatus = useStore((s) => s.stageStatuses[3])
  const setStageStatus = useStore((s) => s.setStageStatus)
  const setActiveStage = useStore((s) => s.setActiveStage)
  const cloudProvider = useStore((s) => s.cloudProvider)

  const [progressMap, setProgressMap] = useState<Map<string, ImportProgressData>>(new Map())

  const isReadOnly = stageStatus === 'done'

  useEffect(() => {
    if (isReadOnly) return

    // Start watching
    if (archivePath) {
      window.api.startWatching(archivePath, chosenSources).catch(() => {
        // ignore start errors in UI
      })
    }

    // Listen for progress
    const unsubscribe = window.api.onImportProgress((data: ImportProgressData) => {
      setProgressMap((prev) => {
        const existing = prev.get(data.service)
        // A successful import is terminal — concurrent processing of another file
        // for the same service (e.g. the expired manifest after conversations.zip
        // imports) must not overwrite the success.
        const TERMINAL = new Set<string>(['done', 'syncing', 'synced', 'sync-error'])
        if (existing && TERMINAL.has(existing.status) && !TERMINAL.has(data.status)) {
          return prev
        }
        const next = new Map(prev)
        next.set(data.service, data)
        return next
      })
    })

    return () => {
      unsubscribe()
      window.api.stopWatching().catch(() => {
        // ignore stop errors in UI
      })
    }
  }, [archivePath, chosenSources, isReadOnly])

  async function handleBrowse(serviceId: string): Promise<void> {
    const filePath = await window.api.openFile()
    if (!filePath || !archivePath) return
    await window.api.importFile(filePath, serviceId, archivePath)
  }

  function handleContinue(): void {
    setStageStatus(3, 'done')
    setActiveStage(4)
  }

  const allDone =
    chosenSources.length > 0 &&
    chosenSources.every((id) => {
      const st = progressMap.get(id)?.status
      return st === 'done' || st === 'syncing' || st === 'synced' || st === 'sync-error'
    })

  if (isReadOnly) {
    return (
      <div className="flex-1 p-8">
        <h1 className="text-xl font-semibold text-gray-900 mb-6">Collect exports</h1>
        <p className="text-green-700 font-medium mb-4">All exports imported.</p>
        <div className="space-y-3">
          {chosenSources.map((serviceId) => {
            const service = get(serviceId)
            const progress = progressMap.get(serviceId)
            return (
              <div key={serviceId} className="flex items-center gap-3 p-3 bg-gray-50 rounded-lg border border-gray-200">
                <span className="font-medium text-gray-800">{service?.name ?? serviceId}</span>
                {progress?.status === 'done' && progress.counts && (
                  <span className="text-green-700 text-sm">
                    Imported: {progress.counts.added} added, {progress.counts.updated} updated
                  </span>
                )}
              </div>
            )
          })}
        </div>
      </div>
    )
  }

  return (
    <div className="flex-1 p-8">
      <h1 className="text-xl font-semibold text-gray-900 mb-2">Collect exports</h1>
      <p className="text-gray-500 text-sm mb-6">
        Download each export from the service's export page. We'll detect the file and import it automatically.
      </p>

      <div className="space-y-3 mb-8">
        {chosenSources.map((serviceId) => {
          const service = get(serviceId)
          const progress = progressMap.get(serviceId)
          const status = progress?.status ?? 'waiting'
          const providerName = cloudProvider ? (PROVIDER_NAMES[cloudProvider] ?? cloudProvider) : null

          return (
            <div
              key={serviceId}
              className="p-4 bg-white border border-gray-200 rounded-lg"
            >
              <div className="flex items-center gap-4">
                <div className="flex-1">
                  <p className="font-medium text-gray-800">{service?.name ?? serviceId}</p>
                </div>
                <div className="flex-shrink-0">
                  {status === 'waiting' && (
                    <>
                      <span className="text-gray-400 text-sm">Waiting for export…</span>
                      <button
                        type="button"
                        onClick={() => { void handleBrowse(serviceId) }}
                        disabled={!archivePath}
                        title={!archivePath ? 'Set an archive location in Stage 4 first' : undefined}
                        className="ml-3 px-3 py-1 text-xs font-medium text-gray-600 bg-white border border-gray-300 rounded hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        Browse…
                      </button>
                    </>
                  )}
                  {status === 'received' && (
                    <span className="flex items-center gap-2 text-blue-600 text-sm">
                      <Spinner />
                      Export received, importing…
                    </span>
                  )}
                  {status === 'importing' && (
                    <span className="flex items-center gap-2 text-blue-600 text-sm">
                      <Spinner />
                      Importing…
                    </span>
                  )}
                  {status === 'downloading' && progress?.downloadProgress && (
                    <span className="flex items-center gap-2 text-blue-600 text-sm">
                      <Spinner />
                      Downloading {progress.downloadProgress.filename}… ({progress.downloadProgress.index + 1} of {progress.downloadProgress.total})
                    </span>
                  )}
                  {(status === 'done' || status === 'syncing' || status === 'synced' || status === 'sync-error') && progress?.counts && (
                    <span className="flex items-center gap-2 text-green-700 text-sm">
                      <CheckIcon />
                      Imported: {progress.counts.added} added, {progress.counts.updated} updated
                    </span>
                  )}
                  {status === 'error' && (
                    <span className="flex items-center gap-2 text-red-600 text-sm">
                      <span>Error: {progress?.message ?? 'Unknown error'}</span>
                      <button
                        type="button"
                        onClick={() => { void handleBrowse(serviceId) }}
                        disabled={!archivePath}
                        className="ml-1 px-2 py-0.5 text-xs font-medium text-gray-600 bg-white border border-gray-300 rounded hover:bg-gray-50 disabled:opacity-50"
                      >
                        Browse…
                      </button>
                    </span>
                  )}
                  {status === 'browser-download-required' && (
                    <span className="flex items-center gap-2 text-amber-600 text-sm font-medium">
                      Sign-in required
                      <button
                        type="button"
                        onClick={() => { void handleBrowse(serviceId) }}
                        disabled={!archivePath}
                        className="ml-1 px-2 py-0.5 text-xs font-medium text-gray-600 bg-white border border-gray-300 rounded hover:bg-gray-50 disabled:opacity-50"
                      >
                        Browse…
                      </button>
                    </span>
                  )}
                </div>
              </div>
              {status === 'browser-download-required' && progress?.downloadUrls && (
                <div className="mt-3 pt-3 border-t border-gray-100">
                  <p className="text-sm text-gray-600 mb-2">
                    Claude's download links require you to be signed in. Open each file in your browser — <strong>conversations</strong> will import automatically when it downloads.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {progress.downloadUrls.map((u) => (
                      <button
                        key={u.filename}
                        type="button"
                        onClick={() => void window.api.openExternal(u.url)}
                        className={`px-3 py-1.5 text-xs font-medium rounded border ${
                          u.category === 'conversations'
                            ? 'text-blue-700 bg-blue-50 border-blue-300 hover:bg-blue-100'
                            : 'text-gray-500 bg-white border-gray-200 hover:bg-gray-50'
                        }`}
                      >
                        ↓ {u.filename}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {cloudProvider && providerName && (status === 'syncing' || status === 'synced' || status === 'sync-error') && (
                <div className="mt-2 ml-0 text-sm">
                  {status === 'syncing' && (
                    <span className="flex items-center gap-2 text-blue-600">
                      <Spinner />
                      Syncing to {providerName}…
                    </span>
                  )}
                  {status === 'synced' && progress?.syncResult && (
                    <span className="flex items-center gap-2 text-green-700">
                      <CheckIcon />
                      Synced ({progress.syncResult.uploaded} uploaded, {progress.syncResult.skipped} skipped)
                    </span>
                  )}
                  {status === 'sync-error' && (
                    <span className="text-red-600">
                      Sync failed: {progress?.message ?? 'Unknown error'}
                    </span>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>

      <button
        type="button"
        onClick={handleContinue}
        disabled={!allDone}
        className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50 disabled:cursor-not-allowed"
      >
        Continue
      </button>
    </div>
  )
}

function Spinner(): React.JSX.Element {
  return (
    <svg
      className="animate-spin h-4 w-4"
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      viewBox="0 0 24 24"
      aria-label="loading"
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
  )
}

function CheckIcon(): React.JSX.Element {
  return (
    <svg
      className="h-4 w-4"
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 20 20"
      fill="currentColor"
      aria-label="done"
    >
      <path
        fillRule="evenodd"
        d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
        clipRule="evenodd"
      />
    </svg>
  )
}

import React, { useEffect, useState } from 'react'
import Sidebar from './components/Sidebar'
import StagePanel from './components/StagePanel'
import ApiKeySettings from './components/settings/ApiKeySettings'
import UpdateBanner from './components/UpdateBanner'
import { loadPersistedState } from './state/persist'
import { useStore } from './state/store'

export const STAGE_NAMES: string[] = [
  '',                    // index 0 — unused
  'Choose services',
  'Request exports',
  'Collect & import',
  'Archive location',
  'Wire up destination',
  'Verify',
]

export default function App(): React.JSX.Element {
  const [loaded, setLoaded] = useState(false)
  const [showWelcome, setShowWelcome] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const activeStage = useStore(s => s.activeStage)
  const resetDashboard = useStore(s => s.resetDashboard)

  useEffect(() => {
    loadPersistedState().then(() => {
      const stage = useStore.getState().activeStage
      if (stage > 1) {
        setShowWelcome(true)
      }
      setLoaded(true)
    })
  }, [])

  function handleContinue(): void {
    setShowWelcome(false)
  }

  async function handleStartOver(): Promise<void> {
    resetDashboard()
    // Persist the reset state
    const { stageStatuses, activeStage: a, chosenSources, chosenDest, archivePath, verificationSteps, outputPath } =
      useStore.getState()
    await window.api.saveState({ stageStatuses, activeStage: a, chosenSources, chosenDest, archivePath, verificationSteps, outputPath })
    setShowWelcome(false)
  }

  const showCustomControls = loaded && window.api?.platform !== 'darwin'

  if (!loaded) {
    return <div className="flex flex-col h-screen bg-white" />
  }

  if (showWelcome) {
    const stageName = STAGE_NAMES[activeStage] ?? `Stage ${activeStage}`
    return (
      <div className="flex flex-col h-screen bg-white">
        <div
          className="drag-region flex items-center justify-between px-4 bg-gray-100 border-b border-gray-200"
          style={{ height: '40px', WebkitAppRegion: 'drag' } as React.CSSProperties}
        >
          <span className="text-sm font-medium text-gray-700 select-none">
            AI History Migrator
          </span>
          <div
            className="flex items-center gap-2"
            style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          >
            <button
              onClick={() => setSettingsOpen(o => !o)}
              className="w-6 h-6 flex items-center justify-center text-gray-500 hover:bg-gray-200 rounded text-xs"
              aria-label="Settings"
            >
              ⚙
            </button>
            {showCustomControls && (
              <>
                <button
                  onClick={() => window.api.minimizeWindow()}
                  className="w-6 h-6 flex items-center justify-center text-gray-500 hover:bg-gray-200 rounded text-xs"
                  aria-label="Minimise"
                >
                  −
                </button>
                <button
                  onClick={() => window.api.closeWindow()}
                  className="w-6 h-6 flex items-center justify-center text-gray-500 hover:bg-red-100 hover:text-red-600 rounded text-xs"
                  aria-label="Close"
                >
                  ×
                </button>
              </>
            )}
          </div>
        </div>
        <div className="flex-1 flex items-center justify-center">
          <div className="max-w-md w-full px-8 py-10 text-center">
            <h1 className="text-2xl font-semibold text-gray-900 mb-3">Welcome back</h1>
            <p className="text-gray-600 mb-8">
              You were on stage {activeStage}: {stageName}
            </p>
            <div className="flex flex-col gap-4">
              <button
                onClick={handleContinue}
                className="w-full py-2 px-4 bg-blue-600 text-white font-medium rounded hover:bg-blue-700"
              >
                Continue
              </button>
              <div>
                <button
                  onClick={() => { void handleStartOver() }}
                  className="w-full py-2 px-4 border border-gray-300 text-gray-700 font-medium rounded hover:bg-gray-50"
                >
                  Start over
                </button>
                <p className="mt-2 text-xs text-gray-500">
                  Your archive is kept. Only the dashboard progress is reset.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col h-screen bg-white relative">
      <div
        className="drag-region flex items-center justify-between px-4 bg-gray-100 border-b border-gray-200"
        style={{ height: '40px', WebkitAppRegion: 'drag' } as React.CSSProperties}
      >
        <span className="text-sm font-medium text-gray-700 select-none">
          AI History Migrator
        </span>
        <div
          className="flex items-center gap-2"
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        >
          <button
            onClick={() => setSettingsOpen(o => !o)}
            className="w-6 h-6 flex items-center justify-center text-gray-500 hover:bg-gray-200 rounded text-xs"
            aria-label="Settings"
          >
            ⚙
          </button>
          {showCustomControls && (
            <>
              <button
                onClick={() => window.api.minimizeWindow()}
                className="w-6 h-6 flex items-center justify-center text-gray-500 hover:bg-gray-200 rounded text-xs"
                aria-label="Minimise"
              >
                −
              </button>
              <button
                onClick={() => window.api.closeWindow()}
                className="w-6 h-6 flex items-center justify-center text-gray-500 hover:bg-red-100 hover:text-red-600 rounded text-xs"
                aria-label="Close"
              >
                ×
              </button>
            </>
          )}
        </div>
      </div>
      <div className="flex-1 flex overflow-hidden">
        <div style={{ width: '220px', flexShrink: 0 }}>
          <Sidebar />
        </div>
        <div className="flex-1 flex overflow-auto">
          <StagePanel />
        </div>
      </div>
      {/* Settings slide-in panel */}
      <div
        className={`fixed top-0 right-0 h-full w-96 bg-white shadow-xl z-50 transition-transform duration-200 ${settingsOpen ? 'translate-x-0' : 'translate-x-full'}`}
        aria-label="Settings panel"
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200">
          <span className="text-base font-semibold text-gray-900">Settings</span>
          <button
            onClick={() => setSettingsOpen(false)}
            className="w-6 h-6 flex items-center justify-center text-gray-500 hover:bg-gray-100 rounded"
            aria-label="Close settings"
          >
            ×
          </button>
        </div>
        <div className="overflow-auto h-full pb-16">
          <ApiKeySettings />
        </div>
      </div>
      <UpdateBanner />
    </div>
  )
}

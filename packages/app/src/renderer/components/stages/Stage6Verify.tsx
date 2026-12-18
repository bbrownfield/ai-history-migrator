import React from 'react'
import { useStore } from '../../state/store'

export default function Stage6Verify(): React.JSX.Element {
  const checklist = useStore((s) => s.verificationSteps)
  const stageStatus = useStore((s) => s.stageStatuses[6])
  const setStageStatus = useStore((s) => s.setStageStatus)

  const isDone = stageStatus === 'done'

  if (checklist.length === 0) {
    return (
      <div className="flex-1 p-8">
        <p className="text-gray-500 text-base">Complete stage 5 first.</p>
      </div>
    )
  }

  if (isDone) {
    return (
      <div className="flex-1 p-8">
        <h2 className="text-xl font-semibold text-gray-900 mb-6">Verify</h2>
        <p className="text-green-700 font-medium text-base mb-6">All done!</p>
        <div className="space-y-3">
          {checklist.map((item) =>
            item.verify !== 'manual' ? (
              <div key={item.id} className="flex items-start gap-3">
                <span className="text-xs text-gray-400 italic mt-0.5">Verification coming in Plan 4</span>
                <span className="text-sm text-gray-500">{item.text}</span>
              </div>
            ) : (
              <div key={item.id} className="flex items-start gap-3">
                <span className="text-green-600" aria-label="done">&#10003;</span>
                <span className="text-sm text-gray-700">{item.text}</span>
              </div>
            )
          )}
        </div>
      </div>
    )
  }

  function handleDone(): void {
    setStageStatus(6, 'done')
  }

  const manualItems = checklist.filter((item) => !item.verify !== 'manual')
  const doneEnabled = manualItems.length > 0 || checklist.length > 0

  return (
    <div className="flex-1 p-8">
      <h2 className="text-xl font-semibold text-gray-900 mb-6">Verify</h2>
      <div className="space-y-3 mb-6">
        {checklist.map((item) =>
          item.verify !== 'manual' ? (
            <div key={item.id} className="flex items-start gap-3">
              <span className="text-xs text-gray-400 italic mt-0.5">Verification coming in Plan 4</span>
              <span className="text-sm text-gray-500">{item.text}</span>
            </div>
          ) : (
            <div key={item.id} className="flex items-start gap-3">
              <span className="text-green-600" aria-label="done">&#10003;</span>
              <span className="text-sm text-gray-700">{item.text}</span>
            </div>
          )
        )}
      </div>
      <button
        type="button"
        onClick={handleDone}
        disabled={!doneEnabled}
        className="px-4 py-2 text-sm font-semibold text-white bg-blue-600 rounded-md hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50 disabled:cursor-not-allowed"
      >
        Done
      </button>
    </div>
  )
}

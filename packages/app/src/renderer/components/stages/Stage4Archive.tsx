import React, { useState } from 'react'
import { useStore } from '../../state/store'

type OptionId = 'local' | 'cloud' | 'both'

interface OptionCard {
  id: OptionId
  title: string
  disabled: boolean
  comingSoon?: string
  pros: string[]
  cons: string[]
}

const options: OptionCard[] = [
  {
    id: 'local',
    title: 'This computer only',
    disabled: false,
    pros: ['Fast', 'Private, no account needed', 'Works offline'],
    cons: ['Only accessible from this machine', 'No automatic backup'],
  },
  {
    id: 'cloud',
    title: 'Cloud drive',
    disabled: true,
    comingSoon: 'Coming in Plan 3',
    pros: ['Accessible from any device', 'Automatic backup'],
    cons: ['Requires a Google/Microsoft/Dropbox account'],
  },
  {
    id: 'both',
    title: 'Both',
    disabled: true,
    comingSoon: 'Coming in Plan 3',
    pros: ['Best of both worlds'],
    cons: ['Requires setup of cloud drive'],
  },
]

export default function Stage4Archive(): React.JSX.Element {
  const archivePath = useStore((s) => s.archivePath)
  const setArchivePath = useStore((s) => s.setArchivePath)
  const stageStatus = useStore((s) => s.stageStatuses[4])
  const setStageStatus = useStore((s) => s.setStageStatus)
  const setActiveStage = useStore((s) => s.setActiveStage)

  const [selectedOption, setSelectedOption] = useState<OptionId | null>(
    stageStatus === 'done' ? 'local' : null
  )

  const isReadOnly = stageStatus === 'done'

  function handleEdit(): void {
    setStageStatus(4, 'waiting')
    setStageStatus(5, 'waiting')
    setStageStatus(6, 'waiting')
  }

  async function handleChooseFolder(): Promise<void> {
    const path = await window.api.openDirectory()
    if (path !== null) {
      setArchivePath(path)
    }
  }

  function handleContinue(): void {
    setStageStatus(4, 'done')
    setActiveStage(5)
  }

  const canContinue = selectedOption === 'local' && archivePath !== null

  if (isReadOnly) {
    return (
      <div className="flex-1 p-8">
        <h1 className="text-xl font-semibold text-gray-900 mb-6">Choose archive location</h1>
        <div className="p-4 bg-gray-50 rounded-lg border border-gray-200 mb-4">
          <p className="font-medium text-gray-800 mb-1">This computer only</p>
          <p className="text-sm text-gray-600">{archivePath}</p>
        </div>
        <button
          type="button"
          onClick={handleEdit}
          className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500"
        >
          Edit
        </button>
      </div>
    )
  }

  return (
    <div className="flex-1 p-8">
      <h1 className="text-xl font-semibold text-gray-900 mb-6">Choose archive location</h1>

      <div
        role="radiogroup"
        aria-label="Archive location"
        className="space-y-4 mb-6"
      >
        {options.map((option) => {
          const isSelected = selectedOption === option.id

          return (
            <div
              key={option.id}
              role="radio"
              aria-checked={isSelected}
              aria-disabled={option.disabled}
              tabIndex={option.disabled ? -1 : 0}
              onClick={() => {
                if (!option.disabled) {
                  setSelectedOption(option.id)
                }
              }}
              onKeyDown={(e) => {
                if (!option.disabled && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault()
                  setSelectedOption(option.id)
                }
              }}
              className={[
                'p-4 border-2 rounded-lg cursor-pointer transition-colors',
                option.disabled
                  ? 'opacity-50 cursor-not-allowed border-gray-200 bg-gray-50'
                  : isSelected
                  ? 'border-blue-500 bg-blue-50'
                  : 'border-gray-200 bg-white hover:border-gray-300',
              ].join(' ')}
            >
              <div className="flex items-center justify-between mb-2">
                <span className="font-semibold text-gray-900">{option.title}</span>
                {option.comingSoon && (
                  <span className="text-xs text-gray-500 bg-gray-100 px-2 py-0.5 rounded-full">
                    {option.comingSoon}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <p className="font-medium text-green-700 mb-1">Pros</p>
                  <ul className="space-y-0.5">
                    {option.pros.map((pro) => (
                      <li key={pro} className="text-gray-600">
                        + {pro}
                      </li>
                    ))}
                  </ul>
                </div>
                <div>
                  <p className="font-medium text-red-600 mb-1">Cons</p>
                  <ul className="space-y-0.5">
                    {option.cons.map((con) => (
                      <li key={con} className="text-gray-600">
                        − {con}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          )
        })}
      </div>

      {selectedOption === 'local' && (
        <div className="mb-6 p-4 bg-gray-50 rounded-lg border border-gray-200">
          <p className="text-sm font-medium text-gray-700 mb-2">
            Choose where to save your archive
          </p>
          <p className="text-sm text-gray-500 mb-3">
            {archivePath ?? 'No folder chosen'}
          </p>
          <button
            type="button"
            onClick={() => void handleChooseFolder()}
            className="px-3 py-1.5 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            Choose folder
          </button>
        </div>
      )}

      <button
        type="button"
        onClick={handleContinue}
        disabled={!canContinue}
        className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50 disabled:cursor-not-allowed"
      >
        Continue
      </button>
    </div>
  )
}

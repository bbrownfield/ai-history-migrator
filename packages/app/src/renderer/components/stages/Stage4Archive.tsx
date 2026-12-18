import React, { useState } from 'react'
import { useStore } from '../../state/store'

type OptionId = 'local' | 'cloud' | 'both'
type CloudProviderId = 'google' | 'onedrive' | 'dropbox'

const PROVIDER_NAMES: Record<CloudProviderId, string> = {
  google: 'Google Drive',
  onedrive: 'OneDrive',
  dropbox: 'Dropbox',
}

interface OptionCard {
  id: OptionId
  title: string
  pros: string[]
  cons: string[]
}

const options: OptionCard[] = [
  {
    id: 'local',
    title: 'This computer only',
    pros: ['Fast', 'Private, no account needed', 'Works offline'],
    cons: ['Only accessible from this machine', 'No automatic backup'],
  },
  {
    id: 'cloud',
    title: 'Cloud drive',
    pros: ['Accessible from any device', 'Automatic backup'],
    cons: ['Requires a Google/Microsoft/Dropbox account'],
  },
  {
    id: 'both',
    title: 'Both',
    pros: ['Best of both worlds'],
    cons: ['Requires setup of cloud drive'],
  },
]

type ConnectState =
  | { status: 'idle' }
  | { status: 'connecting' }
  | { status: 'error'; message: string }

interface CloudPickerProps {
  connectedProvider: CloudProviderId | null
  connectedAccount: string | null
  onConnected: (provider: CloudProviderId, accountName: string) => void
  onDisconnect: () => void
}

function CloudPicker({
  connectedProvider,
  connectedAccount,
  onConnected,
  onDisconnect,
}: CloudPickerProps): React.JSX.Element {
  const [selectedProvider, setSelectedProvider] = useState<CloudProviderId | null>(null)
  const [connectState, setConnectState] = useState<ConnectState>({ status: 'idle' })

  if (connectedProvider !== null) {
    return (
      <div className="mt-3 p-3 bg-green-50 rounded-lg border border-green-200">
        <p className="text-sm font-medium text-green-800">
          Connected to {PROVIDER_NAMES[connectedProvider]}
        </p>
        {connectedAccount !== null && (
          <p className="text-sm text-green-700 mt-0.5">{connectedAccount}</p>
        )}
        <button
          type="button"
          onClick={onDisconnect}
          className="mt-2 px-3 py-1.5 text-sm font-medium text-red-700 bg-white border border-red-300 rounded-md hover:bg-red-50 focus:outline-none focus:ring-2 focus:ring-red-500"
        >
          Disconnect
        </button>
      </div>
    )
  }

  async function handleConnect(): Promise<void> {
    if (selectedProvider === null) return
    setConnectState({ status: 'connecting' })
    try {
      const result = await window.api.connectCloud(selectedProvider)
      onConnected(selectedProvider, result.accountName)
      setConnectState({ status: 'idle' })
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      setConnectState({ status: 'error', message })
    }
  }

  if (connectState.status === 'error') {
    return (
      <div className="mt-3 p-3 bg-red-50 rounded-lg border border-red-200">
        <p className="text-sm text-red-700">{connectState.message}</p>
        <button
          type="button"
          onClick={() => setConnectState({ status: 'idle' })}
          className="mt-2 px-3 py-1.5 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500"
        >
          Try again
        </button>
      </div>
    )
  }

  const isConnecting = connectState.status === 'connecting'

  return (
    <div className="mt-3">
      <p className="text-sm font-medium text-gray-700 mb-2">Choose a cloud provider</p>
      <div className="flex gap-2 mb-3">
        {(['google', 'onedrive', 'dropbox'] as CloudProviderId[]).map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => setSelectedProvider(p)}
            aria-pressed={selectedProvider === p}
            className={[
              'px-3 py-1.5 text-sm font-medium rounded-md border focus:outline-none focus:ring-2 focus:ring-blue-500',
              selectedProvider === p
                ? 'border-blue-500 bg-blue-50 text-blue-700'
                : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50',
            ].join(' ')}
          >
            {PROVIDER_NAMES[p]}
          </button>
        ))}
      </div>
      <button
        type="button"
        onClick={() => void handleConnect()}
        disabled={selectedProvider === null || isConnecting}
        className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {isConnecting ? 'Opening browser…' : 'Connect'}
      </button>
    </div>
  )
}

export default function Stage4Archive(): React.JSX.Element {
  const archivePath = useStore((s) => s.archivePath)
  const setArchivePath = useStore((s) => s.setArchivePath)
  const stageStatus = useStore((s) => s.stageStatuses[4])
  const setStageStatus = useStore((s) => s.setStageStatus)
  const setActiveStage = useStore((s) => s.setActiveStage)
  const cloudProvider = useStore((s) => s.cloudProvider)
  const cloudAccountName = useStore((s) => s.cloudAccountName)
  const setCloudProvider = useStore((s) => s.setCloudProvider)
  const setCloudAccountName = useStore((s) => s.setCloudAccountName)

  const [selectedOption, setSelectedOption] = useState<OptionId | null>(null)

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

  function handleCloudConnected(provider: CloudProviderId, accountName: string): void {
    setCloudProvider(provider)
    setCloudAccountName(accountName)
  }

  function handleDisconnect(): void {
    if (cloudProvider !== null) {
      void window.api.disconnectCloud(cloudProvider)
    }
    setCloudProvider(null)
    setCloudAccountName(null)
  }

  const canContinue =
    selectedOption === null
      ? false
      : selectedOption === 'local'
      ? archivePath !== null
      : selectedOption === 'cloud'
      ? cloudProvider !== null
      : /* both */ archivePath !== null && cloudProvider !== null

  if (isReadOnly) {
    // Infer what was saved: both if archive+cloud, cloud-only if only cloud, else local
    const savedOption: OptionId =
      archivePath !== null && cloudProvider !== null
        ? 'both'
        : cloudProvider !== null
        ? 'cloud'
        : 'local'

    return (
      <div className="flex-1 p-8">
        <h1 className="text-xl font-semibold text-gray-900 mb-6">Choose archive location</h1>
        <div className="p-4 bg-gray-50 rounded-lg border border-gray-200 mb-4">
          {savedOption === 'local' || savedOption === 'both' ? (
            <>
              <p className="font-medium text-gray-800 mb-1">
                {savedOption === 'both' ? 'Both' : 'This computer only'}
              </p>
              <p className="text-sm text-gray-600">{archivePath}</p>
            </>
          ) : (
            <p className="font-medium text-gray-800 mb-1">Cloud drive</p>
          )}
          {cloudAccountName !== null && (
            <p className="text-sm text-gray-600">{cloudAccountName}</p>
          )}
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
              tabIndex={0}
              onClick={() => {
                setSelectedOption(option.id)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  setSelectedOption(option.id)
                }
              }}
              className={[
                'p-4 border-2 rounded-lg cursor-pointer transition-colors',
                isSelected
                  ? 'border-blue-500 bg-blue-50'
                  : 'border-gray-200 bg-white hover:border-gray-300',
              ].join(' ')}
            >
              <div className="flex items-center justify-between mb-2">
                <span className="font-semibold text-gray-900">{option.title}</span>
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

      {(selectedOption === 'local' || selectedOption === 'both') && (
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

      {(selectedOption === 'cloud' || selectedOption === 'both') && (
        <div className="mb-6 p-4 bg-gray-50 rounded-lg border border-gray-200">
          <p className="text-sm font-medium text-gray-700 mb-1">Cloud storage</p>
          <CloudPicker
            connectedProvider={cloudProvider}
            connectedAccount={cloudAccountName}
            onConnected={handleCloudConnected}
            onDisconnect={handleDisconnect}
          />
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

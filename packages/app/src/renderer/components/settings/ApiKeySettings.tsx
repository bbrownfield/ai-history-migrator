import React, { useEffect, useState } from 'react'
import ConsentScreen from './ConsentScreen'

type SummaryProvider = 'anthropic' | 'openai' | 'google'

interface ApiKeyStatus {
  keySet: boolean;
  lastFour: string | null;
  consented: boolean;
}

type AllStatuses = Record<string, ApiKeyStatus>

const PROVIDERS: { id: SummaryProvider; name: string }[] = [
  { id: 'anthropic', name: 'Anthropic' },
  { id: 'openai', name: 'OpenAI' },
  { id: 'google', name: 'Google' },
]

const DEFAULT_STATUS: ApiKeyStatus = { keySet: false, lastFour: null, consented: false }

interface RowState {
  inputValue: string;
  showConsent: boolean;
  savedSuccess: boolean;
}

function getDefaultRowStates(): Record<SummaryProvider, RowState> {
  return {
    anthropic: { inputValue: '', showConsent: false, savedSuccess: false },
    openai: { inputValue: '', showConsent: false, savedSuccess: false },
    google: { inputValue: '', showConsent: false, savedSuccess: false },
  }
}

export default function ApiKeySettings(): React.JSX.Element {
  const [statuses, setStatuses] = useState<AllStatuses>({})
  const [rowStates, setRowStates] = useState<Record<SummaryProvider, RowState>>(getDefaultRowStates)

  function fetchStatuses(): void {
    window.api.getApiKeySettings().then((s) => {
      setStatuses(s)
    })
  }

  useEffect(() => {
    fetchStatuses()
  }, [])

  function setRowState(provider: SummaryProvider, patch: Partial<RowState>): void {
    setRowStates((prev) => ({
      ...prev,
      [provider]: { ...prev[provider], ...patch },
    }))
  }

  async function handleSave(provider: SummaryProvider): Promise<void> {
    const key = rowStates[provider].inputValue
    if (!key) return

    await window.api.setApiKey(provider, key)
    fetchStatuses()

    // Check current consent state
    const currentStatus = statuses[provider] ?? DEFAULT_STATUS
    if (currentStatus.consented) {
      // Already consented — just show success
      setRowState(provider, { savedSuccess: true, inputValue: '' })
    } else {
      // Need consent
      setRowState(provider, { showConsent: true })
    }
  }

  async function handleAgree(provider: SummaryProvider): Promise<void> {
    await window.api.setConsent(provider, true)
    setRowState(provider, { showConsent: false, savedSuccess: true, inputValue: '' })
    fetchStatuses()
  }

  async function handleCancelConsent(provider: SummaryProvider): Promise<void> {
    await window.api.clearApiKey(provider)
    setRowState(provider, { showConsent: false, savedSuccess: false })
    fetchStatuses()
  }

  async function handleRemove(provider: SummaryProvider): Promise<void> {
    await window.api.clearApiKey(provider)
    setRowState(provider, { savedSuccess: false, inputValue: '' })
    fetchStatuses()
  }

  return (
    <div>
      <h2 style={{ fontSize: '18px', fontWeight: '600', marginBottom: '20px' }}>
        AI Summary Settings
      </h2>

      {PROVIDERS.map(({ id, name }) => {
        const status = statuses[id] ?? DEFAULT_STATUS
        const row = rowStates[id]

        return (
          <div
            key={id}
            style={{
              marginBottom: '24px',
              padding: '16px',
              border: '1px solid #e5e7eb',
              borderRadius: '8px',
            }}
          >
            <h3 style={{ fontWeight: '600', marginBottom: '4px' }}>{name}</h3>
            <p style={{ fontSize: '14px', color: '#6b7280', marginBottom: '12px' }}>
              Used to summarise pinned threads for migration.
            </p>

            {/* Status display */}
            <div style={{ marginBottom: '12px', fontSize: '14px' }}>
              {!status.keySet && (
                <span style={{ color: '#6b7280' }}>Not set</span>
              )}
              {status.keySet && !status.consented && (
                <span style={{ color: '#d97706' }}>Key saved — consent required</span>
              )}
              {status.keySet && status.consented && (
                <span style={{ color: '#059669' }}>
                  Active ✓{status.lastFour !== null ? ` — ends in …${status.lastFour}` : ''}
                </span>
              )}
            </div>

            {/* Inline success message */}
            {row.savedSuccess && (
              <div style={{ marginBottom: '12px', fontSize: '14px', color: '#059669' }}>
                Saved ✓
              </div>
            )}

            {/* Key input + Save */}
            <div style={{ display: 'flex', gap: '8px', marginBottom: '8px', alignItems: 'center' }}>
              <input
                type="password"
                value={row.inputValue}
                onChange={(e) => setRowState(id, { inputValue: e.target.value, savedSuccess: false })}
                placeholder="Paste your API key here"
                style={{
                  flex: 1,
                  padding: '6px 10px',
                  border: '1px solid #d1d5db',
                  borderRadius: '6px',
                  fontSize: '14px',
                }}
              />
              <button
                type="button"
                onClick={() => void handleSave(id)}
                disabled={!row.inputValue}
                style={{
                  padding: '6px 14px',
                  background: row.inputValue ? '#2563eb' : '#93c5fd',
                  color: 'white',
                  border: 'none',
                  borderRadius: '6px',
                  fontWeight: '500',
                  fontSize: '14px',
                  cursor: row.inputValue ? 'pointer' : 'not-allowed',
                }}
              >
                Save
              </button>
            </div>

            {/* Remove button — only shown when key is set */}
            {status.keySet && (
              <button
                type="button"
                onClick={() => void handleRemove(id)}
                style={{
                  padding: '5px 12px',
                  background: 'white',
                  color: '#dc2626',
                  border: '1px solid #fca5a5',
                  borderRadius: '6px',
                  fontSize: '13px',
                  cursor: 'pointer',
                }}
              >
                Remove
              </button>
            )}

            {/* Consent modal */}
            {row.showConsent && (
              <ConsentScreen
                provider={id}
                onAgree={() => void handleAgree(id)}
                onCancel={() => void handleCancelConsent(id)}
              />
            )}
          </div>
        )
      })}
    </div>
  )
}

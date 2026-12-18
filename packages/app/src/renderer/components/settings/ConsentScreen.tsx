import React from 'react'
import ActionButton from '../shared/ActionButton'

export interface ConsentScreenProps {
  provider: 'anthropic' | 'openai' | 'google';
  onAgree: () => void;
  onCancel: () => void;
}

const PROVIDER_NAMES: Record<ConsentScreenProps['provider'], string> = {
  anthropic: 'Anthropic',
  openai: 'OpenAI',
  google: 'Google',
}

export default function ConsentScreen({ provider, onAgree, onCancel }: ConsentScreenProps): React.JSX.Element {
  const providerName = PROVIDER_NAMES[provider]

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Enable AI summaries"
      style={{ position: 'fixed', inset: 0, zIndex: 50, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
    >
      {/* Backdrop */}
      <div
        style={{ position: 'absolute', inset: 0, background: 'rgba(0, 0, 0, 0.5)' }}
        onClick={onCancel}
      />
      {/* Modal */}
      <div
        style={{
          position: 'relative',
          background: 'white',
          borderRadius: '8px',
          padding: '24px',
          maxWidth: '480px',
          width: '100%',
          margin: '0 16px',
          boxShadow: '0 20px 60px rgba(0,0,0,0.3)',
        }}
      >
        <h2 style={{ fontSize: '18px', fontWeight: '600', marginBottom: '12px' }}>
          Enable AI summaries
        </h2>
        <p style={{ marginBottom: '20px', lineHeight: '1.6', color: '#374151' }}>
          To generate summaries, <strong>{providerName}</strong> will receive the content of your
          pinned threads. Your other conversations are not sent. Do you agree?
        </p>
        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
          <ActionButton variant="default" onClick={onAgree}>
            I agree — enable summaries
          </ActionButton>
          <ActionButton variant="amber" onClick={onCancel}>
            Cancel
          </ActionButton>
        </div>
      </div>
    </div>
  )
}

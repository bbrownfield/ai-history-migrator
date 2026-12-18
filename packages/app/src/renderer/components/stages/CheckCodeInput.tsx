import React, { useState } from 'react'

interface CheckCodeInputProps {
  stepId: string
  expected: string
  verified: boolean
  onVerified: () => void
  onReset: () => void
}

export default function CheckCodeInput({
  stepId,
  expected,
  verified,
  onVerified,
  onReset,
}: CheckCodeInputProps): React.JSX.Element {
  const [response, setResponse] = useState('')
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (verified) {
    return (
      <div className="mt-2 flex items-center gap-3">
        <span className="text-sm text-green-700 font-medium">Verified ✓</span>
        <button
          type="button"
          onClick={onReset}
          className="text-xs text-gray-400 underline hover:text-gray-600 focus:outline-none"
        >
          Re-verify
        </button>
      </div>
    )
  }

  async function handleVerify(): Promise<void> {
    if (!response.trim()) return
    setChecking(true)
    setError(null)
    try {
      const result = await window.api.verifyCode(expected, response)
      if (result.verified) {
        onVerified()
      } else {
        setError('Code not found — try again')
      }
    } catch {
      setError('Verification failed — try again')
    } finally {
      setChecking(false)
    }
  }

  return (
    <div className="mt-3 space-y-2">
      <textarea
        id={`response-${stepId}`}
        value={response}
        onChange={(e) => setResponse(e.target.value)}
        placeholder="Paste the AI's reply here…"
        rows={3}
        className="w-full text-sm border border-gray-300 rounded-md p-2 focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
        aria-label="Paste AI response"
      />
      {error && (
        <p className="text-xs text-red-600" role="alert">
          {error}
        </p>
      )}
      <button
        type="button"
        onClick={() => void handleVerify()}
        disabled={!response.trim() || checking}
        className="px-3 py-1.5 text-sm font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {checking ? 'Checking…' : 'Verify'}
      </button>
    </div>
  )
}

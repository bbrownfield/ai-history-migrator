import type { ServiceId } from '../types.js';

export interface DestinationLimits {
  maxFiles: number;
  maxFileChars: number;
  maxTotalChars: number;
}

/**
 * Deliberately conservative placeholders. Replace with the destinations'
 * current published limits (spec "To confirm" item); this is the only place they live.
 */
export const LIMITS: Record<ServiceId, DestinationLimits> = {
  chatgpt: { maxFiles: 20, maxFileChars: 400_000, maxTotalChars: 1_500_000 },
  claude: { maxFiles: 20, maxFileChars: 400_000, maxTotalChars: 1_500_000 },
  gemini: { maxFiles: 10, maxFileChars: 400_000, maxTotalChars: 1_000_000 },
};

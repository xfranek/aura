// Retry delays in milliseconds:
// immediate → 1min → 5min → 30min → 2hr → 8hr → 24hr
const RETRY_DELAYS = [
  0,
  60_000,
  300_000,
  1_800_000,
  7_200_000,
  28_800_000,
  86_400_000,
];

export const MAX_ATTEMPTS = 7;

export function getNextRetryAt(currentAttempt: number): Date | null {
  if (currentAttempt >= MAX_ATTEMPTS) {
    return null;
  }

  const delay = RETRY_DELAYS[currentAttempt] ?? RETRY_DELAYS[RETRY_DELAYS.length - 1];
  return new Date(Date.now() + delay);
}

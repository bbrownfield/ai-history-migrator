/**
 * Scan `response` for the first `MIG-[A-Z0-9]{6}` token and return true if it
 * equals `expected`. Returns false if no match or if either argument is empty.
 * Never throws.
 */
export function parseCheckCode(response: string, expected: string): boolean {
  if (!response || !expected) return false;
  const match = response.match(/\bMIG-[A-Z0-9]{6}\b/);
  return match !== null && match[0] === expected;
}

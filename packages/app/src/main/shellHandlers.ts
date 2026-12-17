/**
 * Plain functions for the open-external IPC handler.
 * Extracted for testability — no Electron imports here.
 */

export interface ShellOpener {
  openExternal(url: string): void;
}

/**
 * Validates and opens a URL in the external browser.
 * Only opens https:// URLs; ignores anything else silently.
 */
export function handleOpenExternal(shell: ShellOpener, url: unknown): void {
  if (typeof url === 'string' && url.startsWith('https://')) {
    shell.openExternal(url);
  }
}

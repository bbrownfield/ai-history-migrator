export { GoogleDrive } from './google.js';
export { OneDrive } from './onedrive.js';
export { DropboxDrive } from './dropbox.js';
export { TokenExpiredError } from './types.js';
export type { CloudDrive, OAuthToken, CloudFile, SyncResult } from './types.js';

import { GoogleDrive } from './google.js';
import { OneDrive } from './onedrive.js';
import { DropboxDrive } from './dropbox.js';
import type { CloudDrive, OAuthToken } from './types.js';

export function createDrive(
  provider: 'google' | 'onedrive' | 'dropbox',
  token: OAuthToken,
): CloudDrive {
  if (provider === 'google') {
    const d = new GoogleDrive();
    d.connect(token);
    return d;
  }
  if (provider === 'onedrive') {
    const d = new OneDrive();
    d.connect(token);
    return d;
  }
  if (provider === 'dropbox') {
    const d = new DropboxDrive();
    d.connect(token);
    return d;
  }
  throw new Error(`Provider ${provider} not yet implemented`);
}

import { register } from './registry';
import logoUrl from '../public/assets/claude.svg';

register({
  id: 'claude',
  name: 'Claude',
  logoUrl,
  exportUrl: 'https://claude.ai/settings',
});

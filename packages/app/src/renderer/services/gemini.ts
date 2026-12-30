import { register } from './registry';
import logoUrl from '../public/assets/gemini.svg';

register({
  id: 'gemini',
  name: 'Gemini',
  logoUrl,
  exportUrl: 'https://takeout.google.com',
});

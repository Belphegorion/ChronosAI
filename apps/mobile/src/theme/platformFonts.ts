import { Platform } from 'react-native';
import { getMonoFontFamily } from './tokens';

export const MONO_FONT_FAMILY = Platform.select({
  ios: getMonoFontFamily('ios'),
  android: getMonoFontFamily('android'),
  default: 'monospace',
});

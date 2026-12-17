// Small UI helpers shared across screens.
import { Platform, StatusBar } from 'react-native';

// Top padding that clears the status bar / notch on both platforms. On Android the real status-bar
// height is read at runtime (tall status bars, notches and punch-holes vary by device), instead of a
// hardcoded guess that the clock/icons overlapped on some phones.
export const TOP_INSET = Platform.OS === 'ios'
  ? 56
  : (StatusBar.currentHeight ?? 24) + 10;

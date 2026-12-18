import { requireNativeModule } from 'expo';

// Null in Expo Go / iOS / any build without the native module, so callers fall back to the SMS composer instead of
// crashing at import time. In a real Android build (EAS preview/production APK) this is the native module in
// ./android, which sends one plain SMS per recipient and reports whether the radio accepted it.
export type SmsSenderNative = {
  canSendSms(): boolean;
  send(to: string, body: string): Promise<{ status: 'sent' }>;
};

let native: SmsSenderNative | null = null;
try {
  native = requireNativeModule('SmsSender');
} catch {
  native = null;
}
export default native;

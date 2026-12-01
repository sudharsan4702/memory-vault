import * as Clipboard from 'expo-clipboard';

export { maskSensitiveValue } from './masking';

let clearTimer: ReturnType<typeof setTimeout> | null = null;
let copyNonce = 0;
let hasSensitiveClipboard = false;

export async function clearSensitiveClipboard(): Promise<void> {
  copyNonce += 1;
  if (clearTimer) {
    clearTimeout(clearTimer);
    clearTimer = null;
  }
  if (!hasSensitiveClipboard) return;
  hasSensitiveClipboard = false;
  try {
    await Clipboard.setStringAsync('');
  } catch {
    // Best-effort clipboard wipe
  }
}

export async function copyTextToClipboard(
  text: string,
  sensitive = false,
  autoClearSeconds = 0
): Promise<void> {
  const clean = text.trim();
  if (!clean) return;

  const currentNonce = ++copyNonce;
  if (clearTimer) {
    clearTimeout(clearTimer);
    clearTimer = null;
  }

  if (sensitive) {
    await Clipboard.setStringAsync(clean, {
      android: { isSensitive: true },
      ios: { localOnly: true },
    });
  } else {
    await Clipboard.setStringAsync(clean);
  }

  if (copyNonce !== currentNonce) return;
  hasSensitiveClipboard = sensitive;

  if (sensitive && autoClearSeconds > 0) {
    clearTimer = setTimeout(() => {
      if (copyNonce !== currentNonce) return;
      clearTimer = null;
      hasSensitiveClipboard = false;
      void Clipboard.setStringAsync('').catch(() => {});
    }, autoClearSeconds * 1000);
  }
}

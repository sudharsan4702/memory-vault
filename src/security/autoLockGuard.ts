/**
 * Ref-counted guard preventing background auto-lock while an expected in-app OS sheet
 * (biometric prompt, camera, photo/file picker, or native share/preview) temporarily
 * backgrounds or deactivates the app.
 */
let externalFlowDepth = 0;
let suppressUntilMs = 0;

export function isAutoLockSuppressed(): boolean {
  return externalFlowDepth > 0 || Date.now() < suppressUntilMs;
}

export async function runWithAutoLockSuppressed<T>(fn: () => Promise<T>): Promise<T> {
  externalFlowDepth += 1;
  try {
    return await fn();
  } finally {
    externalFlowDepth = Math.max(0, externalFlowDepth - 1);
    // Short grace window so AppState returning 'active' right as the OS sheet closes
    // does not race ahead of clearing externalFlowDepth.
    suppressUntilMs = Date.now() + 1200;
  }
}

import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';

import { normalizeExternalUrl } from '../domain/links';

export async function openExternalLink(
  rawUrl: string,
  options?: { preferExternalApp?: boolean }
): Promise<void> {
  const normalized = normalizeExternalUrl(rawUrl);
  if (!normalized) {
    throw new Error('This link is invalid or uses an unsupported scheme.');
  }

  const lower = normalized.toLowerCase();
  const isWeb = lower.startsWith('https://') || lower.startsWith('http://');

  if (isWeb && !options?.preferExternalApp) {
    await WebBrowser.openBrowserAsync(normalized);
    return;
  }
  const supported = await Linking.canOpenURL(normalized);
  if (!supported) {
    if (isWeb) {
      await WebBrowser.openBrowserAsync(normalized);
      return;
    }
    throw new Error('No app on this device can open this link.');
  }
  await Linking.openURL(normalized);
}

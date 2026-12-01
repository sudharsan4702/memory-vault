import { BlurView } from 'expo-blur';
import React from 'react';
import { StyleSheet, useColorScheme } from 'react-native';

import { ToastOverlay } from '@/state/ToastContext';
import { useVault } from '@/state/VaultContext';

/**
 * Renders both modal-level toast banners (otherwise hidden behind native Modal windows)
 * and the background privacy curtain blur inside any native `<Modal>`.
 */
export function ModalSecurityOverlay() {
  const { isPrivacyCurtainActive } = useVault();
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';

  return (
    <>
      <ToastOverlay inModal />
      {isPrivacyCurtainActive ? (
        <BlurView intensity={95} tint={scheme} style={StyleSheet.absoluteFill} />
      ) : null}
    </>
  );
}

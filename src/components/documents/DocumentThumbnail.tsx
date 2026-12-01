import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { StyleSheet, useColorScheme, View } from 'react-native';

import { Palette } from '@/constants/theme';
import { getPhysicalAssetById } from '@/db/repositories/documentRepo';
import type { PhysicalAsset } from '@/domain/types';
import {
  getCachedAssetMeta,
  getCachedAvatarUri,
  getDecryptedAvatarUri,
} from '@/services/fileService';
import { useVault } from '@/state/VaultContext';
import { getMimePresentation } from './documentHelpers';

interface DocumentThumbnailProps {
  assetId: string | null;
  asset?: PhysicalAsset | null;
  mimeType: string | null;
  restricted: boolean;
  size?: number;
}

export function DocumentThumbnail({
  assetId,
  asset: passedAsset = null,
  mimeType,
  restricted,
  size = 46,
}: DocumentThumbnailProps) {
  const { session } = useVault();
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const t = Palette[scheme];

  const isImage = Boolean(mimeType?.toLowerCase().startsWith('image/'));
  const cachedUri = assetId && isImage && !restricted ? getCachedAvatarUri(assetId) : null;
  const [resolved, setResolved] = useState<{ assetId: string; uri: string } | null>(null);

  useEffect(() => {
    if (!assetId || !isImage || restricted || !session || cachedUri) return;
    let active = true;
    (async () => {
      try {
        const asset =
          (passedAsset && passedAsset.id === assetId ? passedAsset : null) ??
          getCachedAssetMeta(assetId) ??
          (await getPhysicalAssetById(session.db, assetId));
        if (!asset || !active) return;
        const uri = await getDecryptedAvatarUri({ session, asset });
        if (active) setResolved({ assetId, uri });
      } catch {
        if (active) setResolved(null);
      }
    })();
    return () => {
      active = false;
    };
  }, [assetId, passedAsset, isImage, restricted, cachedUri, session]);

  const mime = getMimePresentation(mimeType);
  const thumbUri = cachedUri ?? (resolved && resolved.assetId === assetId ? resolved.uri : null);
  const normalizedMime = mimeType?.toLowerCase() ?? '';
  const badgeColors = restricted
    ? { bg: t.warningSoft, fg: t.warning }
    : normalizedMime.includes('pdf')
      ? { bg: scheme === 'dark' ? '#3B1520' : '#FFE4E6', fg: '#F43F5E' }
      : normalizedMime.includes('word') || normalizedMime.includes('document') || normalizedMime.includes('text')
        ? { bg: scheme === 'dark' ? '#162742' : '#E0F2FE', fg: '#3B82F6' }
        : { bg: t.accentSoft, fg: t.accentText };

  if (thumbUri && isImage && !restricted && assetId) {
    return (
      <View style={[styles.wrap, { width: size, height: size, borderRadius: 10 }]}>
        <Image
          source={{ uri: thumbUri }}
          cachePolicy="none"
          style={{ width: size, height: size, borderRadius: 10 }}
          contentFit="cover"
        />
      </View>
    );
  }

  return (
    <View
      style={[
        styles.iconBox,
        {
          width: size,
          height: size,
          borderRadius: 10,
          backgroundColor: badgeColors.bg,
        },
      ]}>
      <Ionicons
        name={mime.icon}
        size={Math.round(size * 0.48)}
        color={badgeColors.fg}
      />
      {restricted ? (
        <View style={[styles.lockDot, { backgroundColor: t.warning }]}>
          <Ionicons name="lock-closed" size={9} color="#FFFFFF" />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    overflow: 'hidden',
  },
  iconBox: {
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  lockDot: {
    position: 'absolute',
    right: -3,
    bottom: -3,
    width: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

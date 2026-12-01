import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { getInitials, getMonogramTone } from '@/constants/theme';
import { getPhysicalAssetById } from '@/db/repositories/documentRepo';
import type { PhysicalAsset } from '@/domain/types';
import {
  getCachedAssetMeta,
  getCachedAvatarUri,
  getDecryptedAvatarUri,
} from '@/services/fileService';
import { useVault } from '@/state/VaultContext';

interface PersonAvatarProps {
  name: string;
  avatarAssetId: string | null;
  asset?: PhysicalAsset | null;
  size?: number;
}

export function PersonAvatar({
  name,
  avatarAssetId,
  asset: passedAsset = null,
  size = 48,
}: PersonAvatarProps) {
  const { session } = useVault();
  const cachedUri = avatarAssetId ? getCachedAvatarUri(avatarAssetId) : null;
  const [resolved, setResolved] = useState<{ assetId: string; uri: string } | null>(null);

  useEffect(() => {
    let active = true;
    if (!avatarAssetId || !session || cachedUri) {
      return;
    }
    (async () => {
      try {
        const asset =
          (passedAsset && passedAsset.id === avatarAssetId ? passedAsset : null) ??
          getCachedAssetMeta(avatarAssetId) ??
          (await getPhysicalAssetById(session.db, avatarAssetId));
        if (!asset || !active) return;
        const nextUri = await getDecryptedAvatarUri({ session, asset });
        if (active) setResolved({ assetId: avatarAssetId, uri: nextUri });
      } catch {
        if (active) setResolved(null);
      }
    })();
    return () => {
      active = false;
    };
  }, [avatarAssetId, passedAsset, cachedUri, session]);

  const radius = size / 2;
  const uri = cachedUri ?? (resolved && resolved.assetId === avatarAssetId ? resolved.uri : null);
  if (uri && avatarAssetId) {
    return (
      <Image
        source={{ uri }}
        cachePolicy="none"
        style={{ width: size, height: size, borderRadius: radius }}
        contentFit="cover"
      />
    );
  }

  return (
    <View
      style={[
        styles.monogram,
        {
          width: size,
          height: size,
          borderRadius: radius,
          backgroundColor: getMonogramTone(name),
        },
      ]}>
      <Text style={[styles.initials, { fontSize: Math.max(12, Math.round(size * 0.36)) }]}>
        {getInitials(name)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  monogram: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  initials: {
    color: '#FFFFFF',
    fontWeight: '700',
    letterSpacing: 0.4,
  },
});

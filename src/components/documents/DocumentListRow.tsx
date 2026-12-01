import Ionicons from '@expo/vector-icons/Ionicons';
import React from 'react';
import { Pressable, StyleSheet, Text, useColorScheme, View } from 'react-native';

import { Palette, TabularNums } from '@/constants/theme';
import type { DocumentSummary } from '@/db/repositories/documentRepo';
import { DocumentThumbnail } from './DocumentThumbnail';
import { formatBytes, getMimePresentation } from './documentHelpers';

interface DocumentListRowProps {
  item: DocumentSummary;
  isFirst?: boolean;
  isLast?: boolean;
  onPress: () => void;
}

export function DocumentListRow({ item, isFirst = true, isLast = true, onPress }: DocumentListRowProps) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const t = Palette[scheme];

  const {
    document,
    primaryAssetId,
    primaryMimeType,
    primaryByteSize,
    fileCount,
    categories,
    tags,
    people,
  } = item;
  const mime = getMimePresentation(primaryMimeType);
  const isRestricted = document.sensitivity === 'restricted';

  const metaParts: string[] = [];
  if (people.length > 0) {
    metaParts.push(
      people.length === 1 ? people[0].displayName : `${people[0].displayName} +${people.length - 1}`
    );
  }
  if (fileCount > 1) metaParts.push(`${fileCount} copies`);
  else if (primaryByteSize > 0) metaParts.push(formatBytes(primaryByteSize));
  if (document.documentDateDisplay) metaParts.push(document.documentDateDisplay);
  if (tags.length > 0) metaParts.push(`#${tags[0].name}`);
  const primaryCat = categories[0]?.name ?? null;

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        {
          backgroundColor: t.surface,
          borderColor: t.border,
          borderTopWidth: isFirst ? StyleSheet.hairlineWidth : 0,
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderTopLeftRadius: isFirst ? 12 : 0,
          borderTopRightRadius: isFirst ? 12 : 0,
          borderBottomLeftRadius: isLast ? 12 : 0,
          borderBottomRightRadius: isLast ? 12 : 0,
          opacity: pressed ? 0.7 : 1,
        },
      ]}>
      <DocumentThumbnail
        assetId={primaryAssetId}
        asset={item.primaryAsset}
        mimeType={primaryMimeType}
        restricted={isRestricted}
        size={42}
      />

      <View style={styles.body}>
        <Text numberOfLines={1} style={[styles.title, { color: t.text }]}>
          {document.title}
        </Text>
        <Text numberOfLines={1} style={[styles.meta, TabularNums, { color: t.textSecondary }]}>
          {metaParts.join(' · ') || mime.typeLabel}
        </Text>
      </View>

      {primaryCat ? (
        <View style={[styles.catBadge, { backgroundColor: t.accentSoft }]}>
          <Text numberOfLines={1} style={[styles.catBadgeText, { color: t.accentText }]}>
            {primaryCat}
          </Text>
        </View>
      ) : null}

      <Ionicons name="chevron-forward" size={15} color={t.textMuted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderRightWidth: StyleSheet.hairlineWidth,
  },
  body: { flex: 1, gap: 2 },
  title: { fontSize: 14.5, fontWeight: '600' },
  meta: { fontSize: 12 },
  catBadge: {
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
    maxWidth: 96,
  },
  catBadgeText: { fontSize: 11, fontWeight: '600' },
});

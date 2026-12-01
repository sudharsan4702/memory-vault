import Ionicons from '@expo/vector-icons/Ionicons';
import React from 'react';
import { Pressable, StyleSheet, Text, useColorScheme, View } from 'react-native';

import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { Palette } from '@/constants/theme';
import { triggerLightHaptic } from '@/utils/haptics';

export type QuickAddActionKey =
  | 'person'
  | 'document'
  | 'event'
  | 'organization'
  | 'place'
  | 'bundle'
  | 'relationship'
  | 'saved'
  | 'camera'
  | 'file'
  | 'settings';

interface QuickAddSheetProps {
  visible: boolean;
  onClose: () => void;
  onSelect: (action: QuickAddActionKey) => void;
}

const GRID_ITEMS: {
  key: QuickAddActionKey;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  tint: string;
}[] = [
  { key: 'person', label: 'Person', icon: 'person-outline', tint: '#7C5CFF' },
  { key: 'document', label: 'Document', icon: 'document-text-outline', tint: '#60A5FA' },
  { key: 'event', label: 'Event', icon: 'calendar-outline', tint: '#A78BFA' },
  { key: 'organization', label: 'Organization', icon: 'business-outline', tint: '#818CF8' },
  { key: 'place', label: 'Place', icon: 'location-outline', tint: '#34D399' },
  { key: 'bundle', label: 'Bundle', icon: 'layers-outline', tint: '#C084FC' },
  { key: 'relationship', label: 'Connect', icon: 'link-outline', tint: '#F472B6' },
  { key: 'file', label: 'Batch Import', icon: 'attach-outline', tint: '#38BDF8' },
  { key: 'settings', label: 'Security', icon: 'shield-checkmark-outline', tint: '#FBBF24' },
];

export function QuickAddSheet({ visible, onClose, onSelect }: QuickAddSheetProps) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const t = Palette[scheme];

  if (!visible) return null;

  const fire = (action: QuickAddActionKey) => {
    triggerLightHaptic();
    onClose();
    onSelect(action);
  };

  return (
    <BottomSheetModal visible onClose={onClose}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: t.text }]}>Add to Memory Vault</Text>
        <Pressable
          onPress={onClose}
          hitSlop={8}
          style={[styles.closeBtn, { backgroundColor: t.surfaceMuted }]}>
          <Ionicons name="close" size={16} color={t.textSecondary} />
        </Pressable>
      </View>

      <View style={styles.grid}>
        {GRID_ITEMS.map((item) => (
          <Pressable
            key={item.key}
            onPress={() => fire(item.key)}
            style={({ pressed }) => [
              styles.tile,
              {
                backgroundColor: t.surfaceMuted,
                borderColor: t.border,
                opacity: pressed ? 0.72 : 1,
              },
            ]}>
            <View style={[styles.tileIcon, { backgroundColor: `${item.tint}1F` }]}>
              <Ionicons name={item.icon} size={20} color={item.tint} />
            </View>
            <Text numberOfLines={1} style={[styles.tileLabel, { color: t.text }]}>
              {item.label}
            </Text>
          </Pressable>
        ))}
      </View>

      <View style={styles.quickSection}>
        <View style={styles.quickHeader}>
          <Ionicons name="flash" size={13} color={t.warning} />
          <Text style={[styles.quickTitle, { color: t.textSecondary }]}>Quick Capture</Text>
        </View>
        <View style={styles.quickRow}>
          <Pressable
            onPress={() => fire('camera')}
            style={({ pressed }) => [
              styles.quickCard,
              {
                backgroundColor: t.surfaceMuted,
                borderColor: t.border,
                opacity: pressed ? 0.72 : 1,
              },
            ]}>
            <Ionicons name="camera-outline" size={17} color={t.accentText} />
            <Text numberOfLines={1} style={[styles.quickLabel, { color: t.text }]}>
              Take Photo
            </Text>
            <Ionicons name="chevron-forward" size={14} color={t.textMuted} />
          </Pressable>
          <Pressable
            onPress={() => fire('document')}
            style={({ pressed }) => [
              styles.quickCard,
              {
                backgroundColor: t.surfaceMuted,
                borderColor: t.border,
                opacity: pressed ? 0.72 : 1,
              },
            ]}>
            <Ionicons name="folder-open-outline" size={17} color={t.accentText} />
            <Text numberOfLines={1} style={[styles.quickLabel, { color: t.text }]}>
              Browse File
            </Text>
            <Ionicons name="chevron-forward" size={14} color={t.textMuted} />
          </Pressable>
        </View>
        <Pressable
          onPress={() => fire('saved')}
          style={({ pressed }) => [
            styles.quickCard,
            {
              backgroundColor: t.surfaceMuted,
              borderColor: t.border,
              opacity: pressed ? 0.72 : 1,
            },
          ]}>
          <Ionicons name="bookmarks-outline" size={17} color={t.accentText} />
          <Text numberOfLines={1} style={[styles.quickLabel, { color: t.text }]}>
            Favorites & Links
          </Text>
          <Ionicons name="chevron-forward" size={14} color={t.textMuted} />
        </Pressable>
      </View>
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 2,
  },
  title: { fontSize: 17, fontWeight: '700', letterSpacing: -0.2 },
  closeBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  tile: {
    width: '31.5%',
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 12,
    paddingHorizontal: 6,
    alignItems: 'center',
    gap: 6,
  },
  tileIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileLabel: { fontSize: 12, fontWeight: '600' },
  quickSection: { gap: 8, marginTop: 2 },
  quickHeader: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  quickTitle: { fontSize: 12, fontWeight: '600' },
  quickRow: { flexDirection: 'row', gap: 8 },
  quickCard: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 11,
    paddingVertical: 11,
  },
  quickLabel: { flex: 1, fontSize: 12.5, fontWeight: '600' },
});

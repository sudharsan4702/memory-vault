import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, useColorScheme, View } from 'react-native';

import { Palette, TabularNums } from '@/constants/theme';
import { buildPersonRecordFolders, type RecordFolder } from '@/domain/recordFolders';
import type { Category, DocumentRecord, TransitiveDocumentLink } from '@/domain/types';
import { triggerLightHaptic } from '@/utils/haptics';

const FOLDERS_PREVIEW_CAP = 5;
const FOLDER_ITEMS_CAP = 15;

function getFolderIcon(folder: RecordFolder): keyof typeof Ionicons.glyphMap {
  if (folder.kind === 'events') return 'calendar-outline';
  if (folder.kind === 'uncategorized') return 'folder-open-outline';
  const name = folder.name.toLowerCase();
  if (name.includes('id') || name.includes('identity') || name.includes('legal') || name.includes('passport')) {
    return 'id-card-outline';
  }
  if (name.includes('med') || name.includes('health') || name.includes('doctor')) {
    return 'medkit-outline';
  }
  if (name.includes('edu') || name.includes('school') || name.includes('college') || name.includes('cert')) {
    return 'school-outline';
  }
  if (name.includes('work') || name.includes('fin') || name.includes('bank') || name.includes('tax') || name.includes('bill')) {
    return 'briefcase-outline';
  }
  if (name.includes('travel') || name.includes('ticket') || name.includes('trip')) {
    return 'airplane-outline';
  }
  if (name.includes('photo') || name.includes('image') || name.includes('album')) {
    return 'images-outline';
  }
  if (name.includes('home') || name.includes('property') || name.includes('house')) {
    return 'home-outline';
  }
  return 'folder-outline';
}

interface PersonRecordsSectionProps {
  directDocs: DocumentRecord[];
  viaEventDocs: TransitiveDocumentLink[];
  categoriesByDocId?: Record<string, Category[]>;
  onImportNewDoc: () => void;
  onLinkExistingDoc: () => void;
}

export function PersonRecordsSection({
  directDocs,
  viaEventDocs,
  categoriesByDocId = {},
  onImportNewDoc,
  onLinkExistingDoc,
}: PersonRecordsSectionProps) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const t = Palette[scheme];

  const [selectedFolderKey, setSelectedFolderKey] = useState<string | null>(null);
  const [showAllFolders, setShowAllFolders] = useState(false);
  const [showAllFolderItems, setShowAllFolderItems] = useState(false);

  const folders = useMemo(
    () => buildPersonRecordFolders(directDocs, viaEventDocs, categoriesByDocId),
    [directDocs, viaEventDocs, categoriesByDocId]
  );

  const activeFolder = useMemo(() => {
    if (!selectedFolderKey) return null;
    if (selectedFolderKey === '__all__') {
      return {
        key: '__all__',
        name: 'All Files',
        kind: 'category' as const,
        count: directDocs.length + viaEventDocs.length,
        directDocs,
        viaEventDocs,
      };
    }
    return folders.find((f) => f.key === selectedFolderKey) ?? null;
  }, [selectedFolderKey, folders, directDocs, viaEventDocs]);

  const canCollapseFolders = folders.length > FOLDERS_PREVIEW_CAP + 1;
  const visibleFolders =
    showAllFolders || !canCollapseFolders ? folders : folders.slice(0, FOLDERS_PREVIEW_CAP);

  const openFolder = (key: string) => {
    triggerLightHaptic();
    setShowAllFolderItems(false);
    setSelectedFolderKey(key);
  };

  const renderDirectRow = (doc: DocumentRecord, hasBottomBorder: boolean) => (
    <Pressable
      key={doc.id}
      onPress={() => router.push(`/document/${doc.id}`)}
      style={[
        styles.docRow,
        hasBottomBorder && {
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: t.border,
        },
      ]}>
      <Ionicons
        name={doc.sensitivity === 'restricted' ? 'lock-closed-outline' : 'document-text-outline'}
        size={17}
        color={doc.sensitivity === 'restricted' ? t.warning : t.accentText}
      />
      <View style={{ flex: 1, gap: 1 }}>
        <Text numberOfLines={1} style={[styles.docTitle, { color: t.text }]}>
          {doc.title}
        </Text>
        {doc.documentDateDisplay ? (
          <Text style={{ color: t.textSecondary, fontSize: 12 }}>{doc.documentDateDisplay}</Text>
        ) : null}
      </View>
      <Ionicons name="chevron-forward" size={16} color={t.textMuted} />
    </Pressable>
  );

  const renderViaEventRow = (link: TransitiveDocumentLink, hasBottomBorder: boolean) => (
    <View
      key={`${link.viaEventId}:${link.document.id}`}
      style={[
        styles.docRow,
        hasBottomBorder && {
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: t.border,
        },
      ]}>
      <Pressable
        onPress={() => router.push(`/event/${link.viaEventId}`)}
        hitSlop={6}
        style={[styles.eventIconBtn, { backgroundColor: t.successSoft }]}>
        <Ionicons name="calendar-outline" size={16} color={t.success} />
      </Pressable>
      <Pressable
        onPress={() => router.push(`/document/${link.document.id}`)}
        style={{ flex: 1, gap: 1 }}>
        <Text numberOfLines={1} style={[styles.docTitle, { color: t.text }]}>
          {link.document.title}
        </Text>
        <Text numberOfLines={1} style={{ color: t.textSecondary, fontSize: 12 }}>
          {link.viaEventTitle}
          {link.viaEventDateDisplay ? ` · ${link.viaEventDateDisplay}` : ''}
        </Text>
      </Pressable>
      <Ionicons name="chevron-forward" size={16} color={t.textMuted} />
    </View>
  );

  const totalCount = directDocs.length + viaEventDocs.length;

  return (
    <View style={styles.wrapper}>
      <View style={styles.actionRow}>
        <Pressable onPress={onImportNewDoc} style={[styles.actionBtn, { backgroundColor: t.accent }]}>
          <Ionicons name="add" size={16} color="#FFFFFF" />
          <Text style={styles.primaryText}>Import File</Text>
        </Pressable>
        <Pressable
          onPress={onLinkExistingDoc}
          style={[
            styles.actionBtn,
            { backgroundColor: t.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border },
          ]}>
          <Ionicons name="link-outline" size={15} color={t.text} />
          <Text style={[styles.secondaryText, { color: t.text }]}>Link Existing</Text>
        </Pressable>
      </View>

      {totalCount === 0 ? (
        <View style={styles.emptyBox}>
          <Text style={{ color: t.textSecondary, fontSize: 13 }}>No linked files</Text>
        </View>
      ) : activeFolder ? (
        <View style={styles.groupBlock}>
          <View style={styles.breadcrumbRow}>
            <Pressable
              onPress={() => {
                triggerLightHaptic();
                setSelectedFolderKey(null);
              }}
              style={[styles.backPill, { backgroundColor: t.accentSoft }]}>
              <Ionicons name="chevron-back" size={13} color={t.accentText} />
              <Text style={{ color: t.accentText, fontSize: 12, fontWeight: '700' }}>Folders</Text>
            </Pressable>
            <Text numberOfLines={1} style={[styles.folderTitleText, { color: t.text }]}>
              {activeFolder.name}
            </Text>
            <Text style={[{ color: t.textSecondary, fontSize: 12, fontWeight: '600' }, TabularNums]}>
              {activeFolder.count}
            </Text>
          </View>

          <View style={[styles.groupCard, { backgroundColor: t.surface, borderColor: t.border }]}>
            {(() => {
              const combinedRows = [
                ...activeFolder.directDocs.map((doc) => ({ kind: 'direct' as const, doc })),
                ...activeFolder.viaEventDocs.map((link) => ({ kind: 'event' as const, link })),
              ];
              const canCollapseItems = combinedRows.length > FOLDER_ITEMS_CAP + 2;
              const visibleRows =
                showAllFolderItems || !canCollapseItems
                  ? combinedRows
                  : combinedRows.slice(0, FOLDER_ITEMS_CAP);

              return (
                <>
                  {visibleRows.map((entry, idx) => {
                    const hasBorder = idx < visibleRows.length - 1 || canCollapseItems;
                    return entry.kind === 'direct'
                      ? renderDirectRow(entry.doc, hasBorder)
                      : renderViaEventRow(entry.link, hasBorder);
                  })}
                  {canCollapseItems ? (
                    <Pressable
                      onPress={() => setShowAllFolderItems((v) => !v)}
                      style={styles.showMoreRow}>
                      <Text style={{ color: t.accentText, fontSize: 12.5, fontWeight: '600' }}>
                        {showAllFolderItems ? 'Show less' : `Show all (${combinedRows.length})`}
                      </Text>
                    </Pressable>
                  ) : null}
                </>
              );
            })()}
          </View>
        </View>
      ) : (
        <View style={styles.groupBlock}>
          <View style={styles.sectionHeaderRow}>
            <Text style={[styles.sectionHeader, { color: t.textSecondary }]}>FOLDERS</Text>
            {folders.length > 1 ? (
              <Pressable onPress={() => openFolder('__all__')}>
                <Text style={{ color: t.accentText, fontSize: 12, fontWeight: '600' }}>
                  All Files ({totalCount})
                </Text>
              </Pressable>
            ) : null}
          </View>

          <View style={[styles.groupCard, { backgroundColor: t.surface, borderColor: t.border }]}>
            {visibleFolders.map((folder, idx) => {
              const hasBottomBorder = idx < visibleFolders.length - 1 || canCollapseFolders;
              const iconBg =
                folder.kind === 'events' ? t.successSoft : t.accentSoft;
              const iconColor =
                folder.kind === 'events' ? t.success : t.accentText;
              return (
                <Pressable
                  key={folder.key}
                  onPress={() => openFolder(folder.key)}
                  style={[
                    styles.docRow,
                    hasBottomBorder && {
                      borderBottomWidth: StyleSheet.hairlineWidth,
                      borderBottomColor: t.border,
                    },
                  ]}>
                  <View style={[styles.folderIconWrap, { backgroundColor: iconBg }]}>
                    <Ionicons name={getFolderIcon(folder)} size={16} color={iconColor} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={1} style={[styles.docTitle, { color: t.text }]}>
                      {folder.name}
                    </Text>
                  </View>
                  <View style={[styles.countPill, { backgroundColor: t.surfaceMuted }]}>
                    <Text
                      style={[
                        { color: t.textSecondary, fontSize: 12, fontWeight: '600' },
                        TabularNums,
                      ]}>
                      {folder.count}
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={t.textMuted} />
                </Pressable>
              );
            })}
            {canCollapseFolders ? (
              <Pressable
                onPress={() => setShowAllFolders((v) => !v)}
                style={styles.showMoreRow}>
                <Text style={{ color: t.accentText, fontSize: 12.5, fontWeight: '600' }}>
                  {showAllFolders ? 'Show less' : `Show all folders (${folders.length})`}
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { gap: 10 },
  actionRow: { flexDirection: 'row', gap: 8 },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    borderRadius: 10,
    paddingVertical: 9,
  },
  primaryText: { color: '#FFFFFF', fontSize: 13.5, fontWeight: '600' },
  secondaryText: { fontSize: 13.5, fontWeight: '600' },
  groupBlock: { gap: 6 },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  sectionHeader: { fontSize: 11, fontWeight: '700', letterSpacing: 0.6 },
  breadcrumbRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 2,
  },
  backPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  folderTitleText: { flex: 1, fontSize: 13.5, fontWeight: '700' },
  groupCard: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  docRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  folderIconWrap: {
    width: 30,
    height: 30,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  eventIconBtn: {
    width: 30,
    height: 30,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  docTitle: { fontSize: 14.5, fontWeight: '600' },
  countPill: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  showMoreRow: { paddingVertical: 10, alignItems: 'center' },
  emptyBox: { alignItems: 'center', paddingVertical: 28 },
});

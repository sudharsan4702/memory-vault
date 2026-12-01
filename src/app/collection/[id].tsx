import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useColorScheme,
  View,
} from 'react-native';

import { DocumentThumbnail } from '@/components/documents/DocumentThumbnail';
import { ImagePreviewModal } from '@/components/documents/ImagePreviewModal';
import { formatBytes, formatFileRoleLabel } from '@/components/documents/documentHelpers';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { LoadingState, NotFoundState } from '@/components/ui/LoadingState';
import { Palette, TabularNums } from '@/constants/theme';
import { goBackSafely } from '@/utils/navigation';
import {
  addDocumentToCollection,
  deleteCollection,
  getCollectionDetail,
  removeDocumentFromCollection,
  updateCollection,
  type CollectionDetailItem,
} from '@/db/repositories/collectionAndAssociationRepo';
import { getDocumentDetail, listDocuments } from '@/db/repositories/documentRepo';
import type { Collection, DocumentFile, DocumentRecord } from '@/domain/types';
import {
  deletePreviewFileUri,
  materializeImageForInAppPreview,
  previewDocumentFile,
  shareDocumentFile,
} from '@/services/fileService';
import { useToast } from '@/state/ToastContext';
import { useActiveSession, useVault } from '@/state/VaultContext';
import { triggerSuccessHaptic } from '@/utils/haptics';

export default function CollectionDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const session = useActiveSession();
  const { dataRevision, notifyDataChanged } = useVault();
  const { showToast } = useToast();
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const t = Palette[scheme];

  const [loadedId, setLoadedId] = useState<string | null>(null);
  const [collection, setCollection] = useState<Collection | null>(null);
  const [items, setItems] = useState<CollectionDetailItem[]>([]);
  const [allDocs, setAllDocs] = useState<DocumentRecord[]>([]);
  const [addModal, setAddModal] = useState(false);
  const [docSearch, setDocSearch] = useState('');

  const [pinTargetDocId, setPinTargetDocId] = useState<string | null>(null);
  const [pinChoices, setPinChoices] = useState<DocumentFile[]>([]);

  const [editModal, setEditModal] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [inAppImage, setInAppImage] = useState<{
    uri: string;
    entry: CollectionDetailItem;
  } | null>(null);

  useEffect(() => {
    if (!id) return;
    let active = true;
    (async () => {
      const [detail, docs] = await Promise.all([
        getCollectionDetail(session.db, id),
        listDocuments(session.db),
      ]);
      if (!active) return;
      setCollection(detail?.collection ?? null);
      setItems(detail?.items ?? []);
      setAllDocs(docs);
      if (detail?.collection) {
        setEditName(detail.collection.name);
        setEditDesc(detail.collection.description ?? '');
      }
      setLoadedId(id);
    })();
    return () => {
      active = false;
    };
  }, [id, session.db, dataRevision]);

  const loaded = Boolean(id && loadedId === id);

  const existingDocIds = useMemo(() => new Set(items.map((i) => i.document.id)), [items]);
  const availableDocs = useMemo(() => {
    const q = docSearch.trim().toLowerCase();
    return allDocs.filter(
      (d) => !existingDocIds.has(d.id) && (!q || d.title.toLowerCase().includes(q))
    );
  }, [allDocs, existingDocIds, docSearch]);

  if (!loaded) {
    return <LoadingState label="Loading collection…" />;
  }

  if (!collection) {
    return <NotFoundState label="Collection not found." />;
  }

  const openPinSelector = async (documentId: string) => {
    const detail = await getDocumentDetail(session.db, documentId);
    if (!detail) return;
    setPinChoices(detail.files);
    setPinTargetDocId(documentId);
  };

  const openPreview = async (entry: CollectionDetailItem) => {
    const rf = entry.resolvedFile;
    if (!rf) return;
    try {
      const asset = {
        id: rf.assetId,
        sha256: rf.sha256,
        byteSize: rf.byteSize,
        mimeType: rf.mimeType,
        storageRelPath: rf.storageRelPath,
        createdAt: rf.addedAt,
      };
      if (rf.mimeType.toLowerCase().startsWith('image/')) {
        const uri = await materializeImageForInAppPreview({
          session,
          asset,
          filename: rf.originalFilename,
          title: entry.document.title,
          sensitivity: entry.document.sensitivity,
        });
        setInAppImage({ uri, entry });
        return;
      }
      await previewDocumentFile({
        session,
        asset,
        filename: rf.originalFilename,
        title: entry.document.title,
        sensitivity: entry.document.sensitivity,
      });
    } catch (err) {
      Alert.alert('Preview Failed', err instanceof Error ? err.message : 'Unable to preview file');
    }
  };

  const handleShareEntry = (entry: CollectionDetailItem) => {
    const rf = entry.resolvedFile;
    if (!rf) return;
    const proceed = async () => {
      try {
        await shareDocumentFile({
          session,
          asset: {
            id: rf.assetId,
            sha256: rf.sha256,
            byteSize: rf.byteSize,
            mimeType: rf.mimeType,
            storageRelPath: rf.storageRelPath,
            createdAt: rf.addedAt,
          },
          filename: rf.originalFilename,
          title: entry.document.title,
          sensitivity: entry.document.sensitivity,
        });
      } catch (err) {
        Alert.alert(
          'Share Failed',
          err instanceof Error ? err.message : 'Unable to share file'
        );
      }
    };
    if (entry.document.sensitivity === 'restricted') {
      Alert.alert(
        'Export Restricted Record?',
        'This record is marked Restricted. Exporting sends a decrypted copy outside Memory Vault.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Authenticate & Share', onPress: () => void proceed() },
        ]
      );
    } else {
      void proceed();
    }
  };

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: t.background }]}
      contentContainerStyle={styles.content}>
      <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[styles.title, { color: t.text }]}>{collection.name}</Text>
            {collection.description ? (
              <Text style={{ color: t.textSecondary, fontSize: 13 }}>{collection.description}</Text>
            ) : null}
          </View>
          <Pressable
            onPress={() => {
              setEditName(collection.name);
              setEditDesc(collection.description ?? '');
              setEditModal(true);
            }}
            hitSlop={6}
            style={[styles.editBtn, { backgroundColor: t.surfaceMuted }]}>
            <Ionicons name="create-outline" size={16} color={t.text} />
          </Pressable>
        </View>
        <Pressable
          onPress={() => {
            setDocSearch('');
            setAddModal(true);
          }}
          style={[styles.primaryBtn, { backgroundColor: t.accent }]}>
          <Text style={styles.primaryBtnText}>Add Existing File</Text>
        </Pressable>
      </View>

      {items.length === 0 ? (
        <Text style={{ color: t.textMuted, textAlign: 'center', marginTop: 24 }}>
          No files in this bundle yet.
        </Text>
      ) : (
        items.map((entry) => (
          <View
            key={entry.item.id}
            style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
            <Pressable
              onPress={() => router.push(`/document/${entry.document.id}`)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <DocumentThumbnail
                assetId={entry.resolvedFile?.assetId ?? null}
                mimeType={entry.resolvedFile?.mimeType ?? null}
                restricted={entry.document.sensitivity === 'restricted'}
                size={38}
              />
              <View style={{ flex: 1, gap: 1 }}>
                <Text numberOfLines={1} style={[styles.docTitle, { color: t.text }]}>
                  {entry.document.title}
                </Text>
                {entry.resolvedFile ? (
                  <Text numberOfLines={1} style={[{ color: t.textSecondary, fontSize: 12 }, TabularNums]}>
                    {entry.resolvedFile.originalFilename} · {formatFileRoleLabel(entry.resolvedFile.role)} ·{' '}
                    {formatBytes(entry.resolvedFile.byteSize)}
                    {entry.item.pinnedDocumentFileId ? ' (Pinned)' : ''}
                  </Text>
                ) : null}
              </View>
              <Ionicons name="chevron-forward" size={15} color={t.textMuted} />
            </Pressable>
            <View style={styles.actions}>
              {entry.resolvedFile ? (
                <Pressable
                  onPress={() => void openPreview(entry)}
                  style={[styles.smallBtn, { backgroundColor: t.accentSoft }]}>
                  <Text style={{ color: t.accentText, fontSize: 12, fontWeight: '600' }}>
                    Preview
                  </Text>
                </Pressable>
              ) : null}
              <Pressable
                onPress={() => void openPinSelector(entry.document.id)}
                style={[styles.smallBtn, { backgroundColor: t.surfaceMuted }]}>
                <Text style={{ color: t.text, fontSize: 12, fontWeight: '600' }}>
                  Version
                </Text>
              </Pressable>
              {entry.resolvedFile ? (
                <Pressable
                  onPress={() => handleShareEntry(entry)}
                  style={[styles.smallBtn, { backgroundColor: t.accentSoft }]}>
                  <Text style={{ color: t.accentText, fontSize: 12, fontWeight: '600' }}>
                    Share
                  </Text>
                </Pressable>
              ) : null}
              <Pressable
                onPress={async () => {
                  await removeDocumentFromCollection(
                    session.db,
                    collection.id,
                    entry.document.id
                  );
                  showToast('Removed from collection');
                  notifyDataChanged();
                }}
                style={[styles.smallBtn, { backgroundColor: t.dangerSoft }]}>
                <Text style={{ color: t.danger, fontSize: 12, fontWeight: '600' }}>Remove</Text>
              </Pressable>
            </View>
          </View>
        ))
      )}

      <Pressable
        onPress={() => {
          Alert.alert(
            `Delete "${collection.name}" Collection?`,
            'This removes the collection grouping only. Every document inside stays untouched in your vault.',
            [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Delete Collection',
                style: 'destructive',
                onPress: async () => {
                  await deleteCollection(session.db, collection.id);
                  notifyDataChanged();
                  goBackSafely();
                },
              },
            ]
          );
        }}
        style={[styles.dangerBtn, { borderColor: t.border }]}>
        <Text style={{ color: t.danger, fontWeight: '600', fontSize: 13 }}>
          Delete Collection (Keeps Documents)
        </Text>
      </Pressable>

      <BottomSheetModal visible={addModal} onClose={() => setAddModal(false)}>
        <Text style={[styles.docTitle, { color: t.text }]}>Add Document to Collection</Text>
        <TextInput
          value={docSearch}
          onChangeText={setDocSearch}
          placeholder="Search documents…"
          placeholderTextColor={t.textMuted}
          style={[
            styles.input,
            { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted },
          ]}
        />
        <ScrollView style={{ maxHeight: 300 }}>
          {availableDocs.length === 0 ? (
            <Text style={{ color: t.textMuted, paddingVertical: 12 }}>
              No matching documents left to add.
            </Text>
          ) : (
            availableDocs.map((d) => (
              <Pressable
                key={d.id}
                onPress={async () => {
                  await addDocumentToCollection(session.db, {
                    collectionId: collection.id,
                    documentId: d.id,
                  });
                  setAddModal(false);
                  triggerSuccessHaptic();
                  showToast(`Added "${d.title}"`, 'success');
                  notifyDataChanged();
                }}
                style={[styles.pickRow, { borderBottomColor: t.border }]}>
                <Ionicons name="document-outline" size={18} color={t.accent} />
                <Text style={{ color: t.text, fontWeight: '500', flex: 1 }}>{d.title}</Text>
              </Pressable>
            ))
          )}
        </ScrollView>
        <Pressable
          onPress={() => setAddModal(false)}
          style={[styles.closeBtn, { backgroundColor: t.surfaceMuted }]}>
          <Text style={{ color: t.text, fontWeight: '600' }}>Cancel</Text>
        </Pressable>
      </BottomSheetModal>

      <BottomSheetModal visible={Boolean(pinTargetDocId)} onClose={() => setPinTargetDocId(null)}>
        <Text style={[styles.docTitle, { color: t.text }]}>
          Choose File Copy for This Collection
        </Text>
        <ScrollView style={{ maxHeight: 280 }}>
          {pinChoices.map((choice) => (
            <Pressable
              key={choice.id}
              onPress={async () => {
                if (!pinTargetDocId) return;
                await addDocumentToCollection(session.db, {
                  collectionId: collection.id,
                  documentId: pinTargetDocId,
                  pinnedDocumentFileId: choice.id,
                });
                setPinTargetDocId(null);
                triggerSuccessHaptic();
                showToast('Pinned file copy', 'success');
                notifyDataChanged();
              }}
              style={[styles.pickRow, { borderBottomColor: t.border }]}>
              <Text style={{ color: t.text, fontWeight: '600', flex: 1 }}>
                {choice.originalFilename} ({formatFileRoleLabel(choice.role)})
                {choice.label ? ` — ${choice.label}` : ''}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
        <Pressable
          onPress={() => setPinTargetDocId(null)}
          style={[styles.closeBtn, { backgroundColor: t.surfaceMuted }]}>
          <Text style={{ color: t.text, fontWeight: '600' }}>Cancel</Text>
        </Pressable>
      </BottomSheetModal>

      <BottomSheetModal visible={editModal} onClose={() => setEditModal(false)}>
        <Text style={[styles.docTitle, { color: t.text }]}>Edit Collection</Text>
        <TextInput
          value={editName}
          onChangeText={setEditName}
          placeholder="Name *"
          placeholderTextColor={t.textMuted}
          style={[styles.input, { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted }]}
        />
        <TextInput
          value={editDesc}
          onChangeText={setEditDesc}
          placeholder="Purpose or description (optional)"
          placeholderTextColor={t.textMuted}
          style={[styles.input, { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted }]}
        />
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Pressable
            onPress={() => setEditModal(false)}
            style={[styles.closeBtn, { flex: 1, backgroundColor: t.surfaceMuted }]}>
            <Text style={{ color: t.text, fontWeight: '600' }}>Cancel</Text>
          </Pressable>
          <Pressable
            onPress={async () => {
              if (!editName.trim()) {
                showToast('Name cannot be empty', 'warning');
                return;
              }
              await updateCollection(session.db, collection.id, {
                name: editName.trim(),
                description: editDesc.trim() || null,
              });
              setEditModal(false);
              triggerSuccessHaptic();
              notifyDataChanged();
              showToast('Collection updated', 'success');
            }}
            style={[styles.closeBtn, { flex: 1, backgroundColor: t.accent }]}>
            <Text style={{ color: '#FFFFFF', fontWeight: '600' }}>Save</Text>
          </Pressable>
        </View>
      </BottomSheetModal>

      {inAppImage ? (
        <ImagePreviewModal
          uri={inAppImage.uri}
          title={inAppImage.entry.document.title}
          onClose={() => {
            const stale = inAppImage.uri;
            setInAppImage(null);
            deletePreviewFileUri(stale);
          }}
          onShare={() => {
            const target = inAppImage.entry;
            const stale = inAppImage.uri;
            setInAppImage(null);
            deletePreviewFileUri(stale);
            setTimeout(() => handleShareEntry(target), 260);
          }}
        />
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 14, gap: 10, paddingBottom: 36 },
  card: { borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, padding: 14, gap: 6 },
  editBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 19, fontWeight: '700' },
  docTitle: { fontSize: 15, fontWeight: '600' },
  primaryBtn: { borderRadius: 9, paddingVertical: 10, alignItems: 'center', marginTop: 4 },
  primaryBtnText: { color: '#FFFFFF', fontWeight: '600', fontSize: 13.5 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  smallBtn: { borderRadius: 7, paddingHorizontal: 10, paddingVertical: 6 },
  dangerBtn: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
    marginTop: 8,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    padding: 18,
  },
  modalCard: { borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, padding: 16, gap: 10 },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 9,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
  },
  pickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  closeBtn: { borderRadius: 9, paddingVertical: 10, alignItems: 'center' },
});

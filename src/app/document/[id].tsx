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
import {
  FILE_ROLE_OPTIONS,
  formatBytes,
  formatFileRoleLabel,
} from '@/components/documents/documentHelpers';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { FuzzyDateInput } from '@/components/ui/FuzzyDateInput';
import { LoadingState, NotFoundState } from '@/components/ui/LoadingState';
import { Palette, TabularNums } from '@/constants/theme';
import { goBackSafely } from '@/utils/navigation';
import {
  addDocumentToCollection,
  createAssociation,
  listAssociationsForSource,
  listCollections,
  listCollectionsForDocument,
  removeAssociation,
  removeDocumentFromCollection,
} from '@/db/repositories/collectionAndAssociationRepo';
import {
  createCategory,
  createTag,
  deleteDocumentPermanently,
  getDocumentDetail,
  listCategories,
  listTags,
  removeDocumentFile,
  setDocumentCategories,
  setDocumentTags,
  setPrimaryDocumentFile,
  updateDocument,
  type DocumentDetail,
} from '@/db/repositories/documentRepo';
import { listEvents, listOrganizations, listPlaces } from '@/db/repositories/eventOrgPlaceRepo';
import { listPeople } from '@/db/repositories/peopleRepo';
import type {
  Association,
  Category,
  Collection,
  DocumentFileRole,
  EventRecord,
  Organization,
  Person,
  Place,
  Tag,
} from '@/domain/types';
import { deleteEncryptedBlobFromDisk } from '@/security/assetStorage';
import {
  attachAdditionalFileToDocument,
  deletePreviewFileUri,
  evictSessionAvatarCache,
  materializeImageForInAppPreview,
  pickDocumentFromDevice,
  pickImageFromGallery,
  previewDocumentFile,
  shareDocumentFile,
  type PickedLocalFile,
} from '@/services/fileService';
import { useToast } from '@/state/ToastContext';
import { useActiveSession, useVault } from '@/state/VaultContext';

export default function DocumentDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const session = useActiveSession();
  const { dataRevision, notifyDataChanged } = useVault();
  const { showToast } = useToast();
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const t = Palette[scheme];

  const [loadedId, setLoadedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<DocumentDetail | null>(null);
  const [allCats, setAllCats] = useState<Category[]>([]);
  const [allTags, setAllTags] = useState<Tag[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [docCollections, setDocCollections] = useState<Collection[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [orgs, setOrgs] = useState<Organization[]>([]);
  const [places, setPlaces] = useState<Place[]>([]);
  const [associations, setAssociations] = useState<Association[]>([]);

  const [editModal, setEditModal] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editDesc, setEditDesc] = useState('');

  const [pickedExtra, setPickedExtra] = useState<PickedLocalFile | null>(null);
  const [extraRole, setExtraRole] = useState<DocumentFileRole>('compact_copy');
  const [extraLabel, setExtraLabel] = useState('');

  const [linkModal, setLinkModal] = useState<
    'person' | 'event' | 'collection' | 'org_place' | null
  >(null);
  const [linkQuery, setLinkQuery] = useState('');

  const [newCatText, setNewCatText] = useState('');
  const [addingCat, setAddingCat] = useState(false);
  const [newTagText, setNewTagText] = useState('');
  const [addingTag, setAddingTag] = useState(false);

  const [inAppImage, setInAppImage] = useState<{
    uri: string;
    fileItem: DocumentDetail['files'][number];
  } | null>(null);

  useEffect(() => {
    if (!id) return;
    let active = true;
    (async () => {
      const [d, cats, tgs, cols, docCols, ppl, evs, orgList, placeList, assocs] =
        await Promise.all([
          getDocumentDetail(session.db, id),
          listCategories(session.db),
          listTags(session.db),
          listCollections(session.db),
          listCollectionsForDocument(session.db, id),
          listPeople(session.db),
          listEvents(session.db),
          listOrganizations(session.db),
          listPlaces(session.db),
          listAssociationsForSource(session.db, 'document', id),
        ]);
      if (!active) return;
      setDetail(d);
      setAllCats(cats);
      setAllTags(tgs);
      setCollections(cols);
      setDocCollections(docCols);
      setPeople(ppl);
      setEvents(evs);
      setOrgs(orgList);
      setPlaces(placeList);
      setAssociations(assocs);
      if (d) {
        setEditTitle(d.document.title);
        setEditDate(d.document.documentDateDisplay ?? '');
        setEditDesc(d.document.description ?? '');
      }
      setLoadedId(id);
    })();
    return () => {
      active = false;
    };
  }, [id, session.db, dataRevision]);

  const loaded = Boolean(id && loadedId === id);

  const peopleMap = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);
  const eventsMap = useMemo(() => new Map(events.map((e) => [e.id, e])), [events]);
  const orgsMap = useMemo(() => new Map(orgs.map((o) => [o.id, o])), [orgs]);
  const placesMap = useMemo(() => new Map(places.map((pl) => [pl.id, pl])), [places]);

  if (!loaded) {
    return <LoadingState label="Loading document…" />;
  }

  if (!detail) {
    return <NotFoundState label="Document not found." />;
  }

  const { document, files, categories, tags } = detail;
  const activeCatIds = new Set(categories.map((c) => c.id));
  const activeTagIds = new Set(tags.map((tg) => tg.id));
  const linkedPersonIds = new Set(
    associations.filter((a) => a.targetType === 'person').map((a) => a.targetId)
  );
  const linkedEventIds = new Set(
    associations.filter((a) => a.targetType === 'event').map((a) => a.targetId)
  );
  const linkedOrgIds = new Set(
    associations.filter((a) => a.targetType === 'organization').map((a) => a.targetId)
  );
  const linkedPlaceIds = new Set(
    associations.filter((a) => a.targetType === 'place').map((a) => a.targetId)
  );
  const linkedCollectionIds = new Set(docCollections.map((c) => c.id));

  const closeEditModal = () => {
    setEditTitle(document.title);
    setEditDate(document.documentDateDisplay ?? '');
    setEditDesc(document.description ?? '');
    setEditModal(false);
  };

  const closePickedExtra = () => {
    setPickedExtra(null);
    setExtraRole('compact_copy');
    setExtraLabel('');
  };

  const handleOpenFile = async (fileItem: DocumentDetail['files'][number]) => {
    try {
      if (fileItem.asset.mimeType.toLowerCase().startsWith('image/')) {
        const uri = await materializeImageForInAppPreview({
          session,
          asset: fileItem.asset,
          filename: fileItem.originalFilename,
          title: document.title,
          sensitivity: document.sensitivity,
        });
        setInAppImage({ uri, fileItem });
        return;
      }
      await previewDocumentFile({
        session,
        asset: fileItem.asset,
        filename: fileItem.originalFilename,
        title: document.title,
        sensitivity: document.sensitivity,
      });
    } catch (err) {
      Alert.alert('Preview Error', err instanceof Error ? err.message : 'Unable to preview file');
    }
  };

  const handleShare = (fileItem: DocumentDetail['files'][number]) => {
    const proceed = async () => {
      try {
        await shareDocumentFile({
          session,
          asset: fileItem.asset,
          filename: fileItem.originalFilename,
          title: document.title,
          sensitivity: document.sensitivity,
        });
      } catch (err) {
        Alert.alert('Share Error', err instanceof Error ? err.message : 'Unable to share file');
      }
    };

    if (document.sensitivity === 'restricted') {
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

  const handlePickExtraFile = async (picker: () => Promise<PickedLocalFile | null>) => {
    try {
      const picked = await picker();
      if (!picked) return;
      setPickedExtra(picked);
    } catch (err) {
      Alert.alert('Import Error', err instanceof Error ? err.message : 'Unable to pick file');
    }
  };

  const handleSaveExtraFile = async () => {
    if (!pickedExtra) return;
    try {
      await attachAdditionalFileToDocument({
        session,
        documentId: document.id,
        file: pickedExtra,
        role: extraRole,
        label: extraLabel.trim() || null,
      });
      setPickedExtra(null);
      setExtraLabel('');
      notifyDataChanged();
      showToast('File copy attached', 'success');
    } catch (err) {
      Alert.alert('Attach Failed', err instanceof Error ? err.message : 'Unable to attach file');
    }
  };

  const handleSaveMetadata = async () => {
    if (!editTitle.trim()) {
      showToast('Title cannot be empty', 'warning');
      return;
    }
    try {
      await updateDocument(session.db, document.id, {
        title: editTitle.trim(),
        documentDateDisplay: editDate.trim() || null,
        description: editDesc.trim() || null,
      });
      setEditModal(false);
      notifyDataChanged();
      showToast('Document updated', 'success');
    } catch (err) {
      Alert.alert('Save Error', err instanceof Error ? err.message : 'Unable to update document');
    }
  };

  const handleDeleteDocument = () => {
    Alert.alert(
      `Permanently Delete "${document.title}"?`,
      'This removes the logical document and all its attached copies. Unreferenced encrypted files will be securely purged from disk.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete Permanently',
          style: 'destructive',
          onPress: async () => {
            try {
              for (const f of detail.files) {
                evictSessionAvatarCache(f.assetId);
              }
              const orphaned = await deleteDocumentPermanently(session.db, document.id);
              for (const asset of orphaned) {
                deleteEncryptedBlobFromDisk(asset);
              }
              notifyDataChanged();
              goBackSafely();
            } catch (err) {
              Alert.alert('Delete Failed', err instanceof Error ? err.message : 'Unable to delete document');
            }
          },
        },
      ]
    );
  };

  const q = linkQuery.trim().toLowerCase();

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: t.background }]}
      contentContainerStyle={styles.content}>
      {/* Document Header */}
      <View style={[styles.groupCard, { backgroundColor: t.surface, borderColor: t.border }]}>
        <View style={styles.headerBlock}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[styles.title, { color: t.text }]}>{document.title}</Text>
            {document.documentDateDisplay ? (
              <Text style={[TabularNums, { color: t.textSecondary, fontSize: 12.5 }]}>
                {document.documentDateDisplay}
              </Text>
            ) : null}
          </View>
          <Pressable
            onPress={() => setEditModal(true)}
            hitSlop={6}
            style={[styles.iconPill, { backgroundColor: t.surfaceMuted }]}>
            <Ionicons name="create-outline" size={17} color={t.text} />
          </Pressable>
        </View>
        {document.description ? (
          <Text style={{ color: t.textSecondary, fontSize: 13, lineHeight: 18, paddingHorizontal: 14, paddingBottom: 10 }}>
            {document.description}
          </Text>
        ) : null}
        <Pressable
          onPress={async () => {
            try {
              const next = document.sensitivity === 'restricted' ? 'standard' : 'restricted';
              await updateDocument(session.db, document.id, { sensitivity: next });
              if (next === 'restricted') {
                for (const f of detail.files) {
                  evictSessionAvatarCache(f.assetId);
                }
              }
              notifyDataChanged();
              showToast(
                next === 'restricted' ? 'Marked as Restricted' : 'Set to Standard privacy',
                'success'
              );
            } catch (err) {
              Alert.alert('Update Failed', err instanceof Error ? err.message : 'Unable to update sensitivity');
            }
          }}
          style={[styles.lockRow, { borderTopColor: t.border }]}>
          <Ionicons
            name={document.sensitivity === 'restricted' ? 'lock-closed' : 'lock-open-outline'}
            size={15}
            color={document.sensitivity === 'restricted' ? t.warning : t.textSecondary}
          />
          <Text
            style={{
              flex: 1,
              color: document.sensitivity === 'restricted' ? t.warning : t.textSecondary,
              fontSize: 13,
              fontWeight: '600',
            }}>
            {document.sensitivity === 'restricted' ? 'Restricted' : 'Standard privacy'}
          </Text>
          <Text style={{ color: t.textMuted, fontSize: 12 }}>
            {document.sensitivity === 'restricted' ? 'Auth required' : 'Tap to lock'}
          </Text>
        </Pressable>
      </View>

      {/* File Copies */}
      <View style={styles.sectionHeaderRow}>
        <Text style={[styles.sectionHeader, TabularNums, { color: t.textSecondary }]}>
          FILES ({files.length})
        </Text>
        <View style={{ flexDirection: 'row', gap: 14 }}>
          <Pressable onPress={() => void handlePickExtraFile(pickImageFromGallery)}>
            <Text style={{ color: t.accentText, fontSize: 12, fontWeight: '600' }}>+ Photo</Text>
          </Pressable>
          <Pressable onPress={() => void handlePickExtraFile(pickDocumentFromDevice)}>
            <Text style={{ color: t.accentText, fontSize: 12, fontWeight: '600' }}>+ File</Text>
          </Pressable>
        </View>
      </View>
      <View style={[styles.groupCard, { backgroundColor: t.surface, borderColor: t.border }]}>
        {files.map((f, idx) => (
          <View
            key={f.id}
            style={[
              styles.fileRow,
              idx < files.length - 1 && {
                borderBottomWidth: StyleSheet.hairlineWidth,
                borderBottomColor: t.border,
              },
            ]}>
            <Pressable
              onPress={() => void handleOpenFile(f)}
              style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <DocumentThumbnail
                assetId={f.assetId}
                mimeType={f.asset.mimeType}
                restricted={document.sensitivity === 'restricted'}
                size={38}
              />
              <View style={{ flex: 1, gap: 1 }}>
                <Text numberOfLines={1} style={[styles.fileName, { color: t.text }]}>
                  {f.originalFilename}
                </Text>
                <Text numberOfLines={1} style={[TabularNums, { color: t.textSecondary, fontSize: 12 }]}>
                  {[
                    f.isPrimary ? 'Default' : null,
                    formatFileRoleLabel(f.role),
                    f.label,
                    formatBytes(f.asset.byteSize),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              </View>
            </Pressable>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              {!f.isPrimary ? (
                <Pressable
                  onPress={async () => {
                    await setPrimaryDocumentFile(session.db, document.id, f.id);
                    notifyDataChanged();
                    showToast('Set as default');
                  }}
                  hitSlop={6}
                  style={[styles.miniIcon, { backgroundColor: t.surfaceMuted }]}>
                  <Ionicons name="star-outline" size={14} color={t.textSecondary} />
                </Pressable>
              ) : null}
              <Pressable
                onPress={() => handleShare(f)}
                hitSlop={6}
                style={[styles.miniIcon, { backgroundColor: t.accentSoft }]}>
                <Ionicons name="share-outline" size={15} color={t.accentText} />
              </Pressable>
              {files.length > 1 ? (
                <Pressable
                  onPress={async () => {
                    try {
                      evictSessionAvatarCache(f.assetId);
                      const orphaned = await removeDocumentFile(session.db, f.id);
                      if (orphaned) deleteEncryptedBlobFromDisk(orphaned);
                      notifyDataChanged();
                      showToast('Removed copy');
                    } catch (err) {
                      Alert.alert(
                        'Remove Failed',
                        err instanceof Error ? err.message : 'Unable to remove file copy'
                      );
                    }
                  }}
                  hitSlop={6}
                  style={[styles.miniIcon, { backgroundColor: t.dangerSoft }]}>
                  <Ionicons name="trash-outline" size={14} color={t.danger} />
                </Pressable>
              ) : null}
            </View>
          </View>
        ))}
      </View>

      {/* Categories & Tags */}
      <Text style={[styles.sectionHeader, { color: t.textSecondary }]}>ORGANIZATION</Text>
      <View style={[styles.groupCard, { backgroundColor: t.surface, borderColor: t.border }]}>
        <View style={{ padding: 12, gap: 10 }}>
          <View style={styles.rowBetween}>
            <Text style={{ color: t.textSecondary, fontSize: 12, fontWeight: '600' }}>Folders</Text>
            <Pressable onPress={() => setAddingCat((v) => !v)}>
              <Text style={{ color: t.accentText, fontSize: 12, fontWeight: '600' }}>
                {addingCat ? 'Done' : '+ Folder'}
              </Text>
            </Pressable>
          </View>
          {addingCat ? (
            <View style={styles.inlineAdd}>
              <TextInput
                value={newCatText}
                onChangeText={setNewCatText}
                placeholder="New folder…"
                placeholderTextColor={t.textMuted}
                style={[
                  styles.input,
                  { flex: 1, color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted },
                ]}
              />
              <Pressable
                onPress={async () => {
                  if (!newCatText.trim()) return;
                  const created = await createCategory(session.db, newCatText.trim());
                  const next = [...categories.map((x) => x.id), created.id];
                  await setDocumentCategories(session.db, document.id, next);
                  setNewCatText('');
                  setAddingCat(false);
                  notifyDataChanged();
                  showToast(`Added folder "${created.name}"`, 'success');
                }}
                style={[styles.inlineAddBtn, { backgroundColor: t.accent }]}>
                <Text style={{ color: '#FFFFFF', fontWeight: '600', fontSize: 13 }}>Add</Text>
              </Pressable>
            </View>
          ) : null}
          <View style={styles.chipWrap}>
            {allCats.map((cat) => {
              const active = activeCatIds.has(cat.id);
              return (
                <Pressable
                  key={cat.id}
                  onPress={async () => {
                    const next = active
                      ? categories.filter((c) => c.id !== cat.id).map((c) => c.id)
                      : [...categories.map((c) => c.id), cat.id];
                    await setDocumentCategories(session.db, document.id, next);
                    notifyDataChanged();
                  }}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: active ? t.accent : t.surfaceMuted,
                    },
                  ]}>
                  <Text style={{ color: active ? '#FFFFFF' : t.text, fontSize: 12, fontWeight: '600' }}>
                    {cat.name}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={[styles.divider, { backgroundColor: t.border }]} />

          <View style={styles.rowBetween}>
            <Text style={{ color: t.textSecondary, fontSize: 12, fontWeight: '600' }}>Tags</Text>
            <Pressable onPress={() => setAddingTag((v) => !v)}>
              <Text style={{ color: t.accentText, fontSize: 12, fontWeight: '600' }}>
                {addingTag ? 'Done' : '+ Tag'}
              </Text>
            </Pressable>
          </View>
          {addingTag ? (
            <View style={styles.inlineAdd}>
              <TextInput
                value={newTagText}
                onChangeText={setNewTagText}
                placeholder="New tag…"
                placeholderTextColor={t.textMuted}
                style={[
                  styles.input,
                  { flex: 1, color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted },
                ]}
              />
              <Pressable
                onPress={async () => {
                  if (!newTagText.trim()) return;
                  const created = await createTag(session.db, newTagText.trim());
                  const next = [...tags.map((x) => x.id), created.id];
                  await setDocumentTags(session.db, document.id, next);
                  setNewTagText('');
                  setAddingTag(false);
                  notifyDataChanged();
                  showToast(`Added #${created.name}`, 'success');
                }}
                style={[styles.inlineAddBtn, { backgroundColor: t.success }]}>
                <Text style={{ color: t.onSuccess, fontWeight: '600', fontSize: 13 }}>Add</Text>
              </Pressable>
            </View>
          ) : null}
          <View style={styles.chipWrap}>
            {allTags.map((tg) => {
              const active = activeTagIds.has(tg.id);
              return (
                <Pressable
                  key={tg.id}
                  onPress={async () => {
                    const next = active
                      ? tags.filter((x) => x.id !== tg.id).map((x) => x.id)
                      : [...tags.map((x) => x.id), tg.id];
                    await setDocumentTags(session.db, document.id, next);
                    notifyDataChanged();
                  }}
                  style={[styles.chip, { backgroundColor: active ? t.success : t.surfaceMuted }]}>
                  <Text style={{ color: active ? t.onSuccess : t.text, fontSize: 12, fontWeight: '600' }}>
                    #{tg.name}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>

      {/* Links */}
      <View style={styles.sectionHeaderRow}>
        <Text style={[styles.sectionHeader, { color: t.textSecondary }]}>LINKED TO</Text>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Pressable
            onPress={() => {
              setLinkQuery('');
              setLinkModal('person');
            }}>
            <Text style={{ color: t.accentText, fontSize: 12, fontWeight: '600' }}>+ Person</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              setLinkQuery('');
              setLinkModal('event');
            }}>
            <Text style={{ color: t.accentText, fontSize: 12, fontWeight: '600' }}>+ Event</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              setLinkQuery('');
              setLinkModal('collection');
            }}>
            <Text style={{ color: t.accentText, fontSize: 12, fontWeight: '600' }}>+ Bundle</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              setLinkQuery('');
              setLinkModal('org_place');
            }}>
            <Text style={{ color: t.accentText, fontSize: 12, fontWeight: '600' }}>+ Org/Place</Text>
          </Pressable>
        </View>
      </View>
      <View style={[styles.groupCard, { backgroundColor: t.surface, borderColor: t.border }]}>
        {associations.length === 0 && docCollections.length === 0 ? (
          <Text style={{ color: t.textMuted, fontSize: 13, padding: 12 }}>No links</Text>
        ) : (
          <>
            {docCollections.map((col, idx) => (
              <View
                key={`col:${col.id}`}
                style={[
                  styles.assocRow,
                  (idx < docCollections.length - 1 || associations.length > 0) && {
                    borderBottomWidth: StyleSheet.hairlineWidth,
                    borderBottomColor: t.border,
                  },
                ]}>
                <Pressable
                  onPress={() => router.push(`/collection/${col.id}`)}
                  style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Ionicons name="albums-outline" size={15} color={t.accentText} />
                  <Text style={{ color: t.text, fontWeight: '600', fontSize: 14 }}>
                    {col.name}
                  </Text>
                </Pressable>
                <Pressable
                  onPress={async () => {
                    await removeDocumentFromCollection(session.db, col.id, document.id);
                    notifyDataChanged();
                    showToast(`Removed from ${col.name}`);
                  }}
                  hitSlop={8}>
                  <Ionicons name="close-circle-outline" size={18} color={t.textMuted} />
                </Pressable>
              </View>
            ))}
            {associations.map((a, idx) => {
              const fallbackLabel =
                a.targetType === 'person'
                  ? 'Linked person'
                  : a.targetType === 'event'
                    ? 'Linked event'
                    : a.targetType === 'organization'
                      ? 'Linked organization'
                      : a.targetType === 'place'
                        ? 'Linked place'
                        : 'Linked record';
              const label =
                a.targetType === 'person'
                  ? peopleMap.get(a.targetId)?.displayName
                  : a.targetType === 'event'
                    ? eventsMap.get(a.targetId)?.title
                    : a.targetType === 'organization'
                      ? orgsMap.get(a.targetId)?.name
                      : a.targetType === 'place'
                        ? placesMap.get(a.targetId)?.name
                        : undefined;
              const iconName: keyof typeof Ionicons.glyphMap =
                a.targetType === 'person'
                  ? 'person-outline'
                  : a.targetType === 'event'
                    ? 'calendar-outline'
                    : a.targetType === 'organization'
                      ? 'business-outline'
                      : 'location-outline';
              return (
                <View
                  key={a.id}
                  style={[
                    styles.assocRow,
                    idx < associations.length - 1 && {
                      borderBottomWidth: StyleSheet.hairlineWidth,
                      borderBottomColor: t.border,
                    },
                  ]}>
                  <Pressable
                    onPress={() => {
                      if (a.targetType === 'person') router.push(`/person/${a.targetId}`);
                      else if (a.targetType === 'event') router.push(`/event/${a.targetId}`);
                      else if (a.targetType === 'organization' || a.targetType === 'place') {
                        router.push({
                          pathname: '/explore/orgs-places',
                          params: {
                            tab: a.targetType === 'place' ? 'places' : 'organizations',
                            selectedId: a.targetId,
                            nonce: String(Date.now()),
                          },
                        });
                      }
                    }}
                    style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Ionicons name={iconName} size={15} color={t.accentText} />
                    <Text style={{ color: t.text, fontWeight: '600', fontSize: 14 }}>
                      {label ?? fallbackLabel}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={async () => {
                      await removeAssociation(session.db, a.id);
                      notifyDataChanged();
                      showToast('Unlinked');
                    }}
                    hitSlop={8}>
                    <Ionicons name="close-circle-outline" size={18} color={t.textMuted} />
                  </Pressable>
                </View>
              );
            })}
          </>
        )}
      </View>

      <Pressable onPress={handleDeleteDocument} style={[styles.dangerBtn, { borderColor: t.border }]}>
        <Text style={{ color: t.danger, fontWeight: '600', fontSize: 13 }}>Delete Document</Text>
      </Pressable>

      <BottomSheetModal visible={editModal} onClose={closeEditModal}>
        <Text style={[styles.sectionTitle, { color: t.text }]}>Edit Document Info</Text>
        <TextInput
          value={editTitle}
          onChangeText={setEditTitle}
          placeholder="Title *"
          placeholderTextColor={t.textMuted}
          style={[
            styles.input,
            { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted },
          ]}
        />
        <FuzzyDateInput
          value={editDate}
          onChangeText={setEditDate}
          placeholder="Date (e.g. 2018-05-10 or May 2018)"
        />
        <TextInput
          value={editDesc}
          onChangeText={setEditDesc}
          placeholder="Notes or description (optional)"
          placeholderTextColor={t.textMuted}
          multiline
          style={[
            styles.input,
            { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted, minHeight: 74 },
          ]}
        />
        <View style={styles.modalActions}>
          <Pressable
            onPress={closeEditModal}
            style={[styles.modalBtn, { backgroundColor: t.surfaceMuted }]}>
            <Text style={{ color: t.text, fontWeight: '600' }}>Cancel</Text>
          </Pressable>
          <Pressable
            onPress={() => void handleSaveMetadata()}
            style={[styles.modalBtn, { backgroundColor: t.accent }]}>
            <Text style={{ color: '#FFFFFF', fontWeight: '600' }}>Save</Text>
          </Pressable>
        </View>
      </BottomSheetModal>

      <BottomSheetModal visible={Boolean(pickedExtra)} onClose={closePickedExtra}>
        <Text style={[styles.sectionTitle, { color: t.text }]}>Attach Another Copy</Text>
        <Text style={{ color: t.textSecondary, fontSize: 12 }}>{pickedExtra?.name}</Text>
        <View style={styles.chipWrap}>
          {FILE_ROLE_OPTIONS.map((opt) => (
            <Pressable
              key={opt.value}
              onPress={() => setExtraRole(opt.value)}
              style={[
                styles.chip,
                { backgroundColor: extraRole === opt.value ? t.accent : t.surfaceMuted },
              ]}>
              <Text
                style={{
                  color: extraRole === opt.value ? '#FFFFFF' : t.text,
                  fontSize: 12,
                  fontWeight: '600',
                }}>
                {opt.label}
              </Text>
            </Pressable>
          ))}
        </View>
        <TextInput
          value={extraLabel}
          onChangeText={setExtraLabel}
          placeholder="Note (e.g. 700 KB portal upload, Back side)"
          placeholderTextColor={t.textMuted}
          style={[
            styles.input,
            { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted },
          ]}
        />
        <View style={styles.modalActions}>
          <Pressable
            onPress={closePickedExtra}
            style={[styles.modalBtn, { backgroundColor: t.surfaceMuted }]}>
            <Text style={{ color: t.text, fontWeight: '600' }}>Cancel</Text>
          </Pressable>
          <Pressable
            onPress={() => void handleSaveExtraFile()}
            style={[styles.modalBtn, { backgroundColor: t.accent }]}>
            <Text style={{ color: '#FFFFFF', fontWeight: '600' }}>Attach</Text>
          </Pressable>
        </View>
      </BottomSheetModal>

      <BottomSheetModal visible={Boolean(linkModal)} onClose={() => setLinkModal(null)}>
        <Text style={[styles.sectionTitle, { color: t.text }]}>
          {linkModal === 'person'
            ? 'Link to Person'
            : linkModal === 'event'
              ? 'Link to Event'
              : linkModal === 'org_place'
                ? 'Link Organization or Place'
                : 'Add to Collection'}
        </Text>
        <TextInput
          value={linkQuery}
          onChangeText={setLinkQuery}
          placeholder="Search…"
          placeholderTextColor={t.textMuted}
          style={[
            styles.input,
            { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted },
          ]}
        />
        <ScrollView style={{ maxHeight: 260 }}>
          {linkModal === 'person' ? (
            (() => {
              const list = people.filter(
                (p) => !linkedPersonIds.has(p.id) && (!q || p.displayName.toLowerCase().includes(q))
              );
              if (list.length === 0) {
                return (
                  <Text style={{ color: t.textMuted, fontSize: 13, paddingVertical: 14, textAlign: 'center' }}>
                    No matching people to link
                  </Text>
                );
              }
              return list.map((p) => (
                <Pressable
                  key={p.id}
                  onPress={async () => {
                    await createAssociation(session.db, {
                      sourceType: 'document',
                      sourceId: document.id,
                      targetType: 'person',
                      targetId: p.id,
                    });
                    setLinkModal(null);
                    notifyDataChanged();
                    showToast(`Linked to ${p.displayName}`, 'success');
                  }}
                  style={[styles.pickRow, { borderBottomColor: t.border }]}>
                  <Text style={{ color: t.text, fontWeight: '500' }}>{p.displayName}</Text>
                </Pressable>
              ));
            })()
          ) : linkModal === 'event' ? (
            (() => {
              const list = events.filter(
                (e) => !linkedEventIds.has(e.id) && (!q || e.title.toLowerCase().includes(q))
              );
              if (list.length === 0) {
                return (
                  <Text style={{ color: t.textMuted, fontSize: 13, paddingVertical: 14, textAlign: 'center' }}>
                    No matching events to link
                  </Text>
                );
              }
              return list.map((e) => (
                <Pressable
                  key={e.id}
                  onPress={async () => {
                    await createAssociation(session.db, {
                      sourceType: 'document',
                      sourceId: document.id,
                      targetType: 'event',
                      targetId: e.id,
                    });
                    setLinkModal(null);
                    notifyDataChanged();
                    showToast(`Linked to ${e.title}`, 'success');
                  }}
                  style={[styles.pickRow, { borderBottomColor: t.border }]}>
                  <Text style={{ color: t.text, fontWeight: '500' }}>{e.title}</Text>
                </Pressable>
              ));
            })()
          ) : linkModal === 'org_place' ? (
            (() => {
              const list = [
                ...orgs
                  .filter((o) => !linkedOrgIds.has(o.id) && (!q || o.name.toLowerCase().includes(q)))
                  .map((o) => ({
                    kind: 'organization' as const,
                    id: o.id,
                    name: o.name,
                    sub: o.orgType ?? 'Org',
                  })),
                ...places
                  .filter((pl) => !linkedPlaceIds.has(pl.id) && (!q || pl.name.toLowerCase().includes(q)))
                  .map((pl) => ({
                    kind: 'place' as const,
                    id: pl.id,
                    name: pl.name,
                    sub: pl.addressText || 'Place',
                  })),
              ];
              if (list.length === 0) {
                return (
                  <Text style={{ color: t.textMuted, fontSize: 13, paddingVertical: 14, textAlign: 'center' }}>
                    No matching organizations or places
                  </Text>
                );
              }
              return list.map((item) => (
                <Pressable
                  key={`${item.kind}:${item.id}`}
                  onPress={async () => {
                    await createAssociation(session.db, {
                      sourceType: 'document',
                      sourceId: document.id,
                      targetType: item.kind,
                      targetId: item.id,
                    });
                    setLinkModal(null);
                    notifyDataChanged();
                    showToast(`Linked to ${item.name}`, 'success');
                  }}
                  style={[styles.pickRow, { borderBottomColor: t.border, flexDirection: 'row', alignItems: 'center', gap: 10 }]}>
                  <Ionicons
                    name={item.kind === 'organization' ? 'business-outline' : 'location-outline'}
                    size={16}
                    color={t.accentText}
                  />
                  <Text style={{ color: t.text, fontWeight: '500', flex: 1 }}>{item.name}</Text>
                  <Text style={{ color: t.textSecondary, fontSize: 11.5 }}>{item.sub}</Text>
                </Pressable>
              ));
            })()
          ) : (
            (() => {
              const list = collections.filter(
                (c) => !linkedCollectionIds.has(c.id) && (!q || c.name.toLowerCase().includes(q))
              );
              if (list.length === 0) {
                return (
                  <Text style={{ color: t.textMuted, fontSize: 13, paddingVertical: 14, textAlign: 'center' }}>
                    No matching collections
                  </Text>
                );
              }
              return list.map((c) => (
                <Pressable
                  key={c.id}
                  onPress={async () => {
                    await addDocumentToCollection(session.db, {
                      collectionId: c.id,
                      documentId: document.id,
                    });
                    setLinkModal(null);
                    notifyDataChanged();
                    showToast(`Added to ${c.name}`, 'success');
                  }}
                  style={[styles.pickRow, { borderBottomColor: t.border }]}>
                  <Text style={{ color: t.text, fontWeight: '500' }}>{c.name}</Text>
                </Pressable>
              ));
            })()
          )}
        </ScrollView>
      </BottomSheetModal>

      {inAppImage ? (
        <ImagePreviewModal
          uri={inAppImage.uri}
          title={document.title}
          onClose={() => {
            const staleUri = inAppImage.uri;
            setInAppImage(null);
            deletePreviewFileUri(staleUri);
          }}
          onShare={() => {
            const target = inAppImage.fileItem;
            const staleUri = inAppImage.uri;
            setInAppImage(null);
            deletePreviewFileUri(staleUri);
            setTimeout(() => handleShare(target), 260);
          }}
        />
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 16, gap: 10, paddingBottom: 40 },
  groupCard: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  headerBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  lockRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 4,
    marginTop: 6,
  },
  sectionHeader: { fontSize: 11, fontWeight: '700', letterSpacing: 0.6 },
  divider: { height: StyleSheet.hairlineWidth },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  title: { fontSize: 18, fontWeight: '700' },
  iconPill: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: { fontSize: 16, fontWeight: '700' },
  fileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  fileName: { fontSize: 14, fontWeight: '600' },
  miniIcon: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { borderRadius: 999, paddingHorizontal: 11, paddingVertical: 6 },
  inlineAdd: { flexDirection: 'row', gap: 8 },
  inlineAddBtn: { borderRadius: 10, paddingHorizontal: 14, justifyContent: 'center' },
  assocRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  dangerBtn: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 10,
  },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  pickRow: {
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  modalActions: { flexDirection: 'row', gap: 10, marginTop: 4 },
  modalBtn: { flex: 1, paddingVertical: 11, borderRadius: 10, alignItems: 'center' },
});

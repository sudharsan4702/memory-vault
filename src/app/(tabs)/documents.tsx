import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useColorScheme,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PersonAvatar } from '@/components/PersonAvatar';
import { BatchImportModal } from '@/components/documents/BatchImportModal';
import { DocumentImportModal } from '@/components/documents/DocumentImportModal';
import { DocumentListRow } from '@/components/documents/DocumentListRow';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { Palette, TabularNums } from '@/constants/theme';
import {
  addDocumentToCollection,
  createCollection,
  listCollectionSummaries,
  type CollectionSummary,
} from '@/db/repositories/collectionAndAssociationRepo';
import {
  createCategory,
  createTag,
  deleteCategory,
  listCategoryCounts,
  listDocumentSummaries,
  listTags,
  renameCategory,
  type CategoryWithCount,
  type DocumentSortOrder,
  type DocumentSummary,
} from '@/db/repositories/documentRepo';
import { listPeople } from '@/db/repositories/peopleRepo';
import type { Category, Person, Sensitivity, Tag } from '@/domain/types';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import {
  capturePhotoWithCamera,
  checkDuplicateByUri,
  importNewDocumentFromLocalFile,
  pickMultipleDocumentsFromDevice,
  pickMultipleImagesFromGallery,
  type PickedLocalFile,
} from '@/services/fileService';
import { useToast } from '@/state/ToastContext';
import { useActiveSession, useVault } from '@/state/VaultContext';
import { triggerLightHaptic, triggerSuccessHaptic } from '@/utils/haptics';

type LibraryTab = 'files' | 'categories' | 'collections';
const PAGE_SIZE = 40;

export default function DocumentsLibraryScreen() {
  const params = useLocalSearchParams<{ tab?: string; quick?: string; nonce?: string }>();
  const session = useActiveSession();
  const { revisions, notifyDataChanged } = useVault();
  const { showToast } = useToast();
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const t = Palette[scheme];

  const [activeTab, setActiveTab] = useState<LibraryTab>(
    params.tab === 'collections' ? 'collections' : 'files'
  );
  const handledQuickNonceRef = useRef<string | null>(null);

  // Data & SQL pagination
  const [summaries, setSummaries] = useState<DocumentSummary[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [categoryCounts, setCategoryCounts] = useState<CategoryWithCount[]>([]);
  const [uncategorizedCount, setUncategorizedCount] = useState(0);
  const [totalCount, setTotalCount] = useState(0);
  const [collectionSummaries, setCollectionSummaries] = useState<CollectionSummary[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [people, setPeople] = useState<Person[]>([]);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedQuery = useDebouncedValue(searchQuery, 180);
  const [loaded, setLoaded] = useState(false);
  const [selectedCatId, setSelectedCatId] = useState<string | undefined>();
  const [selectedTagId, setSelectedTagId] = useState<string | undefined>();
  const [selectedPersonId, setSelectedPersonId] = useState<string | undefined>();
  const [uncategorizedOnly, setUncategorizedOnly] = useState(false);
  const [restrictedOnly, setRestrictedOnly] = useState(false);
  const [mimePrefix, setMimePrefix] = useState<string | undefined>();
  const [sortOrder, setSortOrder] = useState<DocumentSortOrder>('recent');

  // Modals
  const [personFilterModal, setPersonFilterModal] = useState(false);
  const [pickedFile, setPickedFile] = useState<PickedLocalFile | null>(null);
  const [batchFiles, setBatchFiles] = useState<PickedLocalFile[]>([]);
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);
  const [duplicateFound, setDuplicateFound] = useState(false);
  const [importing, setImporting] = useState(false);

  const [collectionModal, setCollectionModal] = useState(false);
  const [newCollectionName, setNewCollectionName] = useState('');
  const [newCollectionDesc, setNewCollectionDesc] = useState('');

  const [categoryModal, setCategoryModal] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [editCategoryName, setEditCategoryName] = useState('');

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [docs, catInfo, colSums, tgs, ppl] = await Promise.all([
          listDocumentSummaries(session.db, {
            categoryId: selectedCatId,
            tagId: selectedTagId,
            personId: selectedPersonId,
            sensitivity: restrictedOnly ? ('restricted' as Sensitivity) : undefined,
            uncategorizedOnly,
            mimePrefix,
            query: debouncedQuery,
            sort: sortOrder,
            limit: PAGE_SIZE,
            offset: 0,
          }),
          listCategoryCounts(session.db),
          listCollectionSummaries(session.db),
          listTags(session.db),
          listPeople(session.db),
        ]);
        if (!active) return;
        setSummaries(docs);
        setHasMore(docs.length === PAGE_SIZE);
        setCategoryCounts(catInfo.categories);
        setUncategorizedCount(catInfo.uncategorizedCount);
        setTotalCount(catInfo.totalCount);
        setCollectionSummaries(colSums);
        setTags(tgs);
        setPeople(ppl);
        setLoaded(true);
      } catch (err) {
        if (active) {
          setLoaded(true);
          showToast(err instanceof Error ? err.message : 'Unable to load files', 'warning');
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [
    session.db,
    selectedCatId,
    selectedTagId,
    selectedPersonId,
    restrictedOnly,
    uncategorizedOnly,
    mimePrefix,
    debouncedQuery,
    sortOrder,
    revisions.documents,
    revisions.people,
    showToast,
  ]);

  const handleLoadMore = async () => {
    if (!hasMore || loadingMore) return;
    setLoadingMore(true);
    try {
      const nextPage = await listDocumentSummaries(session.db, {
        categoryId: selectedCatId,
        tagId: selectedTagId,
        personId: selectedPersonId,
        sensitivity: restrictedOnly ? ('restricted' as Sensitivity) : undefined,
        uncategorizedOnly,
        mimePrefix,
        query: debouncedQuery,
        sort: sortOrder,
        limit: PAGE_SIZE,
        offset: summaries.length,
      });
      setSummaries((prev) => {
        const seen = new Set(prev.map((p) => p.document.id));
        const merged = [...prev];
        for (const row of nextPage) {
          if (!seen.has(row.document.id)) merged.push(row);
        }
        return merged;
      });
      setHasMore(nextPage.length === PAGE_SIZE);
    } finally {
      setLoadingMore(false);
    }
  };

  const categories = useMemo(
    () => categoryCounts.map((c) => c.category),
    [categoryCounts]
  );
  const collections = useMemo(
    () => collectionSummaries.map((c) => c.collection),
    [collectionSummaries]
  );

  const selectedCategoryName = useMemo(
    () => categories.find((c) => c.id === selectedCatId)?.name ?? null,
    [categories, selectedCatId]
  );
  const selectedPersonName = useMemo(
    () => people.find((p) => p.id === selectedPersonId)?.displayName ?? null,
    [people, selectedPersonId]
  );

  const hasAnyFilter =
    Boolean(selectedCatId) ||
    Boolean(selectedTagId) ||
    Boolean(selectedPersonId) ||
    uncategorizedOnly ||
    restrictedOnly ||
    Boolean(mimePrefix) ||
    Boolean(searchQuery.trim());

  const clearAllFilters = () => {
    setSearchQuery('');
    setSelectedCatId(undefined);
    setSelectedTagId(undefined);
    setSelectedPersonId(undefined);
    setUncategorizedOnly(false);
    setRestrictedOnly(false);
    setMimePrefix(undefined);
  };

  const handlePickSingle = useCallback(
    async (picker: () => Promise<PickedLocalFile | null>) => {
      try {
        const picked = await picker();
        if (!picked) return;
        const existing = await checkDuplicateByUri(session, picked.uri);
        setDuplicateFound(Boolean(existing));
        setPickedFile(picked);
      } catch (err) {
        Alert.alert('Import Error', err instanceof Error ? err.message : 'Unable to pick file');
      }
    },
    [session]
  );

  const handlePickMultiple = useCallback(
    async (picker: () => Promise<PickedLocalFile[]>) => {
      try {
        const files = await picker();
        if (files.length === 0) return;
        if (files.length === 1) {
          const existing = await checkDuplicateByUri(session, files[0].uri);
          setDuplicateFound(Boolean(existing));
          setPickedFile(files[0]);
        } else {
          setBatchFiles(files);
        }
      } catch (err) {
        Alert.alert('Import Error', err instanceof Error ? err.message : 'Unable to pick files');
      }
    },
    [session]
  );

  useEffect(() => {
    if (!params.nonce || handledQuickNonceRef.current === params.nonce) return;
    const targetNonce = params.nonce;
    const targetTab = params.tab;
    const targetQuick = params.quick;
    const timer = setTimeout(() => {
      handledQuickNonceRef.current = targetNonce;
      if (targetTab === 'collections') setActiveTab('collections');
      else if (targetQuick === 'camera' || targetQuick === 'document' || targetQuick === 'batch') {
        setActiveTab('files');
      }
      if (targetQuick === 'camera') {
        void handlePickSingle(capturePhotoWithCamera);
      } else if (targetQuick === 'document' || targetQuick === 'batch') {
        void handlePickMultiple(pickMultipleDocumentsFromDevice);
      } else if (targetQuick === 'bundle') {
        setActiveTab('collections');
        setCollectionModal(true);
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [params.tab, params.quick, params.nonce, handlePickSingle, handlePickMultiple]);

  const handleCreateCollection = async () => {
    const trimmed = newCollectionName.trim();
    if (!trimmed) return;
    const col = await createCollection(session.db, {
      name: trimmed,
      description: newCollectionDesc.trim() || null,
      purposeType: 'application',
    });
    setNewCollectionName('');
    setNewCollectionDesc('');
    setCollectionModal(false);
    triggerSuccessHaptic();
    showToast(`Created "${trimmed}"`, 'success');
    notifyDataChanged();
    router.push(`/collection/${col.id}`);
  };

  const handleCreateCategory = async () => {
    const trimmed = newCategoryName.trim();
    if (!trimmed) return;
    await createCategory(session.db, trimmed);
    setNewCategoryName('');
    setCategoryModal(false);
    triggerSuccessHaptic();
    showToast(`Added "${trimmed}"`, 'success');
    notifyDataChanged();
  };

  const cycleSort = () => {
    triggerLightHaptic();
    setSortOrder((prev) =>
      prev === 'recent' ? 'date_desc' : prev === 'date_desc' ? 'title_asc' : 'recent'
    );
  };

  const sortLabel =
    sortOrder === 'recent' ? 'Recent' : sortOrder === 'date_desc' ? 'Doc Date' : 'A–Z';

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: t.background }]} edges={['top']}>
      {/* Compact Header */}
      <View style={styles.header}>
        <Text style={[styles.title, { color: t.text }]}>Files</Text>
        <View style={styles.headerActions}>
          <Pressable
            onPress={() => void handlePickSingle(capturePhotoWithCamera)}
            hitSlop={6}
            style={[styles.iconBtn, { backgroundColor: t.surface, borderColor: t.border }]}>
            <Ionicons name="camera-outline" size={17} color={t.text} />
          </Pressable>
          <Pressable
            onPress={() => void handlePickMultiple(pickMultipleImagesFromGallery)}
            hitSlop={6}
            style={[styles.iconBtn, { backgroundColor: t.surface, borderColor: t.border }]}>
            <Ionicons name="images-outline" size={17} color={t.text} />
          </Pressable>
        </View>
      </View>

      {/* Segmented Switcher */}
      <View style={[styles.segmentBar, { backgroundColor: t.surfaceMuted }]}>
        {(
          [
            { key: 'files', label: `Files (${totalCount})` },
            { key: 'categories', label: 'Folders' },
            { key: 'collections', label: `Bundles (${collectionSummaries.length})` },
          ] as { key: LibraryTab; label: string }[]
        ).map((tab) => {
          const active = activeTab === tab.key;
          return (
            <Pressable
              key={tab.key}
              onPress={() => setActiveTab(tab.key)}
              style={[styles.segmentBtn, active && { backgroundColor: t.surface }]}>
              <Text style={[styles.segmentText, TabularNums, { color: active ? t.text : t.textSecondary }]}>
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {activeTab === 'files' ? (
        <>
          <View style={[styles.searchBox, { backgroundColor: t.surfaceMuted }]}>
            <Ionicons name="search" size={16} color={t.textMuted} />
            <TextInput
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Search files, people, tags"
              placeholderTextColor={t.textMuted}
              style={[styles.searchInput, { color: t.text }]}
            />
            {searchQuery ? (
              <Pressable onPress={() => setSearchQuery('')} hitSlop={8}>
                <Ionicons name="close-circle" size={16} color={t.textMuted} />
              </Pressable>
            ) : null}
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.filterStrip}
            contentContainerStyle={styles.hScroll}>
            <Pressable
              onPress={cycleSort}
              style={[styles.filterChip, { backgroundColor: t.surface, borderColor: t.border }]}>
              <Ionicons name="swap-vertical" size={12} color={t.textSecondary} />
              <Text style={{ color: t.text, fontSize: 12, fontWeight: '600' }}>{sortLabel}</Text>
            </Pressable>

            <Pressable
              onPress={() => setPersonFilterModal(true)}
              style={[
                styles.filterChip,
                {
                  backgroundColor: selectedPersonId ? t.accent : t.surface,
                  borderColor: selectedPersonId ? t.accent : t.border,
                },
              ]}>
              <Text
                style={{
                  color: selectedPersonId ? '#FFFFFF' : t.textSecondary,
                  fontSize: 12,
                  fontWeight: '600',
                }}>
                {selectedPersonName ?? 'Person'}
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setMimePrefix((prev) => (prev === 'application/pdf' ? undefined : 'application/pdf'))}
              style={[
                styles.filterChip,
                {
                  backgroundColor: mimePrefix === 'application/pdf' ? t.accent : t.surface,
                  borderColor: mimePrefix === 'application/pdf' ? t.accent : t.border,
                },
              ]}>
              <Text
                style={{
                  color: mimePrefix === 'application/pdf' ? '#FFFFFF' : t.textSecondary,
                  fontSize: 12,
                  fontWeight: '600',
                }}>
                PDF
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setMimePrefix((prev) => (prev === 'image/' ? undefined : 'image/'))}
              style={[
                styles.filterChip,
                {
                  backgroundColor: mimePrefix === 'image/' ? t.accent : t.surface,
                  borderColor: mimePrefix === 'image/' ? t.accent : t.border,
                },
              ]}>
              <Text
                style={{
                  color: mimePrefix === 'image/' ? '#FFFFFF' : t.textSecondary,
                  fontSize: 12,
                  fontWeight: '600',
                }}>
                Images
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setRestrictedOnly((v) => !v)}
              style={[
                styles.filterChip,
                {
                  backgroundColor: restrictedOnly ? t.warning : t.surface,
                  borderColor: restrictedOnly ? t.warning : t.border,
                },
              ]}>
              <Text
                style={{
                  color: restrictedOnly ? t.onWarning : t.textSecondary,
                  fontSize: 12,
                  fontWeight: '600',
                }}>
                Locked
              </Text>
            </Pressable>

            <Pressable
              onPress={() => {
                setSelectedCatId(undefined);
                setUncategorizedOnly((v) => !v);
              }}
              style={[
                styles.filterChip,
                {
                  backgroundColor: uncategorizedOnly ? t.warning : t.surface,
                  borderColor: uncategorizedOnly ? t.warning : t.border,
                },
              ]}>
              <Text
                style={{
                  color: uncategorizedOnly ? t.onWarning : t.textSecondary,
                  fontSize: 12,
                  fontWeight: '600',
                }}>
                Unsorted ({uncategorizedCount})
              </Text>
            </Pressable>

            {tags.map((tg) => {
              const active = selectedTagId === tg.id;
              return (
                <Pressable
                  key={tg.id}
                  onPress={() => setSelectedTagId(active ? undefined : tg.id)}
                  style={[
                    styles.filterChip,
                    {
                      backgroundColor: active ? t.success : t.surface,
                      borderColor: active ? t.success : t.border,
                    },
                  ]}>
                  <Text
                    style={{
                      color: active ? t.onSuccess : t.textSecondary,
                      fontSize: 12,
                      fontWeight: '600',
                    }}>
                    #{tg.name}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {hasAnyFilter ? (
            <View style={styles.activeFilterBar}>
              <Text numberOfLines={1} style={[{ color: t.textSecondary, fontSize: 12, flex: 1 }, TabularNums]}>
                {summaries.length} shown
                {selectedCategoryName ? ` · ${selectedCategoryName}` : ''}
                {selectedPersonName ? ` · ${selectedPersonName}` : ''}
              </Text>
              <Pressable onPress={clearAllFilters}>
                <Text style={{ color: t.accentText, fontSize: 12, fontWeight: '600' }}>Reset</Text>
              </Pressable>
            </View>
          ) : null}

          <FlatList
            data={summaries}
            keyExtractor={(s) => s.document.id}
            contentContainerStyle={styles.listContent}
            onEndReachedThreshold={0.4}
            onEndReached={() => void handleLoadMore()}
            ListFooterComponent={
              loadingMore ? (
                <View style={{ paddingVertical: 14, alignItems: 'center' }}>
                  <ActivityIndicator size="small" color={t.accent} />
                </View>
              ) : undefined
            }
            ListEmptyComponent={
              loaded ? (
                <View style={styles.empty}>
                  <Ionicons name="folder-open-outline" size={32} color={t.textMuted} />
                  <Text style={[styles.emptyTitle, { color: t.text }]}>
                    {hasAnyFilter ? 'No matching files' : 'No files'}
                  </Text>
                  {!hasAnyFilter ? (
                    <Pressable
                      onPress={() => void handlePickMultiple(pickMultipleDocumentsFromDevice)}
                      style={[styles.emptyBtn, { backgroundColor: t.accentSoft }]}>
                      <Text style={{ color: t.accentText, fontSize: 13, fontWeight: '600' }}>
                        Import File
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              ) : undefined
            }
            renderItem={({ item, index }) => (
              <DocumentListRow
                item={item}
                isFirst={index === 0}
                isLast={index === summaries.length - 1}
                onPress={() => router.push(`/document/${item.document.id}`)}
              />
            )}
          />
        </>
      ) : activeTab === 'categories' ? (
        <ScrollView contentContainerStyle={styles.cabinetScroll}>
          <View style={styles.sectionHeaderRow}>
            <Text style={[styles.sectionHeader, { color: t.textSecondary }]}>FOLDERS</Text>
            <Pressable onPress={() => setCategoryModal(true)}>
              <Text style={{ color: t.accentText, fontSize: 12, fontWeight: '600' }}>+ Folder</Text>
            </Pressable>
          </View>

          <View style={[styles.groupCard, { backgroundColor: t.surface, borderColor: t.border }]}>
            {categoryCounts.map(({ category, documentCount }) => (
              <View
                key={category.id}
                style={[styles.groupRow, { borderBottomColor: t.border, borderBottomWidth: StyleSheet.hairlineWidth }]}>
                <Pressable
                  onPress={() => {
                    clearAllFilters();
                    setSelectedCatId(category.id);
                    setActiveTab('files');
                  }}
                  style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <Ionicons name="folder-outline" size={18} color={t.accentText} />
                  <Text style={[styles.groupRowTitle, { color: t.text }]}>{category.name}</Text>
                  <Text style={[{ color: t.textMuted, fontSize: 13 }, TabularNums]}>{documentCount}</Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    setEditingCategory(category);
                    setEditCategoryName(category.name);
                  }}
                  hitSlop={8}
                  style={{ paddingHorizontal: 4 }}>
                  <Ionicons name="create-outline" size={16} color={t.textMuted} />
                </Pressable>
                <Ionicons name="chevron-forward" size={16} color={t.textMuted} />
              </View>
            ))}

            <Pressable
              onPress={() => {
                clearAllFilters();
                setUncategorizedOnly(true);
                setActiveTab('files');
              }}
              style={styles.groupRow}>
              <Ionicons name="file-tray-outline" size={18} color={t.warning} />
              <Text style={[styles.groupRowTitle, { color: t.text }]}>Unsorted</Text>
              <Text style={[{ color: t.textMuted, fontSize: 13 }, TabularNums]}>{uncategorizedCount}</Text>
              <Ionicons name="chevron-forward" size={16} color={t.textMuted} />
            </Pressable>
          </View>
        </ScrollView>
      ) : (
        <ScrollView contentContainerStyle={styles.cabinetScroll}>
          <View style={styles.sectionHeaderRow}>
            <Text style={[styles.sectionHeader, { color: t.textSecondary }]}>BUNDLES</Text>
            <Pressable onPress={() => setCollectionModal(true)}>
              <Text style={{ color: t.accentText, fontSize: 12, fontWeight: '600' }}>+ Bundle</Text>
            </Pressable>
          </View>

          {collectionSummaries.length === 0 ? (
            <View style={styles.empty}>
              <Ionicons name="albums-outline" size={32} color={t.textMuted} />
              <Text style={[styles.emptyTitle, { color: t.text }]}>No bundles</Text>
              <Pressable
                onPress={() => setCollectionModal(true)}
                style={[styles.emptyBtn, { backgroundColor: t.accentSoft }]}>
                <Text style={{ color: t.accentText, fontSize: 13, fontWeight: '600' }}>
                  New Bundle
                </Text>
              </Pressable>
            </View>
          ) : (
            <View style={[styles.groupCard, { backgroundColor: t.surface, borderColor: t.border }]}>
              {collectionSummaries.map(({ collection, itemCount }, idx) => (
                <Pressable
                  key={collection.id}
                  onPress={() => router.push(`/collection/${collection.id}`)}
                  style={[
                    styles.groupRow,
                    idx < collectionSummaries.length - 1 && {
                      borderBottomWidth: StyleSheet.hairlineWidth,
                      borderBottomColor: t.border,
                    },
                  ]}>
                  <Ionicons name="albums-outline" size={18} color={t.accentText} />
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={1} style={[styles.groupRowTitle, { color: t.text }]}>
                      {collection.name}
                    </Text>
                    {collection.description ? (
                      <Text numberOfLines={1} style={{ color: t.textSecondary, fontSize: 12 }}>
                        {collection.description}
                      </Text>
                    ) : null}
                  </View>
                  <Text style={[{ color: t.textMuted, fontSize: 13 }, TabularNums]}>{itemCount}</Text>
                  <Ionicons name="chevron-forward" size={16} color={t.textMuted} />
                </Pressable>
              ))}
            </View>
          )}
        </ScrollView>
      )}

      {/* Progressive Import Modal */}
      {pickedFile ? (
        <DocumentImportModal
          pickedFile={pickedFile}
          duplicateFound={duplicateFound}
          categories={categories}
          tags={tags}
          collections={collections}
          people={people}
          importing={importing}
          onCreateCategory={async (name) => {
            const cat = await createCategory(session.db, name);
            notifyDataChanged();
            return cat;
          }}
          onCreateTag={async (name) => {
            const tag = await createTag(session.db, name);
            notifyDataChanged();
            return tag;
          }}
          onCancel={() => setPickedFile(null)}
          onConfirm={async (payload) => {
            setImporting(true);
            try {
              const { detail, wasDeduplicated } = await importNewDocumentFromLocalFile({
                session,
                file: pickedFile,
                title: payload.title,
                documentDateDisplay: payload.documentDateDisplay,
                sensitivity: payload.sensitivity,
                role: payload.role,
                categoryIds: payload.categoryIds,
                tagIds: payload.tagIds,
                linkTo: payload.personId
                  ? [{ targetType: 'person', targetId: payload.personId }]
                  : undefined,
              });
              if (payload.collectionId) {
                await addDocumentToCollection(session.db, {
                  collectionId: payload.collectionId,
                  documentId: detail.document.id,
                });
              }
              setPickedFile(null);
              setDuplicateFound(false);
              notifyDataChanged();
              showToast(
                wasDeduplicated ? 'Stored (deduplicated existing bytes)' : 'Document encrypted & saved',
                'success'
              );
              router.push(`/document/${detail.document.id}`);
            } catch (err) {
              Alert.alert('Import Failed', err instanceof Error ? err.message : 'Failed to store file');
            } finally {
              setImporting(false);
            }
          }}
        />
      ) : null}

      {/* Batch Import Sheet */}
      {batchFiles.length > 0 ? (
        <BatchImportModal
          pickedFiles={batchFiles}
          categories={categories}
          collections={collections}
          people={people}
          importing={importing}
          progress={batchProgress}
          onCancel={() => {
            setBatchFiles([]);
            setBatchProgress(null);
          }}
          onConfirm={async (payload) => {
            setImporting(true);
            setBatchProgress({ done: 0, total: batchFiles.length });
            try {
              let importedCount = 0;
              for (const file of batchFiles) {
                const title = file.name.replace(/\.[^.]+$/, '') || file.name;
                const { detail } = await importNewDocumentFromLocalFile({
                  session,
                  file,
                  title,
                  sensitivity: payload.sensitivity,
                  role: 'original',
                  categoryIds: payload.categoryIds,
                  linkTo: payload.personId
                    ? [{ targetType: 'person', targetId: payload.personId }]
                    : undefined,
                });
                if (payload.collectionId) {
                  await addDocumentToCollection(session.db, {
                    collectionId: payload.collectionId,
                    documentId: detail.document.id,
                  });
                }
                importedCount += 1;
                setBatchProgress({ done: importedCount, total: batchFiles.length });
              }
              setBatchFiles([]);
              setBatchProgress(null);
              notifyDataChanged();
              triggerSuccessHaptic();
              showToast(`Imported ${importedCount} encrypted files`, 'success');
            } catch (err) {
              Alert.alert('Batch Import Failed', err instanceof Error ? err.message : 'Unable to store files');
            } finally {
              setImporting(false);
              setBatchProgress(null);
            }
          }}
        />
      ) : null}

      {/* Person Filter Sheet */}
      <BottomSheetModal visible={personFilterModal} onClose={() => setPersonFilterModal(false)}>
        <Text style={[styles.modalTitle, { color: t.text }]}>Filter by Person</Text>
        <ScrollView style={{ maxHeight: 320 }}>
          <Pressable
            onPress={() => {
              setSelectedPersonId(undefined);
              setPersonFilterModal(false);
            }}
            style={[styles.pickRow, { borderBottomColor: t.border }]}>
            <Text style={{ color: t.accentText, fontWeight: '600' }}>All People</Text>
          </Pressable>
          {people.map((p) => (
            <Pressable
              key={p.id}
              onPress={() => {
                setSelectedPersonId(p.id);
                setPersonFilterModal(false);
              }}
              style={[styles.pickRow, { borderBottomColor: t.border }]}>
              <PersonAvatar name={p.displayName} avatarAssetId={p.avatarAssetId} size={32} />
              <Text style={{ color: t.text, fontWeight: '500', flex: 1 }}>
                {p.displayName}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
        <Pressable
          onPress={() => setPersonFilterModal(false)}
          style={[styles.modalBtn, { backgroundColor: t.surfaceMuted }]}>
          <Text style={{ color: t.text, fontWeight: '600' }}>Close</Text>
        </Pressable>
      </BottomSheetModal>

      {/* New Collection Sheet */}
      {collectionModal ? (
        <BottomSheetModal
          visible
          onClose={() => {
            setCollectionModal(false);
            setNewCollectionName('');
            setNewCollectionDesc('');
          }}>
          <Text style={[styles.modalTitle, { color: t.text }]}>New Collection</Text>
          <TextInput
            value={newCollectionName}
            onChangeText={setNewCollectionName}
            placeholder="e.g. TNPSC Application Documents"
            placeholderTextColor={t.textMuted}
            autoFocus
            style={[
              styles.input,
              { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted },
            ]}
          />
          <TextInput
            value={newCollectionDesc}
            onChangeText={setNewCollectionDesc}
            placeholder="Purpose or notes (optional)"
            placeholderTextColor={t.textMuted}
            style={[
              styles.input,
              { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted },
            ]}
          />
          <View style={styles.modalActions}>
            <Pressable
              onPress={() => {
                setCollectionModal(false);
                setNewCollectionName('');
                setNewCollectionDesc('');
              }}
              style={[styles.modalBtn, { backgroundColor: t.surfaceMuted }]}>
              <Text style={{ color: t.text, fontWeight: '600' }}>Cancel</Text>
            </Pressable>
            <Pressable
              onPress={() => void handleCreateCollection()}
              style={[styles.modalBtn, { backgroundColor: t.accent }]}>
              <Text style={{ color: '#FFFFFF', fontWeight: '600' }}>Create</Text>
            </Pressable>
          </View>
        </BottomSheetModal>
      ) : null}

      {/* New Category Sheet */}
      {categoryModal ? (
        <BottomSheetModal
          visible
          onClose={() => {
            setCategoryModal(false);
            setNewCategoryName('');
          }}>
          <Text style={[styles.modalTitle, { color: t.text }]}>New Category</Text>
          <TextInput
            value={newCategoryName}
            onChangeText={setNewCategoryName}
            placeholder="e.g. Property Deed, Insurance, Tax"
            placeholderTextColor={t.textMuted}
            autoFocus
            style={[
              styles.input,
              { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted },
            ]}
          />
          <View style={styles.modalActions}>
            <Pressable
              onPress={() => {
                setCategoryModal(false);
                setNewCategoryName('');
              }}
              style={[styles.modalBtn, { backgroundColor: t.surfaceMuted }]}>
              <Text style={{ color: t.text, fontWeight: '600' }}>Cancel</Text>
            </Pressable>
            <Pressable
              onPress={() => void handleCreateCategory()}
              style={[styles.modalBtn, { backgroundColor: t.accent }]}>
              <Text style={{ color: '#FFFFFF', fontWeight: '600' }}>Create</Text>
            </Pressable>
          </View>
        </BottomSheetModal>
      ) : null}

      {/* Edit / Delete Folder Sheet */}
      {editingCategory ? (
        <BottomSheetModal visible onClose={() => setEditingCategory(null)}>
          <Text style={[styles.modalTitle, { color: t.text }]}>Manage Folder</Text>
          <TextInput
            value={editCategoryName}
            onChangeText={setEditCategoryName}
            placeholder="Folder name *"
            placeholderTextColor={t.textMuted}
            autoFocus
            style={[
              styles.input,
              { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted },
            ]}
          />
          <View style={styles.modalActions}>
            <Pressable
              onPress={() => {
                const target = editingCategory;
                Alert.alert(
                  `Delete "${target.name}"?`,
                  'Removes this folder tag only. Every file inside stays intact in Files.',
                  [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'Delete',
                      style: 'destructive',
                      onPress: async () => {
                        await deleteCategory(session.db, target.id);
                        if (selectedCatId === target.id) setSelectedCatId(undefined);
                        setEditingCategory(null);
                        notifyDataChanged(['documents', 'timeline']);
                        showToast(`Removed folder "${target.name}"`);
                      },
                    },
                  ]
                );
              }}
              style={[styles.modalBtn, { backgroundColor: t.dangerSoft }]}>
              <Text style={{ color: t.danger, fontWeight: '600' }}>Delete</Text>
            </Pressable>
            <Pressable
              onPress={async () => {
                const trimmed = editCategoryName.trim();
                if (!trimmed) {
                  showToast('Folder name cannot be empty', 'warning');
                  return;
                }
                try {
                  await renameCategory(session.db, editingCategory.id, trimmed);
                  setEditingCategory(null);
                  triggerSuccessHaptic();
                  notifyDataChanged('documents');
                  showToast('Folder updated', 'success');
                } catch (err) {
                  showToast(err instanceof Error ? err.message : 'Rename failed', 'warning');
                }
              }}
              style={[styles.modalBtn, { backgroundColor: t.accent }]}>
              <Text style={{ color: '#FFFFFF', fontWeight: '600' }}>Save</Text>
            </Pressable>
          </View>
        </BottomSheetModal>
      ) : null}

      {activeTab === 'files' ? (
        <Pressable
          onPress={() => void handlePickMultiple(pickMultipleDocumentsFromDevice)}
          style={({ pressed }) => [
            styles.fab,
            { backgroundColor: t.accent, opacity: pressed ? 0.85 : 1 },
          ]}>
          <Ionicons name="add" size={24} color="#FFFFFF" />
        </Pressable>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    height: 48,
  },
  title: { fontSize: 22, fontWeight: '700', letterSpacing: -0.3 },
  headerActions: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentBar: {
    flexDirection: 'row',
    marginHorizontal: 16,
    marginBottom: 8,
    borderRadius: 10,
    padding: 3,
    gap: 2,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 6,
    borderRadius: 7,
    alignItems: 'center',
  },
  segmentText: { fontSize: 12, fontWeight: '600' },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginBottom: 8,
    paddingHorizontal: 12,
    borderRadius: 11,
    height: 38,
  },
  searchInput: { flex: 1, fontSize: 14, paddingVertical: 0 },
  filterStrip: { maxHeight: 34, marginBottom: 8 },
  hScroll: { paddingHorizontal: 16, gap: 6, alignItems: 'center' },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 11,
    height: 28,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  activeFilterBar: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
    marginBottom: 6,
    paddingHorizontal: 4,
  },
  listContent: { paddingHorizontal: 16, paddingBottom: 84 },
  cabinetScroll: { paddingHorizontal: 16, paddingBottom: 84 },
  fab: {
    position: 'absolute',
    right: 16,
    bottom: 16,
    width: 50,
    height: 50,
    borderRadius: 25,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#7C5CFF',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 5,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
    paddingHorizontal: 4,
  },
  sectionHeader: { fontSize: 11, fontWeight: '700', letterSpacing: 0.6 },
  groupCard: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  groupRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  groupRowTitle: { flex: 1, fontSize: 15, fontWeight: '600' },
  empty: { alignItems: 'center', paddingVertical: 56, gap: 10 },
  emptyTitle: { fontSize: 15, fontWeight: '600' },
  emptyBtn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 9 },
  modalTitle: { fontSize: 17, fontWeight: '700' },
  pickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  modalActions: { flexDirection: 'row', gap: 10, marginTop: 4 },
  modalBtn: { flex: 1, paddingVertical: 11, borderRadius: 10, alignItems: 'center' },
});

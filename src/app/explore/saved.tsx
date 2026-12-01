import Ionicons from '@expo/vector-icons/Ionicons';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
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

import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { Palette, TabularNums } from '@/constants/theme';
import {
  createAssociation,
  listAssociationsForSource,
  removeAssociation,
} from '@/db/repositories/collectionAndAssociationRepo';
import {
  listEvents,
  listOrganizations,
  listPlaces,
} from '@/db/repositories/eventOrgPlaceRepo';
import { listPeople } from '@/db/repositories/peopleRepo';
import {
  createSavedItem,
  deleteSavedItem,
  getSavedItemById,
  listSavedCategorySummaries,
  listSavedItems,
  updateSavedItem,
  type SavedCategorySummary,
} from '@/db/repositories/savedItemRepo';
import type {
  Association,
  AssociationTargetType,
  EventRecord,
  Organization,
  Person,
  Place,
  SavedItem,
  SavedItemKind,
} from '@/domain/types';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useToast } from '@/state/ToastContext';
import { useActiveSession, useVault } from '@/state/VaultContext';
import { copyTextToClipboard } from '@/utils/clipboard';
import { triggerLightHaptic, triggerSuccessHaptic } from '@/utils/haptics';
import { openExternalLink } from '@/utils/openLink';
import { getSavedCategoryIcon } from '@/utils/savedCategoryIcon';

const FAVORITE_CATEGORIES = ['Movies', 'Quotes', 'Books', 'Music', 'Food & Places', 'General'];
const LINK_CATEGORIES = ['Websites', 'Portals', 'Social', 'Videos', 'Tools', 'Articles'];
const PAGE_SIZE = 40;

export default function SavedItemsScreen() {
  const params = useLocalSearchParams<{
    kind?: string;
    quick?: string;
    selectedId?: string;
    targetType?: string;
    targetId?: string;
    shelf?: string;
    nonce?: string;
  }>();
  const session = useActiveSession();
  const { dataRevision, notifyDataChanged, clipboardClearSec } = useVault();
  const { showToast } = useToast();
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const t = Palette[scheme];

  const [filterKind, setFilterKind] = useState<'all' | SavedItemKind>('all');
  const [activeShelf, setActiveShelf] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebouncedValue(query, 180);
  const [targetFilter, setTargetFilter] = useState<{
    targetType: AssociationTargetType;
    targetId: string;
  } | null>(null);

  const [shelves, setShelves] = useState<SavedCategorySummary[]>([]);
  const [pinnedItems, setPinnedItems] = useState<SavedItem[]>([]);
  const [items, setItems] = useState<SavedItem[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const [people, setPeople] = useState<Person[]>([]);
  const [orgs, setOrgs] = useState<Organization[]>([]);
  const [places, setPlaces] = useState<Place[]>([]);
  const [events, setEvents] = useState<EventRecord[]>([]);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<SavedItem | null>(null);
  const [kind, setKind] = useState<SavedItemKind>('favorite');
  const [category, setCategory] = useState('Movies');
  const [customCategory, setCustomCategory] = useState('');
  const [addingCustomCat, setAddingCustomCat] = useState(false);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [urlDraft, setUrlDraft] = useState('');
  const [contentText, setContentText] = useState('');
  const [isPinned, setIsPinned] = useState(false);
  const [itemAssocs, setItemAssocs] = useState<Association[]>([]);
  const [pendingTarget, setPendingTarget] = useState<{
    targetType: AssociationTargetType;
    targetId: string;
    label: string;
  } | null>(null);
  const [targetPickerOpen, setTargetPickerOpen] = useState(false);
  const [targetSearch, setTargetSearch] = useState('');

  const handledRouteRef = useRef<string | null>(null);
  const titleInputRef = useRef<ComponentRef<typeof TextInput> | null>(null);

  const showItemsMode = Boolean(activeShelf !== null || debouncedQuery.trim());

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [ppl, oList, pList, eList] = await Promise.all([
          listPeople(session.db),
          listOrganizations(session.db),
          listPlaces(session.db),
          listEvents(session.db),
        ]);
        if (!active) return;
        setPeople(ppl);
        setOrgs(oList);
        setPlaces(pList);
        setEvents(eList);
      } catch {
        // Best-effort target names
      }
    })();
    return () => {
      active = false;
    };
  }, [session.db, dataRevision]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const kindParam = filterKind === 'all' ? undefined : filterKind;
        const tFilter = targetFilter
          ? { targetType: targetFilter.targetType, targetId: targetFilter.targetId }
          : {};

        if (!showItemsMode) {
          const [shelfRows, pinnedRows] = await Promise.all([
            listSavedCategorySummaries(session.db, { kind: kindParam, ...tFilter }),
            listSavedItems(session.db, { kind: kindParam, pinnedOnly: true, limit: 8, ...tFilter }),
          ]);
          if (!active) return;
          setShelves(shelfRows);
          setPinnedItems(pinnedRows);
          setItems([]);
          setHasMore(false);
          setLoaded(true);
        } else {
          const pageRows = await listSavedItems(session.db, {
            kind: kindParam,
            category: activeShelf ?? undefined,
            searchQuery: debouncedQuery.trim() || undefined,
            limit: PAGE_SIZE + 1,
            offset: 0,
            ...tFilter,
          });
          if (!active) return;
          setHasMore(pageRows.length > PAGE_SIZE);
          setItems(pageRows.slice(0, PAGE_SIZE));
          setLoaded(true);
        }
      } catch (err) {
        if (active) {
          setLoaded(true);
          showToast(err instanceof Error ? err.message : 'Unable to load saved items', 'warning');
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [session.db, dataRevision, filterKind, activeShelf, debouncedQuery, targetFilter, showItemsMode, showToast]);

  const handleLoadMore = async () => {
    if (!hasMore || loadingMore || !showItemsMode) return;
    setLoadingMore(true);
    try {
      const nextRows = await listSavedItems(session.db, {
        kind: filterKind === 'all' ? undefined : filterKind,
        category: activeShelf ?? undefined,
        searchQuery: debouncedQuery.trim() || undefined,
        ...(targetFilter
          ? { targetType: targetFilter.targetType, targetId: targetFilter.targetId }
          : {}),
        limit: PAGE_SIZE + 1,
        offset: items.length,
      });
      setHasMore(nextRows.length > PAGE_SIZE);
      setItems((prev) => [...prev, ...nextRows.slice(0, PAGE_SIZE)]);
    } finally {
      setLoadingMore(false);
    }
  };

  const peopleMap = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);
  const orgsMap = useMemo(() => new Map(orgs.map((o) => [o.id, o])), [orgs]);
  const placesMap = useMemo(() => new Map(places.map((pl) => [pl.id, pl])), [places]);
  const eventsMap = useMemo(() => new Map(events.map((e) => [e.id, e])), [events]);

  const resolveTargetName = useCallback(
    (targetType: AssociationTargetType, targetId: string): string => {
      if (targetType === 'person') return peopleMap.get(targetId)?.displayName ?? 'Linked person';
      if (targetType === 'organization') return orgsMap.get(targetId)?.name ?? 'Linked organization';
      if (targetType === 'place') return placesMap.get(targetId)?.name ?? 'Linked place';
      return eventsMap.get(targetId)?.title ?? 'Linked event';
    },
    [peopleMap, orgsMap, placesMap, eventsMap]
  );

  const openEditorForItem = useCallback(
    async (item: SavedItem) => {
      setEditing(item);
      setKind(item.kind);
      setCategory(item.category);
      setTitle(item.title);
      setSubtitle(item.subtitle ?? '');
      setUrlDraft(item.url ?? '');
      setContentText(item.contentText ?? '');
      setIsPinned(item.isPinned);
      setAddingCustomCat(false);
      setCustomCategory('');
      setPendingTarget(null);
      setTargetPickerOpen(false);
      const assocs = await listAssociationsForSource(session.db, 'saved_item', item.id);
      setItemAssocs(assocs);
      setFormOpen(true);
    },
    [session.db]
  );

  const openCreateForm = useCallback(
    (
      defaultKind: SavedItemKind = 'favorite',
      preTarget?: { targetType: AssociationTargetType; targetId: string; label: string } | null,
      presetCategory?: string
    ) => {
      setEditing(null);
      setKind(defaultKind);
      setCategory(presetCategory || (defaultKind === 'link' ? 'Websites' : 'Movies'));
      setTitle('');
      setSubtitle('');
      setUrlDraft('');
      setContentText('');
      setIsPinned(false);
      setAddingCustomCat(false);
      setCustomCategory('');
      setItemAssocs([]);
      setPendingTarget(preTarget ?? null);
      setTargetPickerOpen(false);
      setFormOpen(true);
    },
    []
  );

  useEffect(() => {
    if (!loaded) return;
    const key = `${params.kind ?? ''}:${params.quick ?? ''}:${params.selectedId ?? ''}:${params.targetType ?? ''}:${params.targetId ?? ''}:${params.shelf ?? ''}:${params.nonce ?? ''}`;
    if (key === '::::::' || handledRouteRef.current === key) return;

    const timer = setTimeout(() => {
      handledRouteRef.current = key;

      const rawTargetType = params.targetType;
      const validTargetType: AssociationTargetType | null =
        params.targetId &&
          (rawTargetType === 'person' ||
            rawTargetType === 'organization' ||
            rawTargetType === 'place' ||
            rawTargetType === 'event')
          ? rawTargetType
          : null;
      const requestedShelf = params.shelf?.trim() || null;

      if (validTargetType && params.targetId && params.quick !== 'create') {
        setTargetFilter({ targetType: validTargetType, targetId: params.targetId });
        setActiveShelf(requestedShelf);
        return;
      }

      if (requestedShelf && params.quick !== 'create') {
        setTargetFilter(null);
        setActiveShelf(requestedShelf);
        return;
      }

      if (params.selectedId) {
        void getSavedItemById(session.db, params.selectedId).then((hit) => {
          if (hit) void openEditorForItem(hit);
        });
        return;
      }

      if (params.quick === 'create') {
        const defaultKind: SavedItemKind = params.kind === 'link' ? 'link' : 'favorite';
        const preTarget =
          validTargetType && params.targetId
            ? {
              targetType: validTargetType,
              targetId: params.targetId,
              label: resolveTargetName(validTargetType, params.targetId),
            }
            : null;
        openCreateForm(defaultKind, preTarget, requestedShelf ?? undefined);
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [
    loaded,
    session.db,
    params.kind,
    params.quick,
    params.selectedId,
    params.targetType,
    params.targetId,
    params.shelf,
    params.nonce,
    openEditorForItem,
    openCreateForm,
    resolveTargetName,
  ]);

  const linkableTargets = useMemo(() => {
    const q = targetSearch.trim().toLowerCase();
    const list: { targetType: AssociationTargetType; targetId: string; label: string; kindLabel: string }[] = [
      ...people.map((p) => ({
        targetType: 'person' as const,
        targetId: p.id,
        label: p.displayName,
        kindLabel: 'Person',
      })),
      ...orgs.map((o) => ({
        targetType: 'organization' as const,
        targetId: o.id,
        label: o.name,
        kindLabel: 'Organization',
      })),
      ...places.map((pl) => ({
        targetType: 'place' as const,
        targetId: pl.id,
        label: pl.name,
        kindLabel: 'Place',
      })),
      ...events.map((ev) => ({
        targetType: 'event' as const,
        targetId: ev.id,
        label: ev.title,
        kindLabel: 'Event',
      })),
    ];
    if (!q) return list.slice(0, 20);
    return list.filter((x) => x.label.toLowerCase().includes(q)).slice(0, 20);
  }, [people, orgs, places, events, targetSearch]);

  const handleOpenItem = async (item: SavedItem) => {
    if (item.url) {
      try {
        await openExternalLink(item.url);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Unable to open link', 'warning');
      }
      return;
    }
    void openEditorForItem(item);
  };

  const handleCopyItem = (item: SavedItem) => {
    const text = item.url || item.contentText || item.title;
    void copyTextToClipboard(text, false, clipboardClearSec).then(() => {
      triggerLightHaptic();
      showToast(item.url ? 'Link copied' : 'Copied', 'success');
    });
  };

  const handleSave = async (keepOpenForNext = false) => {
    if (!title.trim()) {
      showToast('Enter a title first', 'warning');
      return;
    }
    if (kind === 'link' && !urlDraft.trim()) {
      showToast('Enter a URL for this hyperlink', 'warning');
      return;
    }
    try {
      const saved = editing
        ? await updateSavedItem(session.db, editing.id, {
          kind,
          category,
          title: title.trim(),
          subtitle: subtitle.trim() || null,
          url: urlDraft.trim() || null,
          contentText: contentText.trim() || null,
          isPinned,
        })
        : await createSavedItem(session.db, {
          kind,
          category,
          title: title.trim(),
          subtitle: subtitle.trim() || null,
          url: urlDraft.trim() || null,
          contentText: contentText.trim() || null,
          isPinned,
        });

      if (saved && pendingTarget) {
        await createAssociation(session.db, {
          sourceType: 'saved_item',
          sourceId: saved.id,
          targetType: pendingTarget.targetType,
          targetId: pendingTarget.targetId,
        });
      }

      triggerSuccessHaptic();
      notifyDataChanged();

      if (keepOpenForNext && !editing) {
        setTitle('');
        setSubtitle('');
        setUrlDraft('');
        setContentText('');
        showToast(`Saved "${saved?.title}"`, 'success');
        setTimeout(() => titleInputRef.current?.focus(), 60);
      } else {
        setFormOpen(false);
        setEditing(null);
        setPendingTarget(null);
        showToast(editing ? 'Updated item' : 'Saved', 'success');
      }
    } catch (err) {
      Alert.alert('Save Failed', err instanceof Error ? err.message : 'Unable to save item');
    }
  };

  const handleDelete = () => {
    if (!editing) return;
    Alert.alert(`Delete "${editing.title}"?`, 'This removes the saved item from your vault.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteSavedItem(session.db, editing.id);
          setFormOpen(false);
          setEditing(null);
          notifyDataChanged();
          showToast('Deleted');
        },
      },
    ]);
  };

  const renderSavedRow = (
    item: SavedItem,
    isFirst: boolean,
    isLast: boolean,
    hideCategoryLabel: boolean
  ) => {
    const iconName = getSavedCategoryIcon(item.category, item.kind);
    const subParts: string[] = [];
    if (!hideCategoryLabel) subParts.push(item.category);
    if (item.subtitle && item.subtitle.trim().toLowerCase() !== item.title.trim().toLowerCase()) {
      subParts.push(item.subtitle);
    }

    return (
      <View
        key={item.id}
        style={[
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
          },
        ]}>
        <Pressable onPress={() => void handleOpenItem(item)} style={styles.rowTap}>
          <View style={[styles.iconWrap, { backgroundColor: t.accentSoft }]}>
            <Ionicons name={iconName} size={16} color={t.accentText} />
          </View>
          <View style={{ flex: 1, gap: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              {item.isPinned ? <Ionicons name="star" size={12} color={t.warning} /> : null}
              <Text numberOfLines={1} style={[styles.rowTitle, { color: t.text }]}>
                {item.title}
              </Text>
            </View>
            {subParts.length > 0 ? (
              <Text numberOfLines={1} style={[styles.rowSub, { color: t.textSecondary }]}>
                {subParts.join(' · ')}
              </Text>
            ) : null}
            {item.contentText ? (
              <Text numberOfLines={2} style={{ color: t.textMuted, fontSize: 12, lineHeight: 16 }}>
                {item.contentText}
              </Text>
            ) : null}
          </View>
        </Pressable>
        <View style={styles.rowActions}>
          {item.url ? (
            <Pressable
              onPress={() => void handleOpenItem(item)}
              hitSlop={6}
              style={[styles.miniBtn, { backgroundColor: t.accentSoft }]}>
              <Ionicons name="open-outline" size={14} color={t.accentText} />
            </Pressable>
          ) : null}
          {item.url || item.contentText ? (
            <Pressable onPress={() => handleCopyItem(item)} hitSlop={6} style={{ padding: 4 }}>
              <Ionicons name="copy-outline" size={15} color={t.textSecondary} />
            </Pressable>
          ) : null}
          <Pressable onPress={() => void openEditorForItem(item)} hitSlop={6} style={{ padding: 4 }}>
            <Ionicons name="create-outline" size={15} color={t.textMuted} />
          </Pressable>
        </View>
      </View>
    );
  };

  const categoryChoices = kind === 'link' ? LINK_CATEGORIES : FAVORITE_CATEGORIES;

  return (
    <>
      <Stack.Screen
        options={{
          title: 'Favorites & Links',
          headerRight: () => (
            <Pressable
              onPress={() => {
                const inferredKind: SavedItemKind =
                  filterKind === 'link' ||
                  (filterKind === 'all' &&
                    activeShelf != null &&
                    (items[0]?.kind === 'link' || LINK_CATEGORIES.includes(activeShelf)))
                    ? 'link'
                    : 'favorite';
                openCreateForm(
                  inferredKind,
                  targetFilter
                    ? {
                        ...targetFilter,
                        label: resolveTargetName(targetFilter.targetType, targetFilter.targetId),
                      }
                    : null,
                  activeShelf ?? undefined
                );
              }}
              hitSlop={8}
              style={[styles.headerAddBtn, { backgroundColor: t.accent }]}>
              <Ionicons name="add" size={18} color="#FFFFFF" />
            </Pressable>
          ),
        }}
      />
      <View style={[styles.container, { backgroundColor: t.background }]}>
        <View style={[styles.searchBox, { backgroundColor: t.surface, borderColor: t.border }]}>
          <Ionicons name="search-outline" size={16} color={t.textMuted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={
              activeShelf
                ? `Search in ${activeShelf}…`
                : 'Search movies, quotes, links…'
            }
            placeholderTextColor={t.textMuted}
            style={[styles.searchInput, { color: t.text }]}
          />
          {query.length > 0 ? (
            <Pressable onPress={() => setQuery('')} hitSlop={8}>
              <Ionicons name="close-circle" size={16} color={t.textMuted} />
            </Pressable>
          ) : null}
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.filterStrip}
          contentContainerStyle={styles.filterRow}>
          {activeShelf ? (
            <Pressable
              onPress={() => setActiveShelf(null)}
              style={[
                styles.filterChip,
                {
                  backgroundColor: t.accentSoft,
                  borderColor: t.accent,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 4,
                },
              ]}>
              <Ionicons name="chevron-back" size={13} color={t.accentText} />
              <Text style={{ color: t.accentText, fontSize: 12, fontWeight: '700' }}>
                {activeShelf}
              </Text>
            </Pressable>
          ) : null}
          {targetFilter ? (
            <Pressable
              onPress={() => setTargetFilter(null)}
              style={[
                styles.filterChip,
                {
                  backgroundColor: t.surfaceMuted,
                  borderColor: t.border,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 4,
                },
              ]}>
              <Text style={{ color: t.text, fontSize: 12, fontWeight: '600' }}>
                {resolveTargetName(targetFilter.targetType, targetFilter.targetId)}
              </Text>
              <Ionicons name="close" size={12} color={t.textMuted} />
            </Pressable>
          ) : null}
          {(
            [
              { key: 'all', label: 'All' },
              { key: 'link', label: 'Links' },
              { key: 'favorite', label: 'Favorites' },
            ] as { key: 'all' | SavedItemKind; label: string }[]
          ).map((f) => {
            const active = filterKind === f.key;
            return (
              <Pressable
                key={f.key}
                onPress={() => setFilterKind(f.key)}
                style={[
                  styles.filterChip,
                  {
                    backgroundColor: active ? t.accent : t.surface,
                    borderColor: active ? t.accent : t.border,
                  },
                ]}>
                <Text
                  style={{
                    color: active ? '#FFFFFF' : t.textSecondary,
                    fontSize: 12,
                    fontWeight: '600',
                  }}>
                  {f.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {!showItemsMode ? (
          <ScrollView contentContainerStyle={styles.listContent}>
            {pinnedItems.length > 0 ? (
              <View style={styles.sectionBlock}>
                <Text style={[styles.sectionEyebrow, { color: t.textSecondary }]}>PINNED</Text>
                {pinnedItems.map((item, idx) =>
                  renderSavedRow(item, idx === 0, idx === pinnedItems.length - 1, false)
                )}
              </View>
            ) : null}

            {shelves.length === 0 && loaded ? (
              <View style={styles.emptyBox}>
                <Ionicons name="bookmarks-outline" size={30} color={t.textMuted} />
                <Text style={{ color: t.textSecondary, fontSize: 14, fontWeight: '600' }}>
                  No saved favorites or links yet
                </Text>
                <Text style={{ color: t.textMuted, fontSize: 12.5, textAlign: 'center' }}>
                  Group movies, quotes, books, or clickable web portals cleanly by shelf.
                </Text>
                <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
                  <Pressable
                    onPress={() => openCreateForm('favorite')}
                    style={[styles.emptyBtn, { backgroundColor: t.accentSoft }]}>
                    <Text style={{ color: t.accentText, fontWeight: '600', fontSize: 13 }}>
                      + Add Favorite
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => openCreateForm('link')}
                    style={[styles.emptyBtn, { backgroundColor: t.accent }]}>
                    <Text style={{ color: '#FFFFFF', fontWeight: '600', fontSize: 13 }}>
                      + Save Link
                    </Text>
                  </Pressable>
                </View>
              </View>
            ) : shelves.length > 0 ? (
              <View style={styles.sectionBlock}>
                <Text style={[styles.sectionEyebrow, { color: t.textSecondary }]}>SHELVES</Text>
                {shelves.map((shelf, idx) => {
                  const isFirst = idx === 0;
                  const isLast = idx === shelves.length - 1;
                  const shelfKind: SavedItemKind =
                    shelf.linkCount > shelf.favoriteCount ? 'link' : 'favorite';
                  return (
                    <Pressable
                      key={shelf.category}
                      onPress={() => setActiveShelf(shelf.category)}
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
                          opacity: pressed ? 0.72 : 1,
                        },
                      ]}>
                      <View style={[styles.iconWrap, { backgroundColor: t.accentSoft }]}>
                        <Ionicons
                          name={getSavedCategoryIcon(shelf.category, shelfKind)}
                          size={16}
                          color={t.accentText}
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text numberOfLines={1} style={[styles.rowTitle, { color: t.text }]}>
                          {shelf.category}
                        </Text>
                      </View>
                      <View style={[styles.countPill, { backgroundColor: t.surfaceMuted }]}>
                        <Text
                          style={[
                            { color: t.textSecondary, fontSize: 12, fontWeight: '600' },
                            TabularNums,
                          ]}>
                          {shelf.count}
                        </Text>
                      </View>
                      <Ionicons name="chevron-forward" size={16} color={t.textMuted} />
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
          </ScrollView>
        ) : (
          <FlatList
            data={items}
            keyExtractor={(item) => item.id}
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
                <View style={styles.emptyBox}>
                  <Ionicons name="search-outline" size={28} color={t.textMuted} />
                  <Text style={{ color: t.textSecondary, fontSize: 14, fontWeight: '600' }}>
                    No matching items
                  </Text>
                </View>
              ) : undefined
            }
            renderItem={({ item, index }) =>
              renderSavedRow(
                item,
                index === 0,
                index === items.length - 1,
                Boolean(activeShelf && !debouncedQuery.trim())
              )
            }
          />
        )}

        <BottomSheetModal
          visible={formOpen}
          onClose={() => {
            setFormOpen(false);
            setTargetPickerOpen(false);
            setTargetSearch('');
            setAddingCustomCat(false);
            setCustomCategory('');
          }}>
          <View style={styles.sheetHeader}>
            <Text style={[styles.sheetTitle, { color: t.text }]}>
              {editing ? 'Edit Saved Item' : kind === 'link' ? 'Save Hyperlink' : 'Add Favorite'}
            </Text>
            <Pressable
              onPress={() => setIsPinned((v) => !v)}
              hitSlop={8}
              style={[
                styles.pinChip,
                { backgroundColor: isPinned ? t.warningSoft : t.surfaceMuted },
              ]}>
              <Ionicons
                name={isPinned ? 'star' : 'star-outline'}
                size={14}
                color={isPinned ? t.warning : t.textSecondary}
              />
              <Text
                style={{
                  color: isPinned ? t.warning : t.textSecondary,
                  fontSize: 12,
                  fontWeight: '600',
                }}>
                {isPinned ? 'Pinned' : 'Pin'}
              </Text>
            </Pressable>
          </View>

          <View style={styles.chipRow}>
            {(
              [
                { key: 'favorite', label: 'Favorite', icon: 'star-outline' },
                { key: 'link', label: 'Link / URL', icon: 'link-outline' },
              ] as { key: SavedItemKind; label: string; icon: keyof typeof Ionicons.glyphMap }[]
            ).map((opt) => {
              const active = kind === opt.key;
              return (
                <Pressable
                  key={opt.key}
                  onPress={() => {
                    setKind(opt.key);
                    if (!editing && !activeShelf) {
                      setCategory(opt.key === 'link' ? 'Websites' : 'Movies');
                    }
                  }}
                  style={[
                    styles.chip,
                    { backgroundColor: active ? t.accent : t.surfaceMuted },
                  ]}>
                  <Ionicons name={opt.icon} size={13} color={active ? '#FFFFFF' : t.textSecondary} />
                  <Text
                    style={{
                      color: active ? '#FFFFFF' : t.text,
                      fontSize: 12,
                      fontWeight: '600',
                    }}>
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={{ gap: 6 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={[styles.label, { color: t.textSecondary }]}>Shelf / Category</Text>
              <Pressable onPress={() => setAddingCustomCat((v) => !v)}>
                <Text style={{ color: t.accentText, fontSize: 12, fontWeight: '600' }}>
                  {addingCustomCat ? 'Done' : '+ Custom'}
                </Text>
              </Pressable>
            </View>
            {addingCustomCat ? (
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TextInput
                  value={customCategory}
                  onChangeText={setCustomCategory}
                  placeholder="Custom shelf (e.g. Podcasts, Docs)"
                  placeholderTextColor={t.textMuted}
                  style={[
                    styles.input,
                    { flex: 1, color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted },
                  ]}
                />
                <Pressable
                  onPress={() => {
                    if (!customCategory.trim()) return;
                    setCategory(customCategory.trim());
                    setCustomCategory('');
                    setAddingCustomCat(false);
                  }}
                  style={[styles.inlineBtn, { backgroundColor: t.accent }]}>
                  <Text style={{ color: '#FFFFFF', fontWeight: '600', fontSize: 13 }}>Use</Text>
                </Pressable>
              </View>
            ) : null}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {Array.from(new Set([...categoryChoices, category])).map((cat) => {
                const active = category.toLowerCase() === cat.toLowerCase();
                return (
                  <Pressable
                    key={cat}
                    onPress={() => setCategory(cat)}
                    style={[
                      styles.chip,
                      { backgroundColor: active ? t.accentSoft : t.surfaceMuted },
                    ]}>
                    <Text
                      style={{
                        color: active ? t.accentText : t.textSecondary,
                        fontSize: 12,
                        fontWeight: '600',
                      }}>
                      {cat}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>

          <TextInput
            ref={titleInputRef}
            value={title}
            onChangeText={setTitle}
            placeholder={
              kind === 'link'
                ? 'Title * (e.g. University Portal, Portfolio)'
                : 'Title * (e.g. Interstellar, Morning Quote)'
            }
            placeholderTextColor={t.textMuted}
            style={[
              styles.input,
              { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted },
            ]}
          />

          <TextInput
            value={urlDraft}
            onChangeText={setUrlDraft}
            placeholder={
              kind === 'link'
                ? 'URL * (e.g. https://portal.example.com)'
                : 'Optional link (e.g. https://imdb.com/...)'
            }
            placeholderTextColor={t.textMuted}
            keyboardType="url"
            autoCapitalize="none"
            autoCorrect={false}
            style={[
              styles.input,
              { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted },
            ]}
          />

          <TextInput
            value={subtitle}
            onChangeText={setSubtitle}
            placeholder="Author / Source (optional, e.g. Christopher Nolan)"
            placeholderTextColor={t.textMuted}
            style={[
              styles.input,
              { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted },
            ]}
          />

          <TextInput
            value={contentText}
            onChangeText={setContentText}
            placeholder="Quote text or notes (optional)"
            placeholderTextColor={t.textMuted}
            multiline
            style={[
              styles.input,
              { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted, minHeight: 70 },
            ]}
          />

          {/* Optional Link to Person / Org / Place / Event */}
          <View style={{ gap: 6 }}>
            <Pressable
              onPress={() => {
                setTargetSearch('');
                setTargetPickerOpen((v) => !v);
              }}
              style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={[styles.label, { color: t.textSecondary }]}>
                Connected to ({editing ? itemAssocs.length : pendingTarget ? 1 : 0})
              </Text>
              <Text style={{ color: t.accentText, fontSize: 12, fontWeight: '600' }}>
                {targetPickerOpen ? 'Hide picker' : '+ Link Person / Org'}
              </Text>
            </Pressable>

            {editing ? (
              <View style={styles.chipRow}>
                {itemAssocs.map((a) => (
                  <Pressable
                    key={a.id}
                    onPress={async () => {
                      await removeAssociation(session.db, a.id);
                      setItemAssocs((prev) => prev.filter((x) => x.id !== a.id));
                      notifyDataChanged();
                    }}
                    style={[styles.chip, { backgroundColor: t.accentSoft }]}>
                    <Text style={{ color: t.accentText, fontSize: 11.5, fontWeight: '600' }}>
                      {resolveTargetName(a.targetType, a.targetId)}
                    </Text>
                    <Ionicons name="close" size={12} color={t.accentText} />
                  </Pressable>
                ))}
              </View>
            ) : pendingTarget ? (
              <View style={styles.chipRow}>
                <Pressable
                  onPress={() => setPendingTarget(null)}
                  style={[styles.chip, { backgroundColor: t.accentSoft }]}>
                  <Text style={{ color: t.accentText, fontSize: 11.5, fontWeight: '600' }}>
                    {pendingTarget.label}
                  </Text>
                  <Ionicons name="close" size={12} color={t.accentText} />
                </Pressable>
              </View>
            ) : null}

            {targetPickerOpen ? (
              <View style={{ gap: 6 }}>
                <TextInput
                  value={targetSearch}
                  onChangeText={setTargetSearch}
                  placeholder="Search person, org, place, or event…"
                  placeholderTextColor={t.textMuted}
                  style={[
                    styles.input,
                    { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted },
                  ]}
                />
                <ScrollView style={{ maxHeight: 130 }} nestedScrollEnabled>
                  {linkableTargets.map((tgt) => (
                    <Pressable
                      key={`${tgt.targetType}:${tgt.targetId}`}
                      onPress={async () => {
                        if (editing) {
                          const assoc = await createAssociation(session.db, {
                            sourceType: 'saved_item',
                            sourceId: editing.id,
                            targetType: tgt.targetType,
                            targetId: tgt.targetId,
                          });
                          setItemAssocs((prev) => [...prev, assoc]);
                          notifyDataChanged();
                        } else {
                          setPendingTarget({
                            targetType: tgt.targetType,
                            targetId: tgt.targetId,
                            label: tgt.label,
                          });
                        }
                        setTargetPickerOpen(false);
                      }}
                      style={[styles.pickRow, { borderBottomColor: t.border }]}>
                      <Text style={{ color: t.text, fontWeight: '500', flex: 1 }}>{tgt.label}</Text>
                      <Text style={{ color: t.textSecondary, fontSize: 11.5 }}>{tgt.kindLabel}</Text>
                    </Pressable>
                  ))}
                </ScrollView>
              </View>
            ) : null}
          </View>

          <View style={styles.actions}>
            {editing ? (
              <Pressable
                onPress={handleDelete}
                style={[styles.deleteBtn, { backgroundColor: t.dangerSoft }]}>
                <Ionicons name="trash-outline" size={18} color={t.danger} />
              </Pressable>
            ) : (
              <Pressable
                onPress={() => void handleSave(true)}
                style={[styles.actionBtn, { backgroundColor: t.accentSoft }]}>
                <Text style={{ color: t.accentText, fontWeight: '600' }}>Save & Next</Text>
              </Pressable>
            )}
            <Pressable
              onPress={() => setFormOpen(false)}
              style={[styles.actionBtn, { backgroundColor: t.surfaceMuted }]}>
              <Text style={{ color: t.text, fontWeight: '600' }}>Cancel</Text>
            </Pressable>
            <Pressable
              onPress={() => void handleSave(false)}
              style={[styles.actionBtn, { backgroundColor: t.accent }]}>
              <Text style={{ color: '#FFFFFF', fontWeight: '600' }}>Save</Text>
            </Pressable>
          </View>
        </BottomSheetModal>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  headerAddBtn: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 14,
    marginTop: 10,
    marginBottom: 8,
    paddingHorizontal: 10,
    height: 36,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  searchInput: { flex: 1, fontSize: 14, paddingVertical: 0 },
  filterStrip: { maxHeight: 34, marginBottom: 8 },
  filterRow: { paddingHorizontal: 14, gap: 6, alignItems: 'center' },
  filterChip: {
    paddingHorizontal: 12,
    height: 28,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
  },
  listContent: { paddingHorizontal: 14, paddingBottom: 32 },
  sectionBlock: { marginBottom: 14 },
  sectionEyebrow: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
    marginBottom: 6,
    paddingHorizontal: 4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderRightWidth: StyleSheet.hairlineWidth,
  },
  rowTap: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  iconWrap: {
    width: 34,
    height: 34,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowTitle: { fontSize: 14.5, fontWeight: '600', flexShrink: 1 },
  rowSub: { fontSize: 12 },
  countPill: {
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  rowActions: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  miniBtn: {
    width: 28,
    height: 28,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyBox: { alignItems: 'center', paddingTop: 64, paddingHorizontal: 24, gap: 8 },
  emptyBtn: { borderRadius: 10, paddingHorizontal: 14, paddingVertical: 9 },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sheetTitle: { fontSize: 17, fontWeight: '700' },
  pinChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  label: { fontSize: 12, fontWeight: '600' },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 9,
    fontSize: 14,
  },
  inlineBtn: { borderRadius: 10, paddingHorizontal: 14, justifyContent: 'center' },
  pickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  actions: { flexDirection: 'row', gap: 8, marginTop: 4 },
  actionBtn: { flex: 1, paddingVertical: 11, borderRadius: 10, alignItems: 'center' },
  deleteBtn: {
    width: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

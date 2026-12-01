import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import {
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

import { parseStructuredPayload } from '@/components/person/factPresets';
import { Palette, TabularNums } from '@/constants/theme';
import {
  searchQuickFacts,
  searchVault,
  type QuickFactHit,
} from '@/db/repositories/eventOrgPlaceRepo';
import { getPersonById, listPersonFacts } from '@/db/repositories/peopleRepo';
import { getSavedItemById } from '@/db/repositories/savedItemRepo';
import { getSelfPersonId } from '@/db/repositories/vaultMetaRepo';
import type { SearchEntityType, SearchResult } from '@/domain/types';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useToast } from '@/state/ToastContext';
import { useActiveSession, useVault } from '@/state/VaultContext';
import { copyTextToClipboard, maskSensitiveValue } from '@/utils/clipboard';
import { openExternalLink } from '@/utils/openLink';

function nextNavNonce(): string {
  return String(Date.now());
}

const FILTER_OPTIONS: { label: string; type?: SearchEntityType }[] = [
  { label: 'All' },
  { label: 'People', type: 'person' },
  { label: 'Files', type: 'document' },
  { label: 'Collections', type: 'collection' },
  { label: 'Events', type: 'event' },
  { label: 'Saved', type: 'saved_item' },
  { label: 'Orgs', type: 'organization' },
  { label: 'Places', type: 'place' },
];

export default function GlobalSearchScreen() {
  const session = useActiveSession();
  const { dataRevision, clipboardClearSec } = useVault();
  const { showToast } = useToast();
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const t = Palette[scheme];

  const [query, setQuery] = useState('');
  const debouncedQuery = useDebouncedValue(query, 180);
  const [filterType, setFilterType] = useState<SearchEntityType | undefined>(undefined);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [quickFacts, setQuickFacts] = useState<QuickFactHit[]>([]);
  const [walletHits, setWalletHits] = useState<QuickFactHit[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        if (!debouncedQuery.trim()) {
          setQuickFacts([]);
          setResults([]);

          const selfId = await getSelfPersonId(session.db);
          if (!active) return;
          if (selfId) {
            const [selfPerson, selfFacts] = await Promise.all([
              getPersonById(session.db, selfId),
              listPersonFacts(session.db, selfId),
            ]);
            if (!active) return;
            if (selfPerson) {
              const hits: QuickFactHit[] = selfFacts
                .filter(
                  (f) =>
                    f.isCurrent &&
                    (f.factType === 'id_record' ||
                      f.factType === 'bank_account' ||
                      f.factType === 'phone')
                )
                .slice(0, 5)
                .map((fact) => {
                  const structured = parseStructuredPayload(fact.valueJson);
                  return {
                    personId: selfPerson.id,
                    personName: selfPerson.displayName,
                    fact,
                    primaryCopyValue: structured?.fields?.[0]?.value ?? fact.valueText,
                  };
                });
              setWalletHits(hits);
            } else {
              setWalletHits([]);
            }
          } else {
            setWalletHits([]);
          }
          setLoaded(true);
          return;
        }

        const [rows, quickHits] = await Promise.all([
          searchVault(session.db, debouncedQuery, filterType ? [filterType] : undefined),
          !filterType || filterType === 'person'
            ? searchQuickFacts(session.db, debouncedQuery, 6)
            : Promise.resolve([]),
        ]);
        if (!active) return;
        setResults(rows);
        setQuickFacts(quickHits);
        setLoaded(true);
      } catch (err) {
        if (active) {
          setLoaded(true);
          showToast(err instanceof Error ? err.message : 'Search failed', 'warning');
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [debouncedQuery, filterType, session.db, dataRevision, showToast]);

  const handleCopy = (key: string, val: string, sensitive?: boolean) => {
    void copyTextToClipboard(val, Boolean(sensitive), clipboardClearSec).then(() => {
      setCopiedId(key);
      showToast(
        sensitive && clipboardClearSec > 0
          ? `Copied · clears in ${clipboardClearSec}s`
          : 'Copied',
        'success'
      );
      setTimeout(() => {
        setCopiedId((curr) => (curr === key ? null : curr));
      }, 1500);
    });
  };

  const handleOpenResult = async (item: SearchResult) => {
    try {
      if (item.entityType === 'person') {
        router.push(`/person/${item.entityId}`);
      } else if (item.entityType === 'document') {
        router.push(`/document/${item.entityId}`);
      } else if (item.entityType === 'collection') {
        router.push(`/collection/${item.entityId}`);
      } else if (item.entityType === 'event') {
        router.push(`/event/${item.entityId}`);
      } else if (item.entityType === 'organization' || item.entityType === 'place') {
        router.push({
          pathname: '/explore/orgs-places',
          params: {
            tab: item.entityType === 'place' ? 'places' : 'organizations',
            selectedId: item.entityId,
            nonce: nextNavNonce(),
          },
        });
      } else if (item.entityType === 'note') {
        const targetAssoc = await session.db.getFirstAsync<{
          target_type: string;
          target_id: string;
        }>(
          `SELECT target_type, target_id FROM associations WHERE source_type = 'note' AND source_id = ? LIMIT 1`,
          item.entityId
        );
        if (targetAssoc?.target_type === 'event') {
          router.push(`/event/${targetAssoc.target_id}`);
        } else if (targetAssoc?.target_type === 'person') {
          router.push(`/person/${targetAssoc.target_id}`);
        } else if (
          targetAssoc?.target_type === 'organization' ||
          targetAssoc?.target_type === 'place'
        ) {
          router.push({
            pathname: '/explore/orgs-places',
            params: {
              tab: targetAssoc.target_type === 'place' ? 'places' : 'organizations',
              selectedId: targetAssoc.target_id,
              nonce: nextNavNonce(),
            },
          });
        } else {
          const noteRow = await session.db.getFirstAsync<{ title: string | null; body: string }>(
            `SELECT title, body FROM notes WHERE id = ?`,
            item.entityId
          );
          Alert.alert(noteRow?.title || item.title, noteRow?.body || item.subtitle || 'Saved note');
        }
      } else if (item.entityType === 'saved_item') {
        const saved = await getSavedItemById(session.db, item.entityId);
        if (saved?.url) {
          await openExternalLink(saved.url);
        } else {
          router.push({
            pathname: '/explore/saved',
            params: { selectedId: item.entityId, nonce: nextNavNonce() },
          });
        }
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to open result', 'warning');
    }
  };

  const activeQuickHits = query.trim() ? quickFacts : walletHits;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: t.background }]} edges={['top']}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: t.text }]}>Search</Text>
      </View>

      <View style={[styles.searchBox, { backgroundColor: t.surfaceMuted }]}>
        <Ionicons name="search" size={16} color={t.textMuted} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="People, IDs, files, events"
          placeholderTextColor={t.textMuted}
          autoCorrect={false}
          style={[styles.searchInput, { color: t.text }]}
        />
        {query ? (
          <Pressable onPress={() => setQuery('')} hitSlop={8}>
            <Ionicons name="close-circle" size={16} color={t.textMuted} />
          </Pressable>
        ) : null}
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.filterStrip}
        contentContainerStyle={styles.filterContent}>
        {FILTER_OPTIONS.map((opt) => {
          const active = filterType === opt.type;
          return (
            <Pressable
              key={opt.label}
              onPress={() => setFilterType(opt.type)}
              style={[
                styles.chip,
                {
                  backgroundColor: active ? t.accent : t.surface,
                  borderColor: active ? t.accent : t.border,
                },
              ]}>
              <Text style={{ color: active ? '#FFFFFF' : t.textSecondary, fontSize: 12, fontWeight: '600' }}>
                {opt.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <FlatList
        data={results}
        keyExtractor={(item) => `${item.entityType}:${item.entityId}`}
        contentContainerStyle={styles.listContent}
        ListHeaderComponent={
          activeQuickHits.length > 0 ? (
            <View style={styles.quickSection}>
              <Text style={[styles.sectionHeader, { color: t.textSecondary }]}>
                {query.trim() ? 'QUICK COPY' : 'MY WALLET'}
              </Text>
              <View style={[styles.groupCard, { backgroundColor: t.surface, borderColor: t.border }]}>
                {activeQuickHits.map((hit, hitIdx) => {
                  const structured = parseStructuredPayload(hit.fact.valueJson);
                  const fields = structured?.fields?.length
                    ? structured.fields
                    : [
                      {
                        key: hit.fact.label || hit.fact.factType.replace(/_/g, ' '),
                        value: hit.primaryCopyValue,
                      },
                    ];
                  const masked = Boolean(structured?.masked);

                  return fields.map((field, fIdx) => {
                    const cKey = `q:${hit.fact.id}:${fIdx}`;
                    const isCopied = copiedId === cKey;
                    const isLastRow =
                      hitIdx === activeQuickHits.length - 1 && fIdx === fields.length - 1;
                    return (
                      <Pressable
                        key={cKey}
                        onPress={() => handleCopy(cKey, field.value, masked)}
                        style={[
                          styles.quickFieldRow,
                          !isLastRow && {
                            borderBottomWidth: StyleSheet.hairlineWidth,
                            borderBottomColor: t.border,
                          },
                        ]}>
                        <View style={{ flex: 1, gap: 1 }}>
                          <Text numberOfLines={1} style={{ color: t.textSecondary, fontSize: 11.5 }}>
                            {hit.personName} · {field.key}
                          </Text>
                          <Text
                            numberOfLines={1}
                            style={[{ color: t.text, fontSize: 14.5, fontWeight: '600' }, TabularNums]}>
                            {masked ? maskSensitiveValue(field.value) : field.value}
                          </Text>
                        </View>
                        <Pressable
                          onPress={() => router.push(`/person/${hit.personId}`)}
                          hitSlop={8}
                          style={{ padding: 4 }}>
                          <Ionicons name="person-circle-outline" size={18} color={t.textMuted} />
                        </Pressable>
                        <Ionicons
                          name={isCopied ? 'checkmark' : 'copy-outline'}
                          size={16}
                          color={isCopied ? t.success : t.accentText}
                        />
                      </Pressable>
                    );
                  });
                })}
              </View>
              {results.length > 0 ? (
                <Text style={[styles.sectionHeader, { color: t.textSecondary, marginTop: 14 }]}>
                  RESULTS
                </Text>
              ) : null}
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          loaded && activeQuickHits.length === 0 ? (
            <View style={styles.empty}>
              <Ionicons name="search-outline" size={30} color={t.textMuted} />
              <Text style={[styles.emptyTitle, { color: t.textSecondary }]}>
                {query.trim() ? 'No matches' : 'Search your vault'}
              </Text>
            </View>
          ) : undefined
        }
        ListFooterComponent={
          !query.trim() ? (
            <View style={[styles.tipCard, { backgroundColor: t.surface, borderColor: t.border }]}>
              <Ionicons name="bulb-outline" size={16} color={t.warning} />
              <Text style={[styles.tipText, { color: t.textSecondary }]}>
                Tip: Search by person name, ID number, file date, or tag.
              </Text>
            </View>
          ) : undefined
        }
        renderItem={({ item, index }) => {
          const isFirst = index === 0;
          const isLast = index === results.length - 1;
          const icon =
            item.entityType === 'person'
              ? 'person-outline'
              : item.entityType === 'document'
                ? 'document-text-outline'
                : item.entityType === 'collection'
                  ? 'albums-outline'
                  : item.entityType === 'event'
                    ? 'calendar-outline'
                    : item.entityType === 'place'
                      ? 'location-outline'
                      : item.entityType === 'note'
                        ? 'document-outline'
                        : item.entityType === 'saved_item'
                          ? 'bookmarks-outline'
                          : 'business-outline';
          const typeLabel =
            item.entityType === 'document'
              ? 'File'
              : item.entityType === 'saved_item'
                ? 'Saved'
                : `${item.entityType.charAt(0).toUpperCase()}${item.entityType.slice(1)}`;
          const cleanSubtitle =
            item.subtitle &&
              item.subtitle.trim().toLowerCase() !== item.entityType.toLowerCase() &&
              item.subtitle.trim().toLowerCase() !== typeLabel.toLowerCase()
              ? item.subtitle
              : null;
          return (
            <Pressable
              onPress={() => void handleOpenResult(item)}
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
              <View style={[styles.rowIcon, { backgroundColor: t.surfaceMuted }]}>
                <Ionicons name={icon} size={16} color={t.accentText} />
              </View>
              <View style={{ flex: 1, gap: 1 }}>
                <Text numberOfLines={1} style={[styles.rowTitle, { color: t.text }]}>
                  {item.title}
                </Text>
                <Text numberOfLines={1} style={[styles.rowSub, { color: t.textSecondary }]}>
                  {[typeLabel, cleanSubtitle].filter(Boolean).join(' · ')}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={t.textMuted} />
            </Pressable>
          );
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    paddingHorizontal: 16,
    height: 48,
    justifyContent: 'center',
  },
  title: { fontSize: 22, fontWeight: '700', letterSpacing: -0.3 },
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
  filterStrip: { maxHeight: 34, marginBottom: 10 },
  filterContent: { paddingHorizontal: 16, gap: 6, alignItems: 'center' },
  chip: {
    paddingHorizontal: 12,
    height: 28,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
  },
  listContent: { paddingHorizontal: 16, paddingBottom: 24 },
  tipCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    marginTop: 14,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  tipText: { flex: 1, fontSize: 12.5, lineHeight: 17 },
  quickSection: { marginBottom: 6 },
  sectionHeader: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
    marginBottom: 6,
    paddingHorizontal: 4,
  },
  groupCard: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  quickFieldRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderRightWidth: StyleSheet.hairlineWidth,
  },
  rowIcon: {
    width: 34,
    height: 34,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowTitle: { fontSize: 15, fontWeight: '600' },
  rowSub: { fontSize: 12 },
  empty: { alignItems: 'center', paddingVertical: 56, gap: 8 },
  emptyTitle: { fontSize: 14, fontWeight: '600' },
});

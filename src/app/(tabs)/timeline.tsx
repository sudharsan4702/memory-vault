import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Pressable,
  ScrollView,
  SectionList,
  StyleSheet,
  Text,
  TextInput,
  useColorScheme,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PersonAvatar } from '@/components/PersonAvatar';
import { DateNotificationControls } from '@/components/settings/DateNotificationControls';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { FuzzyDateInput } from '@/components/ui/FuzzyDateInput';
import { Palette, TabularNums } from '@/constants/theme';
import { createAssociation } from '@/db/repositories/collectionAndAssociationRepo';
import {
  createEvent,
  createPlace,
  getChronologicalTimeline,
  listPlaces,
  listUpcomingDateReminders,
  type TimelineEntry,
  type UpcomingDateReminder,
} from '@/db/repositories/eventOrgPlaceRepo';
import { listPeople } from '@/db/repositories/peopleRepo';
import {
  getDateNotificationPrefs,
  setDateNotificationsEnabled,
} from '@/db/repositories/vaultMetaRepo';
import type { EventType, Person, Place } from '@/domain/types';
import {
  requestDateNotificationPermissions,
  syncDateReminderNotifications,
} from '@/services/notificationService';
import { useToast } from '@/state/ToastContext';
import { useActiveSession, useVault } from '@/state/VaultContext';
import { triggerLightHaptic, triggerSuccessHaptic } from '@/utils/haptics';

const EVENT_TYPES: { key: EventType; label: string }[] = [
  { key: 'memory', label: 'Memory' },
  { key: 'birthday', label: 'Birthday' },
  { key: 'wedding', label: 'Wedding' },
  { key: 'graduation', label: 'Graduation' },
  { key: 'trip', label: 'Trip' },
  { key: 'gathering', label: 'Gathering' },
  { key: 'career', label: 'Career' },
  { key: 'other', label: 'Other' },
];

type TimelineFilter = 'all' | 'event' | 'document' | 'person_fact';

interface TimelineSection {
  title: string;
  data: TimelineEntry[];
}

function getTimelineIcon(item: TimelineEntry): keyof typeof Ionicons.glyphMap {
  if (item.kind === 'document') return 'document-text-outline';
  if (item.kind === 'person_fact') return 'star-outline';
  switch (item.eventType) {
    case 'birthday':
      return 'gift-outline';
    case 'wedding':
      return 'heart-outline';
    case 'graduation':
      return 'school-outline';
    case 'trip':
      return 'airplane-outline';
    case 'gathering':
      return 'people-outline';
    case 'career':
      return 'briefcase-outline';
    case 'memory':
      return 'sparkles-outline';
    default:
      return 'calendar-outline';
  }
}

function getYearBucket(entry: TimelineEntry): string {
  if (!entry.hasDate || entry.dateMin <= 0) return 'Undated';
  const year = Math.floor(entry.dateMin / 10000);
  return year > 0 ? String(year) : 'Undated';
}

export default function TimelineScreen() {
  const params = useLocalSearchParams<{ quick?: string; placeId?: string; nonce?: string }>();
  const session = useActiveSession();
  const { revisions, notifyDataChanged } = useVault();
  const { showToast } = useToast();
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const t = Palette[scheme];

  const [entries, setEntries] = useState<TimelineEntry[]>([]);
  const [reminders, setReminders] = useState<UpcomingDateReminder[]>([]);
  const [notifsEnabled, setNotifsEnabled] = useState(false);
  const [people, setPeople] = useState<Person[]>([]);
  const [places, setPlaces] = useState<Place[]>([]);
  const [filterKind, setFilterKind] = useState<TimelineFilter>('all');
  const [query, setQuery] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [notifModalOpen, setNotifModalOpen] = useState(false);

  const [title, setTitle] = useState('');
  const [dateDisplay, setDateDisplay] = useState('');
  const [eventType, setEventType] = useState<EventType>('memory');
  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null);
  const [addingInlinePlace, setAddingInlinePlace] = useState(false);
  const [inlinePlaceName, setInlinePlaceName] = useState('');
  const [notes, setNotes] = useState('');
  const [selectedPeople, setSelectedPeople] = useState<string[]>([]);
  const [peopleSearch, setPeopleSearch] = useState('');
  const handledQuickNonceRef = useRef<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [tl, rems, ppl, pls, notifPrefs] = await Promise.all([
          getChronologicalTimeline(session.db),
          listUpcomingDateReminders(session.db, 60),
          listPeople(session.db),
          listPlaces(session.db),
          getDateNotificationPrefs(session.db),
        ]);
        if (!active) return;
        setEntries(tl);
        setReminders(rems);
        setPeople(ppl);
        setPlaces(pls);
        setNotifsEnabled(notifPrefs.enabled);
        setLoaded(true);
      } catch (err) {
        if (active) {
          setLoaded(true);
          showToast(err instanceof Error ? err.message : 'Unable to load timeline', 'warning');
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [session.db, revisions.timeline, revisions.people, revisions.documents, showToast]);

  useEffect(() => {
    if (params.quick !== 'event' || !params.nonce || handledQuickNonceRef.current === params.nonce) {
      return;
    }
    const targetNonce = params.nonce;
    const targetPlaceId = params.placeId;
    const timer = setTimeout(() => {
      handledQuickNonceRef.current = targetNonce;
      if (targetPlaceId) setSelectedPlaceId(targetPlaceId);
      setModalOpen(true);
    }, 0);
    return () => clearTimeout(timer);
  }, [params.quick, params.placeId, params.nonce]);

  const sections = useMemo<TimelineSection[]>(() => {
    const q = query.trim().toLowerCase();
    const filtered = entries.filter((e) => {
      if (filterKind !== 'all' && e.kind !== filterKind) return false;
      if (!q) return true;
      return (
        e.title.toLowerCase().includes(q) ||
        (e.subtitle?.toLowerCase().includes(q) ?? false) ||
        (e.dateDisplay?.toLowerCase().includes(q) ?? false) ||
        (e.placeName?.toLowerCase().includes(q) ?? false)
      );
    });
    const grouped = new Map<string, TimelineEntry[]>();
    for (const item of filtered) {
      const bucket = getYearBucket(item);
      const list = grouped.get(bucket) ?? [];
      list.push(item);
      grouped.set(bucket, list);
    }
    return Array.from(grouped.entries()).map(([sectionTitle, data]) => ({
      title: sectionTitle,
      data,
    }));
  }, [entries, filterKind, query]);

  const visiblePeople = useMemo(() => {
    const q = peopleSearch.trim().toLowerCase();
    if (!q) return people;
    return people.filter((p) => p.displayName.toLowerCase().includes(q));
  }, [people, peopleSearch]);

  const resetModal = () => {
    setModalOpen(false);
    setTitle('');
    setDateDisplay('');
    setEventType('memory');
    setSelectedPlaceId(null);
    setAddingInlinePlace(false);
    setInlinePlaceName('');
    setNotes('');
    setSelectedPeople([]);
    setPeopleSearch('');
  };

  const handleAddInlinePlace = async () => {
    const trimmed = inlinePlaceName.trim();
    if (!trimmed) return;
    try {
      const created = await createPlace(session.db, { name: trimmed });
      setPlaces((prev) => [...prev, created]);
      setSelectedPlaceId(created.id);
      setInlinePlaceName('');
      setAddingInlinePlace(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to add place', 'warning');
    }
  };

  const handleCreateEvent = async () => {
    if (!title.trim()) {
      showToast('Enter a title', 'warning');
      return;
    }
    try {
      const created = await createEvent(session.db, {
        title: title.trim(),
        eventType,
        dateDisplay: dateDisplay.trim() || null,
        placeId: selectedPlaceId,
        notes: notes.trim() || null,
      });
      for (const pid of selectedPeople) {
        await createAssociation(session.db, {
          sourceType: 'event',
          sourceId: created.id,
          targetType: 'person',
          targetId: pid,
          roleLabel: 'Participant',
        });
      }
      resetModal();
      triggerSuccessHaptic();
      showToast(`Added "${created.title}"`, 'success');
      notifyDataChanged('timeline');
      router.push(`/event/${created.id}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to save entry', 'warning');
    }
  };

  const navigateToEntry = (item: TimelineEntry) => {
    if (item.kind === 'event') router.push(`/event/${item.targetRouteId}`);
    else if (item.kind === 'document') router.push(`/document/${item.targetRouteId}`);
    else router.push(`/person/${item.targetRouteId}`);
  };

  const handleUpcomingNotifyPress = async () => {
    triggerLightHaptic();
    if (notifsEnabled) {
      setNotifModalOpen(true);
      return;
    }
    const granted = await requestDateNotificationPermissions();
    if (!granted) {
      showToast('Allow notification permission in Settings first', 'warning');
      return;
    }
    await setDateNotificationsEnabled(session.db, true);
    setNotifsEnabled(true);
    const { scheduledCount } = await syncDateReminderNotifications(session.db);
    triggerSuccessHaptic();
    showToast(
      scheduledCount > 0
        ? `Birthday alerts enabled (${scheduledCount} scheduled)`
        : 'Birthday alerts enabled',
      'success'
    );
  };

  const showUpcoming =
    (filterKind === 'all' || filterKind === 'person_fact') && reminders.length > 0;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: t.background }]} edges={['top']}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: t.text }]}>Timeline</Text>
        <View style={styles.headerActions}>
          <Pressable
            onPress={() => {
              triggerLightHaptic();
              setNotifModalOpen(true);
            }}
            hitSlop={6}
            accessibilityLabel="Birthday and date notifications"
            style={[
              styles.secondaryIconBtn,
              {
                backgroundColor: notifsEnabled ? t.accentSoft : t.surface,
                borderColor: notifsEnabled ? t.accent : t.border,
              },
            ]}>
            <Ionicons
              name={notifsEnabled ? 'notifications' : 'notifications-outline'}
              size={18}
              color={notifsEnabled ? t.accentText : t.text}
            />
          </Pressable>
          <Pressable
            onPress={() => setModalOpen(true)}
            hitSlop={6}
            style={[styles.iconBtn, { backgroundColor: t.accent }]}>
            <Ionicons name="add" size={20} color="#FFFFFF" />
          </Pressable>
        </View>
      </View>

      <View style={[styles.searchBox, { backgroundColor: t.surface, borderColor: t.border }]}>
        <Ionicons name="search-outline" size={16} color={t.textMuted} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Filter memories, files, places…"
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
        {(
          [
            { key: 'all', label: 'All' },
            { key: 'event', label: 'Memories' },
            { key: 'document', label: 'Files' },
            { key: 'person_fact', label: 'Dates' },
          ] as { key: TimelineFilter; label: string }[]
        ).map((item) => {
          const active = filterKind === item.key;
          return (
            <Pressable
              key={item.key}
              onPress={() => setFilterKind(item.key)}
              style={[
                styles.filterChip,
                {
                  backgroundColor: active ? t.accent : t.surface,
                  borderColor: active ? t.accent : t.border,
                },
              ]}>
              <Text style={{ color: active ? '#FFFFFF' : t.textSecondary, fontSize: 12, fontWeight: '600' }}>
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <SectionList
        sections={sections}
        keyExtractor={(item) => item.id}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={styles.listContent}
        ListHeaderComponent={
          showUpcoming ? (
            <View style={styles.remindersSection}>
              <View style={styles.upcomingHeaderRow}>
                <Text style={[styles.sectionEyebrow, { color: t.textSecondary, marginBottom: 0 }]}>
                  UPCOMING
                </Text>
                <Pressable
                  onPress={() => void handleUpcomingNotifyPress()}
                  style={[
                    styles.notifyChip,
                    { backgroundColor: notifsEnabled ? t.accentSoft : t.surface, borderColor: t.border },
                  ]}>
                  <Ionicons
                    name={notifsEnabled ? 'notifications' : 'notifications-outline'}
                    size={12}
                    color={notifsEnabled ? t.accentText : t.textSecondary}
                  />
                  <Text
                    style={{
                      color: notifsEnabled ? t.accentText : t.textSecondary,
                      fontSize: 11,
                      fontWeight: '600',
                    }}>
                    {notifsEnabled ? 'Alerts On' : 'Notify Me'}
                  </Text>
                </Pressable>
              </View>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.reminderRow}>
                {reminders.map((rem, idx) => {
                  const remKind =
                    rem.label ?? (rem.factType === 'dob' ? 'Birthday' : 'Milestone');
                  return (
                    <Pressable
                      key={`${rem.personId}-${rem.factType}-${rem.dateDisplay}-${idx}`}
                      onPress={() => router.push(`/person/${rem.personId}`)}
                      style={[
                        styles.reminderPill,
                        {
                          backgroundColor: rem.daysUntil === 0 ? t.accentSoft : t.surface,
                          borderColor: rem.daysUntil === 0 ? t.accent : t.border,
                        },
                      ]}>
                      <Ionicons
                        name={rem.factType === 'dob' ? 'gift-outline' : 'calendar-outline'}
                        size={14}
                        color={rem.daysUntil <= 7 ? t.warning : t.accentText}
                      />
                      <Text numberOfLines={1} style={{ color: t.text, fontSize: 13, fontWeight: '600' }}>
                        {rem.personName}
                      </Text>
                      <Text numberOfLines={1} style={{ color: t.textSecondary, fontSize: 11.5 }}>
                        · {remKind}
                      </Text>
                      <Text
                        style={[
                          {
                            color: rem.daysUntil <= 7 ? t.warning : t.textSecondary,
                            fontSize: 12,
                            fontWeight: '600',
                          },
                          TabularNums,
                        ]}>
                        {rem.daysUntil === 0 ? 'Today' : rem.daysUntil === 1 ? '1d' : `${rem.daysUntil}d`}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          loaded ? (
            <View style={styles.empty}>
              <Ionicons name="time-outline" size={32} color={t.textMuted} />
              <Text style={[styles.emptyTitle, { color: t.text }]}>
                {filterKind === 'all' ? 'No timeline entries yet' : 'No matching entries'}
              </Text>
              {filterKind === 'all' || filterKind === 'event' ? (
                <Pressable
                  onPress={() => setModalOpen(true)}
                  style={[styles.emptyBtn, { backgroundColor: t.accentSoft }]}>
                  <Text style={{ color: t.accentText, fontSize: 13, fontWeight: '600' }}>
                    New Memory / Event
                  </Text>
                </Pressable>
              ) : null}
            </View>
          ) : undefined
        }
        renderSectionHeader={({ section }) => (
          <Text style={[styles.sectionHeader, TabularNums, { color: t.textSecondary }]}>
            {section.title.toUpperCase()}
          </Text>
        )}
        renderItem={({ item, index, section }) => {
          const isFirst = index === 0;
          const isLast = index === section.data.length - 1;
          const kindIcon = getTimelineIcon(item);
          const subLine = [
            item.dateDisplay || (item.kind === 'event' ? 'Undated' : null),
            item.subtitle,
          ]
            .filter(Boolean)
            .join(' · ');

          return (
            <Pressable
              onPress={() => navigateToEntry(item)}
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
              <View style={[styles.kindIconBox, { backgroundColor: t.accentSoft }]}>
                <Ionicons name={kindIcon} size={16} color={t.accentText} />
              </View>
              <View style={{ flex: 1, gap: 1 }}>
                <Text numberOfLines={1} style={[styles.cardTitle, { color: t.text }]}>
                  {item.title}
                </Text>
                <Text numberOfLines={1} style={[styles.cardSub, TabularNums, { color: t.textSecondary }]}>
                  {subLine}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={t.textMuted} />
            </Pressable>
          );
        }}
      />

      {modalOpen ? (
        <BottomSheetModal visible onClose={resetModal}>
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.sheetScroll}>
            <Text style={[styles.modalTitle, { color: t.text }]}>New Memory / Event</Text>
            <TextInput
              value={title}
              onChangeText={setTitle}
              placeholder="Title * (e.g. Goa Trip, Graduation, Housewarming)"
              placeholderTextColor={t.textMuted}
              style={[
                styles.input,
                { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted },
              ]}
            />

            <FuzzyDateInput
              value={dateDisplay}
              onChangeText={setDateDisplay}
              placeholder="Date (e.g. 2024-06-15, May 2022, or optional)"
            />

            <View style={styles.chipWrap}>
              {EVENT_TYPES.map((et) => {
                const active = eventType === et.key;
                return (
                  <Pressable
                    key={et.key}
                    onPress={() => setEventType(et.key)}
                    style={[styles.chip, { backgroundColor: active ? t.accent : t.surfaceMuted }]}>
                    <Text style={{ color: active ? '#FFFFFF' : t.text, fontSize: 12, fontWeight: '600' }}>
                      {et.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.subHeaderRow}>
              <Text style={[styles.subLabel, { color: t.textSecondary }]}>PLACE</Text>
              <Pressable onPress={() => setAddingInlinePlace((v) => !v)}>
                <Text style={{ color: t.accentText, fontSize: 12, fontWeight: '600' }}>
                  {addingInlinePlace ? 'Cancel' : '+ New Place'}
                </Text>
              </Pressable>
            </View>
            {addingInlinePlace ? (
              <View style={styles.dateRow}>
                <TextInput
                  value={inlinePlaceName}
                  onChangeText={setInlinePlaceName}
                  placeholder="Place name…"
                  placeholderTextColor={t.textMuted}
                  style={[
                    styles.input,
                    { flex: 1, color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted },
                  ]}
                />
                <Pressable
                  onPress={() => void handleAddInlinePlace()}
                  style={[styles.todayBtn, { backgroundColor: t.accent }]}>
                  <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '700' }}>Add</Text>
                </Pressable>
              </View>
            ) : null}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              <Pressable
                onPress={() => setSelectedPlaceId(null)}
                style={[
                  styles.chip,
                  { backgroundColor: selectedPlaceId === null ? t.accent : t.surfaceMuted },
                ]}>
                <Text style={{ color: selectedPlaceId === null ? '#FFFFFF' : t.text, fontSize: 12 }}>
                  None
                </Text>
              </Pressable>
              {places.map((pl) => {
                const active = selectedPlaceId === pl.id;
                return (
                  <Pressable
                    key={pl.id}
                    onPress={() => setSelectedPlaceId(pl.id)}
                    style={[styles.chip, { backgroundColor: active ? t.accent : t.surfaceMuted }]}>
                    <Text style={{ color: active ? '#FFFFFF' : t.text, fontSize: 12 }}>
                      {pl.name}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            <TextInput
              value={notes}
              onChangeText={setNotes}
              placeholder="Story or memory details (optional)"
              placeholderTextColor={t.textMuted}
              multiline
              style={[
                styles.input,
                { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted, minHeight: 68 },
              ]}
            />

            {people.length > 0 ? (
              <>
                <Text style={[styles.subLabel, { color: t.textSecondary }]}>
                  PEOPLE ({selectedPeople.length} selected)
                </Text>
                {people.length > 8 ? (
                  <TextInput
                    value={peopleSearch}
                    onChangeText={setPeopleSearch}
                    placeholder="Filter people…"
                    placeholderTextColor={t.textMuted}
                    style={[
                      styles.input,
                      { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted },
                    ]}
                  />
                ) : null}
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                  {visiblePeople.map((p) => {
                    const active = selectedPeople.includes(p.id);
                    return (
                      <Pressable
                        key={p.id}
                        onPress={() =>
                          setSelectedPeople((prev) =>
                            prev.includes(p.id) ? prev.filter((x) => x !== p.id) : [...prev, p.id]
                          )
                        }
                        style={[
                          styles.personChip,
                          {
                            backgroundColor: active ? t.accent : t.surfaceMuted,
                          },
                        ]}>
                        <PersonAvatar name={p.displayName} avatarAssetId={p.avatarAssetId} size={20} />
                        <Text style={{ color: active ? '#FFFFFF' : t.text, fontSize: 12, fontWeight: '600' }}>
                          {p.displayName}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </>
            ) : null}

            <View style={styles.modalActions}>
              <Pressable onPress={resetModal} style={[styles.modalBtn, { backgroundColor: t.surfaceMuted }]}>
                <Text style={{ color: t.text, fontWeight: '600' }}>Cancel</Text>
              </Pressable>
              <Pressable onPress={() => void handleCreateEvent()} style={[styles.modalBtn, { backgroundColor: t.accent }]}>
                <Text style={{ color: '#FFFFFF', fontWeight: '600' }}>Save</Text>
              </Pressable>
            </View>
          </ScrollView>
        </BottomSheetModal>
      ) : null}

      <BottomSheetModal visible={notifModalOpen} onClose={() => setNotifModalOpen(false)}>
        <DateNotificationControls />
      </BottomSheetModal>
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
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  secondaryIconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
    marginBottom: 8,
    paddingHorizontal: 10,
    height: 36,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  searchInput: { flex: 1, fontSize: 14, paddingVertical: 0 },
  filterStrip: { maxHeight: 34, marginBottom: 8 },
  filterRow: { paddingHorizontal: 16, gap: 6, alignItems: 'center' },
  filterChip: {
    paddingHorizontal: 12,
    height: 28,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
  },
  listContent: { paddingHorizontal: 16, paddingBottom: 28 },
  remindersSection: { marginBottom: 10 },
  upcomingHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  notifyChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  sectionEyebrow: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
    marginBottom: 6,
    paddingHorizontal: 4,
  },
  sectionHeader: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
    marginTop: 10,
    marginBottom: 6,
    paddingHorizontal: 4,
  },
  reminderRow: { gap: 8, paddingVertical: 2 },
  reminderPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 11,
    paddingVertical: 8,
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
  kindIconBox: {
    width: 34,
    height: 34,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: { fontSize: 15, fontWeight: '600' },
  cardSub: { fontSize: 12 },
  empty: { alignItems: 'center', paddingVertical: 56, gap: 10 },
  emptyTitle: { fontSize: 15, fontWeight: '600' },
  emptyBtn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 9 },
  sheetScroll: { gap: 10, paddingBottom: 8 },
  modalTitle: { fontSize: 17, fontWeight: '700' },
  dateRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  todayBtn: {
    borderRadius: 9,
    paddingHorizontal: 12,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  subHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  subLabel: { fontSize: 11, fontWeight: '700', letterSpacing: 0.6 },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { borderRadius: 999, paddingHorizontal: 11, paddingVertical: 6 },
  personChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 999,
    paddingLeft: 4,
    paddingRight: 10,
    paddingVertical: 4,
  },
  modalActions: { flexDirection: 'row', gap: 10, marginTop: 4 },
  modalBtn: { flex: 1, paddingVertical: 11, borderRadius: 10, alignItems: 'center' },
});

import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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

import { PersonAvatar } from '@/components/PersonAvatar';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { Palette, TabularNums } from '@/constants/theme';
import {
  createAssociation,
  listAssociationsForTarget,
  removeAssociation,
} from '@/db/repositories/collectionAndAssociationRepo';
import { listDocuments } from '@/db/repositories/documentRepo';
import {
  createOrganization,
  createPlace,
  deleteOrganization,
  deletePlace,
  listEventsForOrganization,
  listEventsForPlace,
  listOrganizations,
  listPlaces,
  updateOrganization,
  updatePlace,
} from '@/db/repositories/eventOrgPlaceRepo';
import { listPeople } from '@/db/repositories/peopleRepo';
import { listSavedItemsForTarget } from '@/db/repositories/savedItemRepo';
import type {
  Association,
  DocumentRecord,
  EventRecord,
  Organization,
  OrganizationType,
  Person,
  Place,
  SavedItem,
} from '@/domain/types';
import { navigateToTab } from '@/utils/navigation';
import { openExternalLink } from '@/utils/openLink';
import { useToast } from '@/state/ToastContext';
import { useActiveSession, useVault } from '@/state/VaultContext';
import { triggerSuccessHaptic } from '@/utils/haptics';

type DirectoryTab = 'organizations' | 'places';

type SelectedEntity =
  | { kind: 'organization'; item: Organization }
  | { kind: 'place'; item: Place };

const ORG_TYPES: OrganizationType[] = ['school', 'college', 'company', 'government', 'other'];

export default function OrgsPlacesScreen() {
  const params = useLocalSearchParams<{
    tab?: string;
    selectedId?: string;
    quick?: string;
    nonce?: string;
  }>();
  const session = useActiveSession();
  const { dataRevision, notifyDataChanged } = useVault();
  const { showToast } = useToast();
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const t = Palette[scheme];

  const [tab, setTab] = useState<DirectoryTab>(
    params.tab === 'places' ? 'places' : 'organizations'
  );
  const [orgs, setOrgs] = useState<Organization[]>([]);
  const [places, setPlaces] = useState<Place[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [linkCounts, setLinkCounts] = useState<Map<string, number>>(new Map());
  const [loaded, setLoaded] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [editingTarget, setEditingTarget] = useState<SelectedEntity | null>(null);
  const [name, setName] = useState('');
  const [orgType, setOrgType] = useState<OrganizationType>('company');
  const [addressText, setAddressText] = useState('');
  const [notes, setNotes] = useState('');

  const [selected, setSelected] = useState<SelectedEntity | null>(null);
  const [entityAssocs, setEntityAssocs] = useState<Association[]>([]);
  const [placeEvents, setPlaceEvents] = useState<EventRecord[]>([]);
  const [entitySavedItems, setEntitySavedItems] = useState<SavedItem[]>([]);
  const [linkPicker, setLinkPicker] = useState<'person' | 'document' | null>(null);
  const [linkQuery, setLinkQuery] = useState('');
  const [roleDraft, setRoleDraft] = useState('');

  const handledRouteRef = useRef<string | null>(null);

  const openEntityDetail = useCallback(
    async (entity: SelectedEntity) => {
      try {
        const [assocs, evs, saved] = await Promise.all([
          listAssociationsForTarget(session.db, entity.kind, entity.item.id),
          entity.kind === 'place'
            ? listEventsForPlace(session.db, entity.item.id)
            : listEventsForOrganization(session.db, entity.item.id),
          listSavedItemsForTarget(session.db, entity.kind, entity.item.id),
        ]);
        setSelected(entity);
        setEntityAssocs(assocs);
        setPlaceEvents(evs);
        setEntitySavedItems(saved);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Unable to load details', 'warning');
      }
    },
    [session.db, showToast]
  );

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [oList, pList, ppl, docs, countRows] = await Promise.all([
          listOrganizations(session.db),
          listPlaces(session.db),
          listPeople(session.db),
          listDocuments(session.db),
          session.db.getAllAsync<{ target_type: string; target_id: string; cnt: number }>(
            `SELECT target_type, target_id, COUNT(*) AS cnt
             FROM associations
             WHERE target_type IN ('organization', 'place')
             GROUP BY target_type, target_id`
          ),
        ]);
        const evCountRows = await session.db.getAllAsync<{ place_id: string; cnt: number }>(
          `SELECT place_id, COUNT(*) AS cnt FROM events WHERE place_id IS NOT NULL GROUP BY place_id`
        );
        if (!active) return;
        const counts = new Map<string, number>();
        for (const r of countRows) {
          counts.set(`${r.target_type}:${r.target_id}`, r.cnt);
        }
        for (const r of evCountRows) {
          const k = `place:${r.place_id}`;
          counts.set(k, (counts.get(k) ?? 0) + r.cnt);
        }
        setOrgs(oList);
        setPlaces(pList);
        setPeople(ppl);
        setDocuments(docs);
        setLinkCounts(counts);
        setLoaded(true);

        // Refresh open detail sheet if visible
        if (selected) {
          const freshItem =
            selected.kind === 'organization'
              ? oList.find((o) => o.id === selected.item.id)
              : pList.find((p) => p.id === selected.item.id);
          if (freshItem) {
            void openEntityDetail(
              selected.kind === 'organization'
                ? { kind: 'organization', item: freshItem as Organization }
                : { kind: 'place', item: freshItem as Place }
            );
          } else {
            setSelected(null);
          }
        }
      } catch (err) {
        if (active) {
          setLoaded(true);
          showToast(err instanceof Error ? err.message : 'Unable to load directory', 'warning');
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [session.db, dataRevision, showToast]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!loaded) return;
    const key = `${params.tab ?? ''}:${params.selectedId ?? ''}:${params.quick ?? ''}:${params.nonce ?? ''}`;
    if (key === ':::' || handledRouteRef.current === key) return;

    const timer = setTimeout(() => {
      handledRouteRef.current = key;
      if (params.tab === 'places') setTab('places');
      else if (params.tab === 'organizations') setTab('organizations');

      if (params.quick === 'create') {
        setEditingTarget(null);
        setName('');
        setAddressText('');
        setNotes('');
        setOrgType('company');
        setFormOpen(true);
        return;
      }

      if (params.selectedId) {
        const orgHit = orgs.find((o) => o.id === params.selectedId);
        if (orgHit) {
          setTab('organizations');
          void openEntityDetail({ kind: 'organization', item: orgHit });
          return;
        }
        const placeHit = places.find((p) => p.id === params.selectedId);
        if (placeHit) {
          setTab('places');
          void openEntityDetail({ kind: 'place', item: placeHit });
        }
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [loaded, params.tab, params.selectedId, params.quick, params.nonce, orgs, places, openEntityDetail]);

  const peopleMap = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);
  const docsMap = useMemo(() => new Map(documents.map((d) => [d.id, d])), [documents]);

  const openCreateForm = () => {
    setEditingTarget(null);
    setName('');
    setOrgType('company');
    setAddressText('');
    setNotes('');
    setFormOpen(true);
  };

  const openEditForm = (entity: SelectedEntity) => {
    setEditingTarget(entity);
    setName(entity.item.name);
    if (entity.kind === 'organization') {
      setOrgType(entity.item.orgType ?? 'other');
      setAddressText('');
    } else {
      setAddressText(entity.item.addressText ?? '');
    }
    setNotes(entity.item.notes ?? '');
    setFormOpen(true);
  };

  const handleSaveForm = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      showToast('Enter a name first', 'warning');
      return;
    }
    try {
      if (editingTarget) {
        if (editingTarget.kind === 'organization') {
          const updated = await updateOrganization(session.db, editingTarget.item.id, {
            name: trimmed,
            orgType,
            notes: notes.trim() || null,
          });
          if (updated && selected?.kind === 'organization' && selected.item.id === updated.id) {
            setSelected({ kind: 'organization', item: updated });
          }
        } else {
          const updated = await updatePlace(session.db, editingTarget.item.id, {
            name: trimmed,
            addressText: addressText.trim() || null,
            notes: notes.trim() || null,
          });
          if (updated && selected?.kind === 'place' && selected.item.id === updated.id) {
            setSelected({ kind: 'place', item: updated });
          }
        }
        showToast(`Updated "${trimmed}"`, 'success');
      } else if (tab === 'organizations') {
        await createOrganization(session.db, {
          name: trimmed,
          orgType,
          notes: notes.trim() || null,
        });
        showToast(`Saved "${trimmed}"`, 'success');
      } else {
        await createPlace(session.db, {
          name: trimmed,
          addressText: addressText.trim() || null,
          notes: notes.trim() || null,
        });
        showToast(`Saved "${trimmed}"`, 'success');
      }
      setFormOpen(false);
      setEditingTarget(null);
      triggerSuccessHaptic();
      notifyDataChanged();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to save', 'warning');
    }
  };

  const handleDeleteEntity = (entity: SelectedEntity) => {
    Alert.alert(
      `Delete "${entity.item.name}"?`,
      entity.kind === 'place'
        ? 'Removes this place and unlinks it from events, people, and documents.'
        : 'Removes this organization and unlinks it from people and documents.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              if (entity.kind === 'organization') {
                await deleteOrganization(session.db, entity.item.id);
              } else {
                await deletePlace(session.db, entity.item.id);
              }
              setSelected(null);
              notifyDataChanged();
              showToast(`Removed "${entity.item.name}"`);
            } catch (err) {
              showToast(err instanceof Error ? err.message : 'Delete failed', 'warning');
            }
          },
        },
      ]
    );
  };

  const personLinks = entityAssocs.filter((a) => a.sourceType === 'person');
  const docLinks = entityAssocs.filter((a) => a.sourceType === 'document');
  const existingPersonIds = new Set(personLinks.map((a) => a.sourceId));
  const existingDocIds = new Set(docLinks.map((a) => a.sourceId));
  const q = linkQuery.trim().toLowerCase();

  return (
    <View style={[styles.container, { backgroundColor: t.background }]}>
      <View style={styles.topRow}>
        <View style={[styles.segmentBar, { backgroundColor: t.surfaceMuted }]}>
          {(
            [
              { key: 'organizations', label: `Organizations (${orgs.length})` },
              { key: 'places', label: `Places (${places.length})` },
            ] as { key: DirectoryTab; label: string }[]
          ).map((item) => {
            const active = tab === item.key;
            return (
              <Pressable
                key={item.key}
                onPress={() => setTab(item.key)}
                style={[styles.segmentBtn, active && { backgroundColor: t.surface }]}>
                <Text
                  style={[
                    TabularNums,
                    { color: active ? t.text : t.textSecondary, fontSize: 13, fontWeight: '600' },
                  ]}>
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <Pressable
          onPress={openCreateForm}
          style={[styles.addBtn, { backgroundColor: t.accent }]}>
          <Ionicons name="add" size={19} color="#FFFFFF" />
        </Pressable>
      </View>

      {tab === 'organizations' ? (
        <FlatList
          data={orgs}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={
            loaded ? (
              <View style={styles.empty}>
                <Ionicons name="business-outline" size={34} color={t.textMuted} />
                <Text style={[styles.emptyTitle, { color: t.text }]}>No organizations</Text>
                <Text style={{ color: t.textSecondary, fontSize: 12.5, textAlign: 'center' }}>
                  Track schools, colleges, companies, and offices linked to people and records.
                </Text>
              </View>
            ) : undefined
          }
          renderItem={({ item }) => {
            const count = linkCounts.get(`organization:${item.id}`) ?? 0;
            return (
              <Pressable
                onPress={() => void openEntityDetail({ kind: 'organization', item })}
                style={({ pressed }) => [
                  styles.card,
                  { backgroundColor: t.surface, borderColor: t.border, opacity: pressed ? 0.72 : 1 },
                ]}>
                <View style={styles.cardHeader}>
                  <View style={[styles.iconBox, { backgroundColor: t.accentSoft }]}>
                    <Ionicons name="business-outline" size={17} color={t.accentText} />
                  </View>
                  <View style={{ flex: 1, gap: 1 }}>
                    <Text numberOfLines={1} style={[styles.cardTitle, { color: t.text }]}>
                      {item.name}
                    </Text>
                    <Text style={[{ color: t.textSecondary, fontSize: 12 }, TabularNums]}>
                      {(item.orgType ?? 'other').toUpperCase()}
                      {count > 0 ? ` · ${count} linked` : ''}
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={t.textMuted} />
                </View>
                {item.notes ? (
                  <Text numberOfLines={2} style={{ color: t.textSecondary, fontSize: 12.5 }}>
                    {item.notes}
                  </Text>
                ) : null}
              </Pressable>
            );
          }}
        />
      ) : (
        <FlatList
          data={places}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={
            loaded ? (
              <View style={styles.empty}>
                <Ionicons name="location-outline" size={34} color={t.textMuted} />
                <Text style={[styles.emptyTitle, { color: t.text }]}>No places</Text>
                <Text style={{ color: t.textSecondary, fontSize: 12.5, textAlign: 'center' }}>
                  Group events, people, and property records by hometown, venue, or address.
                </Text>
              </View>
            ) : undefined
          }
          renderItem={({ item }) => {
            const count = linkCounts.get(`place:${item.id}`) ?? 0;
            return (
              <Pressable
                onPress={() => void openEntityDetail({ kind: 'place', item })}
                style={({ pressed }) => [
                  styles.card,
                  { backgroundColor: t.surface, borderColor: t.border, opacity: pressed ? 0.72 : 1 },
                ]}>
                <View style={styles.cardHeader}>
                  <View style={[styles.iconBox, { backgroundColor: t.accentSoft }]}>
                    <Ionicons name="location-outline" size={17} color={t.accentText} />
                  </View>
                  <View style={{ flex: 1, gap: 1 }}>
                    <Text numberOfLines={1} style={[styles.cardTitle, { color: t.text }]}>
                      {item.name}
                    </Text>
                    <Text numberOfLines={1} style={[{ color: t.textSecondary, fontSize: 12 }, TabularNums]}>
                      {[item.addressText, count > 0 ? `${count} linked` : null]
                        .filter(Boolean)
                        .join(' · ') || 'Place'}
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={t.textMuted} />
                </View>
                {item.notes ? (
                  <Text numberOfLines={2} style={{ color: t.textSecondary, fontSize: 12.5 }}>
                    {item.notes}
                  </Text>
                ) : null}
              </Pressable>
            );
          }}
        />
      )}

      {/* Create / Edit Sheet */}
      <BottomSheetModal
        visible={formOpen}
        onClose={() => {
          setFormOpen(false);
          setEditingTarget(null);
        }}>
        <Text style={[styles.sheetTitle, { color: t.text }]}>
          {editingTarget
            ? editingTarget.kind === 'organization'
              ? 'Edit Organization'
              : 'Edit Place'
            : tab === 'organizations'
              ? 'Add Organization'
              : 'Add Place'}
        </Text>
        <TextInput
          value={name}
          onChangeText={setName}
          placeholder={
            (editingTarget ? editingTarget.kind === 'organization' : tab === 'organizations')
              ? 'Organization name *'
              : 'Place / venue name *'
          }
          placeholderTextColor={t.textMuted}
          autoFocus
          style={[styles.input, { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted }]}
        />
        {(editingTarget ? editingTarget.kind === 'organization' : tab === 'organizations') ? (
          <View style={styles.chipWrap}>
            {ORG_TYPES.map((ot) => {
              const active = orgType === ot;
              return (
                <Pressable
                  key={ot}
                  onPress={() => setOrgType(ot)}
                  style={[styles.chip, { backgroundColor: active ? t.accent : t.surfaceMuted }]}>
                  <Text style={{ color: active ? '#FFFFFF' : t.text, fontSize: 12, fontWeight: '600' }}>
                    {ot}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ) : (
          <TextInput
            value={addressText}
            onChangeText={setAddressText}
            placeholder="City or address (optional)"
            placeholderTextColor={t.textMuted}
            style={[styles.input, { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted }]}
          />
        )}
        <TextInput
          value={notes}
          onChangeText={setNotes}
          placeholder="Notes (optional)"
          placeholderTextColor={t.textMuted}
          multiline
          style={[
            styles.input,
            { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted, minHeight: 64 },
          ]}
        />
        <View style={styles.modalActions}>
          <Pressable
            onPress={() => {
              setFormOpen(false);
              setEditingTarget(null);
            }}
            style={[styles.modalBtn, { backgroundColor: t.surfaceMuted }]}>
            <Text style={{ color: t.text, fontWeight: '600' }}>Cancel</Text>
          </Pressable>
          <Pressable
            onPress={() => void handleSaveForm()}
            style={[styles.modalBtn, { backgroundColor: t.accent }]}>
            <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>Save</Text>
          </Pressable>
        </View>
      </BottomSheetModal>

      {/* Organization / Place Connected Detail Sheet */}
      <BottomSheetModal
        visible={Boolean(selected) && !formOpen && !linkPicker}
        onClose={() => setSelected(null)}>
        {selected ? (
          <>
            <View style={styles.detailTop}>
              <View style={[styles.iconBox, { backgroundColor: t.accentSoft }]}>
                <Ionicons
                  name={selected.kind === 'organization' ? 'business-outline' : 'location-outline'}
                  size={18}
                  color={t.accentText}
                />
              </View>
              <View style={{ flex: 1, gap: 1 }}>
                <Text style={[styles.sheetTitle, { color: t.text }]}>{selected.item.name}</Text>
                <Text style={{ color: t.textSecondary, fontSize: 12.5 }}>
                  {selected.kind === 'organization'
                    ? (selected.item.orgType ?? 'other').toUpperCase()
                    : selected.item.addressText || 'Place'}
                </Text>
              </View>
              <Pressable
                onPress={() => openEditForm(selected)}
                hitSlop={6}
                style={[styles.miniActionBtn, { backgroundColor: t.surfaceMuted }]}>
                <Ionicons name="create-outline" size={16} color={t.text} />
              </Pressable>
              <Pressable
                onPress={() => handleDeleteEntity(selected)}
                hitSlop={6}
                style={[styles.miniActionBtn, { backgroundColor: t.dangerSoft }]}>
                <Ionicons name="trash-outline" size={15} color={t.danger} />
              </Pressable>
            </View>

            {selected.item.notes ? (
              <Text style={{ color: t.textSecondary, fontSize: 13, lineHeight: 18 }}>
                {selected.item.notes}
              </Text>
            ) : null}

            {/* Linked People */}
            <View style={styles.sectionHeaderRow}>
              <Text style={[styles.sectionEyebrow, { color: t.textSecondary }]}>
                PEOPLE ({personLinks.length})
              </Text>
              <Pressable
                onPress={() => {
                  setLinkQuery('');
                  setRoleDraft('');
                  setLinkPicker('person');
                }}>
                <Text style={{ color: t.accentText, fontSize: 12, fontWeight: '600' }}>+ Person</Text>
              </Pressable>
            </View>
            {personLinks.length === 0 ? (
              <Text style={{ color: t.textMuted, fontSize: 12.5 }}>No people linked yet.</Text>
            ) : (
              personLinks.map((assoc) => {
                const p = peopleMap.get(assoc.sourceId);
                return (
                  <View key={assoc.id} style={[styles.linkRow, { backgroundColor: t.surfaceMuted }]}>
                    <Pressable
                      onPress={() => {
                        setSelected(null);
                        router.push(`/person/${assoc.sourceId}`);
                      }}
                      style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 9 }}>
                      <PersonAvatar
                        name={p?.displayName ?? '?'}
                        avatarAssetId={p?.avatarAssetId ?? null}
                        size={28}
                      />
                      <View style={{ flex: 1 }}>
                        <Text numberOfLines={1} style={{ color: t.text, fontWeight: '600', fontSize: 13.5 }}>
                          {p?.displayName ?? assoc.sourceId}
                        </Text>
                        {assoc.roleLabel ? (
                          <Text numberOfLines={1} style={{ color: t.textSecondary, fontSize: 11.5 }}>
                            {assoc.roleLabel}
                          </Text>
                        ) : null}
                      </View>
                    </Pressable>
                    <Pressable
                      onPress={async () => {
                        await removeAssociation(session.db, assoc.id);
                        setEntityAssocs((prev) => prev.filter((x) => x.id !== assoc.id));
                        notifyDataChanged();
                      }}
                      hitSlop={8}>
                      <Ionicons name="close-circle-outline" size={17} color={t.textMuted} />
                    </Pressable>
                  </View>
                );
              })
            )}

            {/* Linked Files */}
            <View style={styles.sectionHeaderRow}>
              <Text style={[styles.sectionEyebrow, { color: t.textSecondary }]}>
                FILES ({docLinks.length})
              </Text>
              <Pressable
                onPress={() => {
                  setLinkQuery('');
                  setLinkPicker('document');
                }}>
                <Text style={{ color: t.accentText, fontSize: 12, fontWeight: '600' }}>+ File</Text>
              </Pressable>
            </View>
            {docLinks.length === 0 ? (
              <Text style={{ color: t.textMuted, fontSize: 12.5 }}>No files linked yet.</Text>
            ) : (
              docLinks.map((assoc) => {
                const d = docsMap.get(assoc.sourceId);
                return (
                  <View key={assoc.id} style={[styles.linkRow, { backgroundColor: t.surfaceMuted }]}>
                    <Pressable
                      onPress={() => {
                        setSelected(null);
                        router.push(`/document/${assoc.sourceId}`);
                      }}
                      style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Ionicons name="document-text-outline" size={16} color={t.accentText} />
                      <Text numberOfLines={1} style={{ color: t.text, fontWeight: '600', fontSize: 13.5, flex: 1 }}>
                        {d?.title ?? assoc.sourceId}
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={async () => {
                        await removeAssociation(session.db, assoc.id);
                        setEntityAssocs((prev) => prev.filter((x) => x.id !== assoc.id));
                        notifyDataChanged();
                      }}
                      hitSlop={8}>
                      <Ionicons name="close-circle-outline" size={17} color={t.textMuted} />
                    </Pressable>
                  </View>
                );
              })
            )}

            {/* Events linked to Place or Organization */}
            <>
              <View style={styles.sectionHeaderRow}>
                <Text style={[styles.sectionEyebrow, { color: t.textSecondary }]}>
                  {selected.kind === 'place'
                    ? `EVENTS HERE (${placeEvents.length})`
                    : `EVENTS (${placeEvents.length})`}
                </Text>
                {selected.kind === 'place' ? (
                  <Pressable
                    onPress={() => {
                      const placeId = selected.item.id;
                      setSelected(null);
                      navigateToTab({
                        pathname: '/(tabs)/timeline',
                        params: { quick: 'event', placeId, nonce: String(Date.now()) },
                      });
                    }}>
                    <Text style={{ color: t.accentText, fontSize: 12, fontWeight: '600' }}>
                      + Event Here
                    </Text>
                  </Pressable>
                ) : null}
              </View>
              {placeEvents.length === 0 ? (
                <Text style={{ color: t.textMuted, fontSize: 12.5 }}>
                  {selected.kind === 'place'
                    ? 'No events assigned to this place yet.'
                    : 'No events linked to this organization yet.'}
                </Text>
              ) : (
                placeEvents.map((ev) => (
                  <Pressable
                    key={ev.id}
                    onPress={() => {
                      setSelected(null);
                      router.push(`/event/${ev.id}`);
                    }}
                    style={[styles.linkRow, { backgroundColor: t.surfaceMuted }]}>
                    <Ionicons name="calendar-outline" size={15} color={t.accentText} />
                    <Text style={{ color: t.text, fontWeight: '600', flex: 1, fontSize: 13.5 }}>
                      {ev.title}
                    </Text>
                    {ev.dateDisplay ? (
                      <Text style={[{ color: t.textSecondary, fontSize: 12 }, TabularNums]}>
                        {ev.dateDisplay}
                      </Text>
                    ) : null}
                  </Pressable>
                ))
              )}
            </>

            {/* Saved Links & Favorites */}
            <View style={styles.sectionHeaderRow}>
              <Text style={[styles.sectionEyebrow, { color: t.textSecondary }]}>
                LINKS & FAVORITES ({entitySavedItems.length})
              </Text>
              <Pressable
                onPress={() => {
                  const targetType = selected.kind;
                  const targetId = selected.item.id;
                  setSelected(null);
                  router.push({
                    pathname: '/explore/saved',
                    params: {
                      quick: 'create',
                      kind: 'link',
                      targetType,
                      targetId,
                      nonce: String(Date.now()),
                    },
                  });
                }}>
                <Text style={{ color: t.accentText, fontSize: 12, fontWeight: '600' }}>+ Link</Text>
              </Pressable>
            </View>
            {entitySavedItems.length === 0 ? (
              <Text style={{ color: t.textMuted, fontSize: 12.5 }}>
                No saved links attached yet.
              </Text>
            ) : (
              entitySavedItems.map((si) => (
                <Pressable
                  key={si.id}
                  onPress={() => {
                    if (si.url) {
                      void openExternalLink(si.url);
                    } else {
                      setSelected(null);
                      router.push({
                        pathname: '/explore/saved',
                        params: { selectedId: si.id, nonce: si.id },
                      });
                    }
                  }}
                  style={[styles.linkRow, { backgroundColor: t.surfaceMuted }]}>
                  <Ionicons
                    name={si.url ? 'link-outline' : 'star-outline'}
                    size={15}
                    color={t.accentText}
                  />
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={1} style={{ color: t.text, fontWeight: '600', fontSize: 13.5 }}>
                      {si.title}
                    </Text>
                    {si.subtitle ? (
                      <Text numberOfLines={1} style={{ color: t.textSecondary, fontSize: 11.5 }}>
                        {si.subtitle}
                      </Text>
                    ) : null}
                  </View>
                  <Ionicons
                    name={si.url ? 'open-outline' : 'chevron-forward'}
                    size={14}
                    color={t.accentText}
                  />
                </Pressable>
              ))
            )}
          </>
        ) : null}
      </BottomSheetModal>

      {/* Link Person / File to Selected Organization or Place */}
      <BottomSheetModal visible={Boolean(linkPicker && selected)} onClose={() => setLinkPicker(null)}>
        {selected && linkPicker ? (
          <>
            <Text style={[styles.sheetTitle, { color: t.text }]}>
              {linkPicker === 'person'
                ? `Link Person to ${selected.item.name}`
                : `Link File to ${selected.item.name}`}
            </Text>
            {linkPicker === 'person' ? (
              <TextInput
                value={roleDraft}
                onChangeText={setRoleDraft}
                placeholder="Role / relation (optional, e.g. Alumni, Engineer, Hometown)"
                placeholderTextColor={t.textMuted}
                style={[styles.input, { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted }]}
              />
            ) : null}
            <TextInput
              value={linkQuery}
              onChangeText={setLinkQuery}
              placeholder={linkPicker === 'person' ? 'Search people…' : 'Search files…'}
              placeholderTextColor={t.textMuted}
              style={[styles.input, { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted }]}
            />
            <ScrollView style={{ maxHeight: 260 }}>
              {linkPicker === 'person' ? (
                (() => {
                  const list = people.filter(
                    (p) =>
                      !existingPersonIds.has(p.id) && (!q || p.displayName.toLowerCase().includes(q))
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
                        const created = await createAssociation(session.db, {
                          sourceType: 'person',
                          sourceId: p.id,
                          targetType: selected.kind,
                          targetId: selected.item.id,
                          roleLabel: roleDraft.trim() || null,
                        });
                        setEntityAssocs((prev) => [created, ...prev]);
                        setLinkPicker(null);
                        notifyDataChanged();
                        showToast(`Linked ${p.displayName}`, 'success');
                      }}
                      style={[styles.pickRow, { borderBottomColor: t.border }]}>
                      <PersonAvatar name={p.displayName} avatarAssetId={p.avatarAssetId} size={30} />
                      <Text style={{ color: t.text, fontWeight: '500', flex: 1 }}>{p.displayName}</Text>
                    </Pressable>
                  ));
                })()
              ) : (
                (() => {
                  const list = documents.filter(
                    (d) => !existingDocIds.has(d.id) && (!q || d.title.toLowerCase().includes(q))
                  );
                  if (list.length === 0) {
                    return (
                      <Text style={{ color: t.textMuted, fontSize: 13, paddingVertical: 14, textAlign: 'center' }}>
                        No matching files to link
                      </Text>
                    );
                  }
                  return list.map((d) => (
                    <Pressable
                      key={d.id}
                      onPress={async () => {
                        const created = await createAssociation(session.db, {
                          sourceType: 'document',
                          sourceId: d.id,
                          targetType: selected.kind,
                          targetId: selected.item.id,
                        });
                        setEntityAssocs((prev) => [created, ...prev]);
                        setLinkPicker(null);
                        notifyDataChanged();
                        showToast(`Linked ${d.title}`, 'success');
                      }}
                      style={[styles.pickRow, { borderBottomColor: t.border }]}>
                      <Ionicons name="document-text-outline" size={18} color={t.accentText} />
                      <Text style={{ color: t.text, fontWeight: '500', flex: 1 }}>{d.title}</Text>
                    </Pressable>
                  ));
                })()
              )}
            </ScrollView>
          </>
        ) : null}
      </BottomSheetModal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  segmentBar: {
    flex: 1,
    flexDirection: 'row',
    borderRadius: 10,
    padding: 3,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 6,
    alignItems: 'center',
    borderRadius: 7,
  },
  addBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listContent: { paddingHorizontal: 14, paddingBottom: 24, gap: 8 },
  card: { borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, padding: 12, gap: 6 },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  iconBox: {
    width: 34,
    height: 34,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: { fontSize: 14.5, fontWeight: '600' },
  empty: { alignItems: 'center', paddingVertical: 44, paddingHorizontal: 24, gap: 6 },
  emptyTitle: { fontSize: 15, fontWeight: '600' },
  sheetTitle: { fontSize: 17, fontWeight: '700' },
  detailTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  miniActionBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
  },
  sectionEyebrow: { fontSize: 11, fontWeight: '700', letterSpacing: 0.6 },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    borderRadius: 10,
    gap: 10,
  },
  pickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 9,
    fontSize: 14,
  },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { borderRadius: 999, paddingHorizontal: 11, paddingVertical: 6 },
  modalActions: { flexDirection: 'row', gap: 8, marginTop: 4 },
  modalBtn: { flex: 1, paddingVertical: 11, borderRadius: 9, alignItems: 'center' },
});

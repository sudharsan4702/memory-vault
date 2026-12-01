import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, useColorScheme, View } from 'react-native';

import { PersonAvatar } from '@/components/PersonAvatar';
import { Palette, TabularNums } from '@/constants/theme';
import { describeOtherPersonsRole } from '@/domain/canvasGraph';
import { summarizeSavedShelves } from '@/domain/links';
import type {
  Association,
  EventRecord,
  Organization,
  Person,
  Place,
  Relationship,
  SavedItem,
  Workspace,
} from '@/domain/types';
import { getSavedCategoryIcon } from '@/utils/savedCategoryIcon';

const PREVIEW_CAP = 5;

interface PersonConnectionsSectionProps {
  person: Person;
  relationships: Relationship[];
  peopleById: Map<string, Person>;
  placeOrgLinks: Association[];
  orgsById: Map<string, Organization>;
  placesById: Map<string, Place>;
  events: EventRecord[];
  savedItems: SavedItem[];
  allWorkspaces: Workspace[];
  placedWorkspaceIds: Set<string>;
  onAddRelationship: () => void;
  onEditRelationship: (relationship: Relationship) => void;
  onDeleteRelationship: (relationshipId: string) => Promise<void>;
  onLinkPlaceOrOrg: () => void;
  onRemovePlaceOrOrg: (associationId: string) => Promise<void>;
  onToggleWorkspace: (workspace: Workspace, isCurrentlyPlaced: boolean) => Promise<void>;
  onViewOnCanvas?: () => void;
}

export function PersonConnectionsSection({
  person,
  relationships,
  peopleById,
  placeOrgLinks,
  orgsById,
  placesById,
  events,
  savedItems,
  allWorkspaces,
  placedWorkspaceIds,
  onAddRelationship,
  onEditRelationship,
  onDeleteRelationship,
  onLinkPlaceOrOrg,
  onRemovePlaceOrOrg,
  onToggleWorkspace,
  onViewOnCanvas,
}: PersonConnectionsSectionProps) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const t = Palette[scheme];
  const [expanded, setExpanded] = useState<{
    rels?: boolean;
    orgs?: boolean;
    events?: boolean;
    saved?: boolean;
  }>({});
  const toggleSection = (key: 'rels' | 'orgs' | 'events' | 'saved') => {
    setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const visibleRels = expanded.rels ? relationships : relationships.slice(0, PREVIEW_CAP);
  const visiblePlaceOrgs = expanded.orgs ? placeOrgLinks : placeOrgLinks.slice(0, PREVIEW_CAP);
  const visibleEvents = expanded.events ? events : events.slice(0, PREVIEW_CAP);
  const savedShelves = useMemo(() => summarizeSavedShelves(savedItems), [savedItems]);
  const visibleShelves = expanded.saved ? savedShelves : savedShelves.slice(0, PREVIEW_CAP);

  return (
    <View style={styles.wrapper}>
      <View style={styles.sectionHeaderRow}>
        <Text style={[styles.sectionHeader, { color: t.textSecondary }]}>RELATIONSHIPS</Text>
        <Pressable onPress={onAddRelationship}>
          <Text style={{ color: t.accentText, fontSize: 12, fontWeight: '600' }}>+ Connect</Text>
        </Pressable>
      </View>

      <View style={[styles.groupCard, { backgroundColor: t.surface, borderColor: t.border }]}>
        {relationships.length === 0 ? (
          <Text style={{ color: t.textMuted, fontSize: 13, padding: 13 }}>No connections</Text>
        ) : (
          <>
            {visibleRels.map((rel, idx) => {
              const otherId =
                rel.sourcePersonId === person.id ? rel.targetPersonId : rel.sourcePersonId;
              const other = peopleById.get(otherId);
              const roleLabel = describeOtherPersonsRole(rel, person.id);
              const subtitleParts = [
                roleLabel,
                rel.validFrom ? `Since ${rel.validFrom}` : null,
                !rel.isCurrent ? 'Past' : null,
                rel.notes,
              ].filter(Boolean);

              return (
                <View
                  key={rel.id}
                  style={[
                    styles.relRow,
                    (idx < visibleRels.length - 1 || relationships.length > PREVIEW_CAP) && {
                      borderBottomWidth: StyleSheet.hairlineWidth,
                      borderBottomColor: t.border,
                    },
                  ]}>
                  <Pressable
                    onPress={() => router.push(`/person/${otherId}`)}
                    style={styles.relTap}>
                    <PersonAvatar
                      name={other?.displayName ?? '?'}
                      avatarAssetId={other?.avatarAssetId ?? null}
                      size={34}
                    />
                    <View style={{ flex: 1, gap: 1 }}>
                      <Text style={[styles.relName, { color: t.text }]}>
                        {other?.displayName ?? 'Unknown'}
                      </Text>
                      <Text numberOfLines={1} style={[styles.relSub, { color: t.textSecondary }]}>
                        {subtitleParts.join(' · ')}
                      </Text>
                    </View>
                  </Pressable>
                  <Pressable
                    onPress={() => onEditRelationship(rel)}
                    hitSlop={8}
                    style={{ paddingHorizontal: 6 }}>
                    <Ionicons name="create-outline" size={16} color={t.textSecondary} />
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      Alert.alert(
                        'Remove Connection?',
                        `Disconnect from ${other?.displayName ?? 'this person'}?`,
                        [
                          { text: 'Cancel', style: 'cancel' },
                          {
                            text: 'Remove',
                            style: 'destructive',
                            onPress: () => void onDeleteRelationship(rel.id),
                          },
                        ]
                      );
                    }}
                    hitSlop={8}>
                    <Ionicons name="close-circle-outline" size={18} color={t.textMuted} />
                  </Pressable>
                </View>
              );
            })}
            {relationships.length > PREVIEW_CAP ? (
              <Pressable onPress={() => toggleSection('rels')} style={styles.showMoreRow}>
                <Text style={{ color: t.accentText, fontSize: 12.5, fontWeight: '600' }}>
                  {expanded.rels ? 'Show less' : `Show all (${relationships.length})`}
                </Text>
              </Pressable>
            ) : null}
          </>
        )}
      </View>

      <View style={[styles.sectionHeaderRow, { marginTop: 6 }]}>
        <Text style={[styles.sectionHeader, { color: t.textSecondary }]}>
          ORGANIZATIONS & PLACES
        </Text>
        <Pressable onPress={onLinkPlaceOrOrg}>
          <Text style={{ color: t.accentText, fontSize: 12, fontWeight: '600' }}>+ Link</Text>
        </Pressable>
      </View>
      <View style={[styles.groupCard, { backgroundColor: t.surface, borderColor: t.border }]}>
        {placeOrgLinks.length === 0 ? (
          <Text style={{ color: t.textMuted, fontSize: 13, padding: 13 }}>
            No linked schools, workplaces, or places
          </Text>
        ) : (
          <>
            {visiblePlaceOrgs.map((assoc, idx) => {
              const isOrg = assoc.targetType === 'organization';
              const title = isOrg
                ? orgsById.get(assoc.targetId)?.name
                : placesById.get(assoc.targetId)?.name;
              return (
                <View
                  key={assoc.id}
                  style={[
                    styles.relRow,
                    (idx < visiblePlaceOrgs.length - 1 || placeOrgLinks.length > PREVIEW_CAP) && {
                      borderBottomWidth: StyleSheet.hairlineWidth,
                      borderBottomColor: t.border,
                    },
                  ]}>
                  <Pressable
                    onPress={() =>
                      router.push({
                        pathname: '/explore/orgs-places',
                        params: {
                          tab: isOrg ? 'organizations' : 'places',
                          selectedId: assoc.targetId,
                          nonce: String(Date.now()),
                        },
                      })
                    }
                    style={styles.relTap}>
                    <View style={[styles.orgIconWrap, { backgroundColor: t.accentSoft }]}>
                      <Ionicons
                        name={isOrg ? 'business-outline' : 'location-outline'}
                        size={16}
                        color={t.accentText}
                      />
                    </View>
                    <View style={{ flex: 1, gap: 1 }}>
                      <Text style={[styles.relName, { color: t.text }]}>
                        {title ?? (isOrg ? 'Linked organization' : 'Linked place')}
                      </Text>
                      <Text numberOfLines={1} style={[styles.relSub, { color: t.textSecondary }]}>
                        {assoc.roleLabel || (isOrg ? 'Organization' : 'Place')}
                      </Text>
                    </View>
                  </Pressable>
                  <Pressable onPress={() => void onRemovePlaceOrOrg(assoc.id)} hitSlop={8}>
                    <Ionicons name="close-circle-outline" size={18} color={t.textMuted} />
                  </Pressable>
                </View>
              );
            })}
            {placeOrgLinks.length > PREVIEW_CAP ? (
              <Pressable onPress={() => toggleSection('orgs')} style={styles.showMoreRow}>
                <Text style={{ color: t.accentText, fontSize: 12.5, fontWeight: '600' }}>
                  {expanded.orgs ? 'Show less' : `Show all (${placeOrgLinks.length})`}
                </Text>
              </Pressable>
            ) : null}
          </>
        )}
      </View>

      <View style={[styles.sectionHeaderRow, { marginTop: 6 }]}>
        <Text style={[styles.sectionHeader, { color: t.textSecondary }]}>
          EVENTS & MEMORIES
        </Text>
      </View>
      <View style={[styles.groupCard, { backgroundColor: t.surface, borderColor: t.border }]}>
        {events.length === 0 ? (
          <Text style={{ color: t.textMuted, fontSize: 13, padding: 13 }}>
            No linked events or memories
          </Text>
        ) : (
          <>
            {visibleEvents.map((ev, idx) => {
              const typeLabel = ev.eventType
                ? `${ev.eventType.charAt(0).toUpperCase()}${ev.eventType.slice(1)}`
                : 'Event';
              return (
                <Pressable
                  key={ev.id}
                  onPress={() => router.push(`/event/${ev.id}`)}
                  style={[
                    styles.relRow,
                    (idx < visibleEvents.length - 1 || events.length > PREVIEW_CAP) && {
                      borderBottomWidth: StyleSheet.hairlineWidth,
                      borderBottomColor: t.border,
                    },
                  ]}>
                  <View style={styles.relTap}>
                    <View style={[styles.orgIconWrap, { backgroundColor: t.accentSoft }]}>
                      <Ionicons
                        name={ev.eventType === 'memory' ? 'sparkles-outline' : 'calendar-outline'}
                        size={16}
                        color={t.accentText}
                      />
                    </View>
                    <View style={{ flex: 1, gap: 1 }}>
                      <Text numberOfLines={1} style={[styles.relName, { color: t.text }]}>
                        {ev.title}
                      </Text>
                      <Text numberOfLines={1} style={[styles.relSub, { color: t.textSecondary }]}>
                        {[ev.dateDisplay || 'Undated', typeLabel].join(' · ')}
                      </Text>
                    </View>
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={t.textMuted} />
                </Pressable>
              );
            })}
            {events.length > PREVIEW_CAP ? (
              <Pressable onPress={() => toggleSection('events')} style={styles.showMoreRow}>
                <Text style={{ color: t.accentText, fontSize: 12.5, fontWeight: '600' }}>
                  {expanded.events ? 'Show less' : `Show all (${events.length})`}
                </Text>
              </Pressable>
            ) : null}
          </>
        )}
      </View>

      <View style={[styles.sectionHeaderRow, { marginTop: 6 }]}>
        <Text style={[styles.sectionHeader, { color: t.textSecondary }]}>FAVORITES & LINKS</Text>
        <View style={{ flexDirection: 'row', gap: 12 }}>
          {savedItems.length > 0 ? (
            <Pressable
              onPress={() =>
                router.push({
                  pathname: '/explore/saved',
                  params: {
                    targetType: 'person',
                    targetId: person.id,
                    nonce: String(Date.now()),
                  },
                })
              }>
              <Text style={{ color: t.textSecondary, fontSize: 12, fontWeight: '600' }}>
                All ({savedItems.length})
              </Text>
            </Pressable>
          ) : null}
          <Pressable
            onPress={() =>
              router.push({
                pathname: '/explore/saved',
                params: {
                  quick: 'create',
                  kind: 'link',
                  targetType: 'person',
                  targetId: person.id,
                  nonce: String(Date.now()),
                },
              })
            }>
            <Text style={{ color: t.accentText, fontSize: 12, fontWeight: '600' }}>+ Add</Text>
          </Pressable>
        </View>
      </View>
      <View style={[styles.groupCard, { backgroundColor: t.surface, borderColor: t.border }]}>
        {savedShelves.length === 0 ? (
          <Text style={{ color: t.textMuted, fontSize: 13, padding: 13 }}>
            No linked favorites or web links
          </Text>
        ) : (
          <>
            {visibleShelves.map((shelf, idx) => (
              <Pressable
                key={shelf.category}
                onPress={() =>
                  router.push({
                    pathname: '/explore/saved',
                    params: {
                      targetType: 'person',
                      targetId: person.id,
                      shelf: shelf.category,
                      nonce: `${person.id}:${shelf.category}:${Date.now()}`,
                    },
                  })
                }
                style={[
                  styles.relRow,
                  (idx < visibleShelves.length - 1 || savedShelves.length > PREVIEW_CAP) && {
                    borderBottomWidth: StyleSheet.hairlineWidth,
                    borderBottomColor: t.border,
                  },
                ]}>
                <View style={styles.relTap}>
                  <View style={[styles.orgIconWrap, { backgroundColor: t.accentSoft }]}>
                    <Ionicons
                      name={getSavedCategoryIcon(shelf.category, shelf.dominantKind)}
                      size={16}
                      color={t.accentText}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={1} style={[styles.relName, { color: t.text }]}>
                      {shelf.category}
                    </Text>
                  </View>
                </View>
                <View style={styles.shelfRight}>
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
                </View>
              </Pressable>
            ))}
            {savedShelves.length > PREVIEW_CAP ? (
              <Pressable onPress={() => toggleSection('saved')} style={styles.showMoreRow}>
                <Text style={{ color: t.accentText, fontSize: 12.5, fontWeight: '600' }}>
                  {expanded.saved ? 'Show less' : `Show all shelves (${savedShelves.length})`}
                </Text>
              </Pressable>
            ) : null}
          </>
        )}
      </View>

      <View style={[styles.sectionHeaderRow, { marginTop: 6 }]}>
        <Text style={[styles.sectionHeader, { color: t.textSecondary }]}>WORKSPACES</Text>
        {onViewOnCanvas && placedWorkspaceIds.size > 0 ? (
          <Pressable onPress={onViewOnCanvas}>
            <Text style={{ color: t.accentText, fontSize: 12, fontWeight: '600' }}>
              View on Canvas
            </Text>
          </Pressable>
        ) : null}
      </View>
      <View style={[styles.groupCard, { backgroundColor: t.surface, borderColor: t.border }]}>
        <View style={styles.chipWrap}>
          {allWorkspaces.map((ws) => {
            const active = placedWorkspaceIds.has(ws.id);
            return (
              <Pressable
                key={ws.id}
                onPress={() => void onToggleWorkspace(ws, active)}
                style={[
                  styles.wsChip,
                  {
                    backgroundColor: active ? t.accent : t.surfaceMuted,
                  },
                ]}>
                <Ionicons
                  name={active ? 'checkmark' : 'add'}
                  size={13}
                  color={active ? '#FFFFFF' : t.textSecondary}
                />
                <Text
                  style={{
                    color: active ? '#FFFFFF' : t.text,
                    fontSize: 12.5,
                    fontWeight: '600',
                  }}>
                  {ws.name}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { gap: 8 },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  sectionHeader: { fontSize: 11, fontWeight: '700', letterSpacing: 0.6 },
  groupCard: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  relRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  relTap: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  orgIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  relName: { fontSize: 14.5, fontWeight: '600' },
  relSub: { fontSize: 12 },
  shelfRight: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  countPill: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  showMoreRow: { paddingVertical: 10, alignItems: 'center' },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, padding: 12 },
  wsChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
});

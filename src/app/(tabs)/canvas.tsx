import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { SafeAreaView } from 'react-native-safe-area-context';

import { type CanvasMode, PeopleCanvas } from '@/canvas/PeopleCanvas';
import { PersonAvatar } from '@/components/PersonAvatar';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { FuzzyDateInput } from '@/components/ui/FuzzyDateInput';
import { type QuickAddActionKey, QuickAddSheet } from '@/components/ui/QuickAddSheet';
import { Palette, TabularNums } from '@/constants/theme';
import {
  createPerson,
  listPeople,
} from '@/db/repositories/peopleRepo';
import { getSelfPersonId } from '@/db/repositories/vaultMetaRepo';
import {
  findPresetForRelationship,
  RELATIONSHIP_PRESETS,
  type RelationshipPreset,
} from '@/components/person/factPresets';
import {
  createRelationship,
  deleteRelationship,
  listAllRelationships,
  updateRelationship,
} from '@/db/repositories/relationshipRepo';
import {
  createWorkspace,
  deleteWorkspace,
  hideRelationshipInWorkspace,
  listHiddenRelationshipIds,
  listWorkspaceNodes,
  listWorkspaces,
  moveWorkspaceNode,
  placePersonOnWorkspace,
  removePersonFromWorkspace,
  unhideRelationshipInWorkspace,
  updateWorkspaceNodeGroup,
  updateWorkspaceViewport,
} from '@/db/repositories/workspaceRepo';
import {
  buildWorkspaceCanvasEdges,
  describeOtherPersonsRole,
  describeRelationshipBetween,
} from '@/domain/canvasGraph';
import type {
  Person,
  Relationship,
  Workspace,
  WorkspaceCanvasEdge,
  WorkspaceNode,
} from '@/domain/types';
import { useToast } from '@/state/ToastContext';
import { useActiveSession, useVault } from '@/state/VaultContext';
import { triggerLightHaptic, triggerMediumHaptic, triggerSuccessHaptic } from '@/utils/haptics';

export default function CanvasScreen() {
  const params = useLocalSearchParams<{
    focusPersonId?: string;
    workspaceId?: string;
    nonce?: string;
  }>();
  const session = useActiveSession();
  const { revisions, notifyDataChanged } = useVault();
  const { showToast } = useToast();
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const t = Palette[scheme];

  const [loaded, setLoaded] = useState(false);
  const handledFocusKeyRef = useRef<string | null>(null);
  const focusSeqRef = useRef(0);

  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string | null>(null);
  const [nodes, setNodes] = useState<WorkspaceNode[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [relationships, setRelationships] = useState<Relationship[]>([]);
  const [hiddenRelIds, setHiddenRelIds] = useState<Set<string>>(new Set());

  const [mode, setMode] = useState<CanvasMode>('explore');
  const [connectSource, setConnectSource] = useState<Person | null>(null);
  const [focusTarget, setFocusTarget] = useState<{ x: number; y: number; nonce: number } | null>(
    null
  );
  const [fitAllNonce, setFitAllNonce] = useState(0);
  const [resetZoomNonce, setResetZoomNonce] = useState(0);
  const [zoomStepRequest, setZoomStepRequest] = useState<{ nonce: number; factor: number } | null>(
    null
  );
  const [liveZoom, setLiveZoom] = useState(1);
  const [selfPersonId, setSelfPersonId] = useState<string | null>(null);

  // Modals / Sheets
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [addPersonModal, setAddPersonModal] = useState(false);
  const [tapPlaceCoords, setTapPlaceCoords] = useState<{ x: number; y: number } | null>(null);
  const [quickPersonName, setQuickPersonName] = useState('');
  const [workspaceModal, setWorkspaceModal] = useState(false);
  const [newWorkspaceName, setNewWorkspaceName] = useState('');
  const [jumpModal, setJumpModal] = useState(false);
  const [selectedEdge, setSelectedEdge] = useState<WorkspaceCanvasEdge | null>(null);
  const [editNodeTarget, setEditNodeTarget] = useState<{
    person: Person;
    node: WorkspaceNode;
  } | null>(null);
  const [nodeGroupDraft, setNodeGroupDraft] = useState('');
  const [newRelPair, setNewRelPair] = useState<{ a: Person; b: Person } | null>(null);
  const [editingRel, setEditingRel] = useState<Relationship | null>(null);
  const [newRelPreset, setNewRelPreset] = useState<RelationshipPreset>(RELATIONSHIP_PRESETS[0]);
  const [newRelIsCurrent, setNewRelIsCurrent] = useState(true);
  const [newRelNotes, setNewRelNotes] = useState('');
  const [newRelValidFrom, setNewRelValidFrom] = useState('');

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [wsList, allPeople, allRels, selfId] = await Promise.all([
          listWorkspaces(session.db),
          listPeople(session.db),
          listAllRelationships(session.db),
          getSelfPersonId(session.db),
        ]);
        if (!active) return;
        setWorkspaces(wsList);
        setPeople(allPeople);
        setRelationships(allRels);
        setSelfPersonId(selfId);

        const resolvedWs =
          (activeWorkspaceId ? wsList.find((w) => w.id === activeWorkspaceId) : undefined) ??
          wsList[0] ??
          null;
        const resolvedWsId = resolvedWs?.id ?? null;

        if (resolvedWsId && resolvedWsId !== activeWorkspaceId) {
          setActiveWorkspaceId(resolvedWsId);
        }

        if (resolvedWsId) {
          const [wsNodes, hidden] = await Promise.all([
            listWorkspaceNodes(session.db, resolvedWsId),
            listHiddenRelationshipIds(session.db, resolvedWsId),
          ]);
          if (!active) return;
          setNodes(wsNodes);
          setHiddenRelIds(hidden);
          setLiveZoom(resolvedWs?.viewportZoom ?? 1);
        } else {
          setNodes([]);
          setHiddenRelIds(new Set());
        }
        setLoaded(true);
      } catch (err) {
        if (active) {
          setLoaded(true);
          showToast(err instanceof Error ? err.message : 'Unable to load canvas', 'warning');
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [session.db, activeWorkspaceId, revisions.canvas, revisions.people, showToast]);

  useEffect(() => {
    if (!loaded || !params.focusPersonId) return;
    const key = `${params.workspaceId ?? ''}:${params.focusPersonId}:${params.nonce ?? ''}`;
    if (handledFocusKeyRef.current === key) return;

    if (
      params.workspaceId &&
      params.workspaceId !== activeWorkspaceId &&
      workspaces.some((w) => w.id === params.workspaceId)
    ) {
      const targetWs = params.workspaceId;
      const timer = setTimeout(() => setActiveWorkspaceId(targetWs), 0);
      return () => clearTimeout(timer);
    }

    const match = nodes.find((n) => n.personId === params.focusPersonId);
    if (!match) return;
    const timer = setTimeout(() => {
      handledFocusKeyRef.current = key;
      focusSeqRef.current += 1;
      setFocusTarget({ x: match.x, y: match.y, nonce: focusSeqRef.current });
    }, 0);
    return () => clearTimeout(timer);
  }, [loaded, params.focusPersonId, params.workspaceId, params.nonce, activeWorkspaceId, workspaces, nodes]);

  const activeWorkspace = useMemo(
    () => workspaces.find((w) => w.id === activeWorkspaceId) ?? null,
    [workspaces, activeWorkspaceId]
  );

  const peopleById = useMemo(() => {
    const map = new Map<string, Person>();
    for (const p of people) map.set(p.id, p);
    return map;
  }, [people]);

  const edges = useMemo(
    () =>
      buildWorkspaceCanvasEdges({
        nodes,
        relationships,
        relationshipFilter: activeWorkspace?.relationshipFilter,
        hiddenRelationshipIds: hiddenRelIds,
      }),
    [nodes, relationships, activeWorkspace?.relationshipFilter, hiddenRelIds]
  );

  const placedPersonIds = useMemo(() => new Set(nodes.map((n) => n.personId)), [nodes]);
  const unplacedPeople = useMemo(
    () => people.filter((p) => !placedPersonIds.has(p.id)),
    [people, placedPersonIds]
  );

  const handleViewportChange = useCallback(
    (vp: { x: number; y: number; zoom: number }) => {
      setLiveZoom(vp.zoom);
      if (!activeWorkspaceId) return;
      void updateWorkspaceViewport(session.db, activeWorkspaceId, vp);
    },
    [session.db, activeWorkspaceId]
  );

  const handleNodeMove = useCallback(
    (nodeId: string, x: number, y: number) => {
      setNodes((prev) => prev.map((n) => (n.id === nodeId ? { ...n, x, y } : n)));
      void moveWorkspaceNode(session.db, nodeId, x, y);
    },
    [session.db]
  );

  const handlePressNode = (person: Person, node: WorkspaceNode) => {
    if (mode === 'connect') {
      triggerLightHaptic();
      if (!connectSource) {
        setConnectSource(person);
        return;
      }
      if (connectSource.id === person.id) {
        setConnectSource(null);
        return;
      }
      setEditingRel(null);
      setNewRelPreset(RELATIONSHIP_PRESETS[0]);
      setNewRelIsCurrent(true);
      setNewRelValidFrom('');
      setNewRelNotes('');
      setNewRelPair({ a: connectSource, b: person });
      setConnectSource(null);
      setMode('explore');
      return;
    }

    if (mode === 'edit') {
      triggerLightHaptic();
      setNodeGroupDraft(node.groupLabel ?? '');
      setEditNodeTarget({ person, node });
      return;
    }

    router.push(`/person/${person.id}`);
  };

  const handlePlaceExistingPerson = async (person: Person) => {
    if (!activeWorkspaceId) return;
    const offset = nodes.length * 42;
    const x = tapPlaceCoords ? tapPlaceCoords.x : 180 + (offset % 180);
    const y = tapPlaceCoords ? tapPlaceCoords.y : 260 + Math.floor(nodes.length / 3) * 110;
    await placePersonOnWorkspace(session.db, {
      workspaceId: activeWorkspaceId,
      personId: person.id,
      x,
      y,
    });
    setTapPlaceCoords(null);
    setAddPersonModal(false);
    triggerSuccessHaptic();
    showToast(`Placed ${person.displayName}`, 'success');
    notifyDataChanged('canvas');
  };

  const handleQuickCreateAndPlace = async () => {
    const trimmed = quickPersonName.trim();
    if (!trimmed || !activeWorkspaceId) return;
    const created = await createPerson(session.db, { displayName: trimmed });
    const x = tapPlaceCoords ? tapPlaceCoords.x : 190 + (nodes.length % 3) * 90;
    const y = tapPlaceCoords ? tapPlaceCoords.y : 240 + Math.floor(nodes.length / 3) * 120;
    await placePersonOnWorkspace(session.db, {
      workspaceId: activeWorkspaceId,
      personId: created.id,
      x,
      y,
    });
    setQuickPersonName('');
    setTapPlaceCoords(null);
    setAddPersonModal(false);
    triggerSuccessHaptic();
    showToast(`Created & placed ${created.displayName}`, 'success');
    notifyDataChanged(['people', 'canvas', 'timeline']);
  };

  const handleTidyLayout = async () => {
    if (nodes.length < 2) return;
    // Arrange grouped clusters in spaced rows or clean grid when overlapping
    const sorted = [...nodes].sort((a, b) =>
      (a.groupLabel ?? '').localeCompare(b.groupLabel ?? '') || a.createdAt - b.createdAt
    );
    const cols = Math.max(2, Math.ceil(Math.sqrt(sorted.length)));
    const nextPositions = sorted.map((n, idx) => ({
      id: n.id,
      x: 100 + (idx % cols) * 145,
      y: 120 + Math.floor(idx / cols) * 145,
    }));
    const posMap = new Map(nextPositions.map((p) => [p.id, p]));
    setNodes((prev) =>
      prev.map((n) => {
        const next = posMap.get(n.id);
        return next ? { ...n, x: next.x, y: next.y } : n;
      })
    );
    await Promise.all(
      nextPositions.map((p) => moveWorkspaceNode(session.db, p.id, p.x, p.y))
    );
    setFitAllNonce((c) => c + 1);
    triggerMediumHaptic();
    showToast('Tidied node layout', 'success');
  };

  const handleSaveNewRelationship = async () => {
    if (!newRelPair) return;
    try {
      if (editingRel) {
        const subjectWasSource = editingRel.sourcePersonId === newRelPair.a.id;
        await updateRelationship(session.db, editingRel.id, {
          relationshipType: newRelPreset.relationshipType,
          sourceRole: subjectWasSource ? newRelPreset.sourceRole : newRelPreset.targetRole,
          targetRole: subjectWasSource ? newRelPreset.targetRole : newRelPreset.sourceRole,
          isDirected: newRelPreset.isDirected,
          isCurrent: newRelIsCurrent,
          validFrom: newRelValidFrom.trim() || null,
          notes: newRelNotes.trim() || null,
        });
        showToast('Relationship updated', 'success');
      } else {
        await createRelationship(session.db, {
          sourcePersonId: newRelPair.a.id,
          targetPersonId: newRelPair.b.id,
          relationshipType: newRelPreset.relationshipType,
          sourceRole: newRelPreset.sourceRole,
          targetRole: newRelPreset.targetRole,
          isDirected: newRelPreset.isDirected,
          isCurrent: newRelIsCurrent,
          validFrom: newRelValidFrom.trim() || null,
          notes: newRelNotes.trim() || null,
        });
        showToast('Relationship saved', 'success');
      }
      setNewRelPair(null);
      setEditingRel(null);
      setNewRelPreset(RELATIONSHIP_PRESETS[0]);
      setNewRelIsCurrent(true);
      setNewRelNotes('');
      setNewRelValidFrom('');
      triggerSuccessHaptic();
      notifyDataChanged(['people', 'canvas']);
    } catch (err) {
      Alert.alert('Save Error', err instanceof Error ? err.message : 'Unable to save relationship');
    }
  };

  const handleCreateWorkspace = async () => {
    const trimmed = newWorkspaceName.trim();
    if (!trimmed) return;
    try {
      const ws = await createWorkspace(session.db, { name: trimmed });
      setNewWorkspaceName('');
      setWorkspaceModal(false);
      setActiveWorkspaceId(ws.id);
      triggerSuccessHaptic();
      showToast(`Created "${trimmed}"`, 'success');
      notifyDataChanged('canvas');
    } catch (err) {
      Alert.alert('Workspace Error', err instanceof Error ? err.message : 'Unable to create workspace');
    }
  };

  const handleDeleteWorkspace = (ws: Workspace) => {
    if (workspaces.length <= 1) {
      Alert.alert('Cannot Delete', 'Keep at least one workspace canvas.');
      return;
    }
    Alert.alert(
      `Remove "${ws.name}" Workspace?`,
      'Only this workspace layout is removed. All people profiles, relationships, and documents stay completely intact.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete Workspace',
          style: 'destructive',
          onPress: async () => {
            try {
              await deleteWorkspace(session.db, ws.id);
              setActiveWorkspaceId(null);
              setWorkspaceModal(false);
              notifyDataChanged('canvas');
            } catch (err) {
              Alert.alert('Delete Error', err instanceof Error ? err.message : 'Unable to delete workspace');
            }
          },
        },
      ]
    );
  };

  const handleQuickAddSelect = (action: QuickAddActionKey) => {
    if (action === 'person') {
      setTapPlaceCoords(null);
      setTimeout(() => setAddPersonModal(true), 260);
    } else if (action === 'relationship') {
      setMode('connect');
      setConnectSource(null);
      showToast('Tap two people on canvas to connect');
    } else if (action === 'document') {
      router.navigate({
        pathname: '/(tabs)/documents',
        params: { quick: 'document', nonce: String(Date.now()) },
      });
    } else if (action === 'camera') {
      router.navigate({
        pathname: '/(tabs)/documents',
        params: { quick: 'camera', nonce: String(Date.now()) },
      });
    } else if (action === 'file') {
      router.navigate({
        pathname: '/(tabs)/documents',
        params: { quick: 'batch', nonce: String(Date.now()) },
      });
    } else if (action === 'bundle') {
      router.navigate({
        pathname: '/(tabs)/documents',
        params: { tab: 'collections', quick: 'bundle', nonce: String(Date.now()) },
      });
    } else if (action === 'event') {
      router.navigate({
        pathname: '/(tabs)/timeline',
        params: { quick: 'event', nonce: String(Date.now()) },
      });
    } else if (action === 'organization') {
      router.push({
        pathname: '/explore/orgs-places',
        params: { tab: 'organizations', quick: 'create', nonce: String(Date.now()) },
      });
    } else if (action === 'place') {
      router.push({
        pathname: '/explore/orgs-places',
        params: { tab: 'places', quick: 'create', nonce: String(Date.now()) },
      });
    } else if (action === 'saved') {
      router.push('/explore/saved');
    } else if (action === 'settings') {
      router.push('/vault/settings');
    }
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: t.background }]} edges={['top']}>
      {/* Brand Header & Workspace Strip */}
      <View style={[styles.topBar, { borderBottomColor: t.border, backgroundColor: t.background }]}>
        <View style={styles.brandRow}>
          <View style={styles.brandLeft}>
            <View style={[styles.brandBadge, { backgroundColor: t.accentSoft, borderColor: t.accent }]}>
              <Ionicons name="shield-checkmark" size={16} color={t.accentText} />
            </View>
            <Text style={[styles.brandTitle, { color: t.text }]}>Memory Vault</Text>
          </View>
          <View style={styles.toolbarRight}>
            <Pressable
              onPress={() => router.navigate('/(tabs)/search')}
              hitSlop={6}
              style={[styles.roundIconBtn, { backgroundColor: t.surface, borderColor: t.border }]}>
              <Ionicons name="search" size={16} color={t.text} />
            </Pressable>
            <Pressable
              onPress={() => setQuickAddOpen(true)}
              hitSlop={6}
              style={[styles.addAccentBtn, { backgroundColor: t.accent }]}>
              <Ionicons name="add" size={19} color="#FFFFFF" />
            </Pressable>
          </View>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.wsChips}>
          {workspaces.map((ws) => {
            const active = ws.id === activeWorkspaceId;
            return (
              <Pressable
                key={ws.id}
                onPress={() => {
                  setActiveWorkspaceId(ws.id);
                  setConnectSource(null);
                }}
                style={[
                  styles.wsChip,
                  {
                    backgroundColor: active ? t.accent : t.surface,
                    borderColor: active ? t.accent : t.border,
                  },
                ]}>
                <Text
                  style={[
                    styles.wsChipText,
                    { color: active ? '#FFFFFF' : t.textSecondary },
                  ]}>
                  {ws.name}
                </Text>
              </Pressable>
            );
          })}
          <Pressable
            onPress={() => setWorkspaceModal(true)}
            style={[
              styles.wsMoreChip,
              {
                backgroundColor: t.surface,
                borderColor: t.border,
              },
            ]}>
            <Ionicons name="chevron-down" size={14} color={t.textSecondary} />
          </Pressable>
        </ScrollView>

        {/* Toolbar */}
        <View style={styles.toolbar}>
          <View style={[styles.modeGroup, { backgroundColor: t.surface, borderColor: t.border }]}>
            {(['explore', 'edit', 'connect'] as CanvasMode[]).map((m) => {
              const active = mode === m;
              return (
                <Pressable
                  key={m}
                  onPress={() => {
                    setMode(m);
                    setConnectSource(null);
                  }}
                  style={[
                    styles.modeBtn,
                    active && { backgroundColor: m === 'edit' ? t.warning : t.accent },
                  ]}>
                  <Text
                    style={[
                      styles.modeBtnText,
                      { color: active ? (m === 'edit' ? t.onWarning : '#FFFFFF') : t.textSecondary },
                    ]}>
                    {m === 'explore' ? 'View' : m === 'edit' ? 'Move' : 'Link'}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.toolbarRight}>
            <Pressable
              onPress={() => setJumpModal(true)}
              style={[styles.toolIconBtn, { backgroundColor: t.surface, borderColor: t.border }]}>
              <Ionicons name="locate-outline" size={16} color={t.textSecondary} />
            </Pressable>
            <Pressable
              onPress={() => {
                setTapPlaceCoords(null);
                setAddPersonModal(true);
              }}
              style={[styles.toolIconBtn, { backgroundColor: t.surface, borderColor: t.border }]}>
              <Ionicons name="person-add-outline" size={15} color={t.accentText} />
            </Pressable>
          </View>
        </View>
      </View>

      {/* Freeform Canvas */}
      <View style={styles.canvasArea}>
        <PeopleCanvas
          workspaceId={activeWorkspaceId}
          selfPersonId={selfPersonId}
          nodes={nodes}
          peopleById={peopleById}
          edges={edges}
          mode={mode}
          connectSourcePersonId={connectSource?.id ?? null}
          selectedEdgePairKey={selectedEdge?.pairKey ?? null}
          initialViewport={{
            x: activeWorkspace?.viewportX ?? 0,
            y: activeWorkspace?.viewportY ?? 0,
            zoom: activeWorkspace?.viewportZoom ?? 1,
          }}
          focusTarget={focusTarget}
          fitAllNonce={fitAllNonce}
          resetZoomNonce={resetZoomNonce}
          zoomStepRequest={zoomStepRequest}
          onViewportChange={handleViewportChange}
          onNodeMove={handleNodeMove}
          onPressNode={handlePressNode}
          onPressEdge={setSelectedEdge}
          onTapEmptyWorld={(wx, wy) => {
            setTapPlaceCoords({ x: wx, y: wy });
            setAddPersonModal(true);
          }}
        />

        {mode !== 'explore' ? (
          <View pointerEvents="none" style={styles.bannerOverlay}>
            <View
              style={[
                styles.bannerPill,
                {
                  backgroundColor: mode === 'edit' ? t.warningSoft : t.accentSoft,
                  borderColor: mode === 'edit' ? t.warning : t.accent,
                },
              ]}>
              <Text
                numberOfLines={1}
                style={[styles.bannerText, { color: mode === 'edit' ? t.warning : t.accentText }]}>
                {mode === 'connect'
                  ? connectSource
                    ? `Tap someone to link with ${connectSource.displayName}`
                    : 'Tap two people to link'
                  : 'Drag to arrange · Tap space to add · Tap person to open'}
              </Text>
            </View>
          </View>
        ) : null}

        {/* Floating Canvas HUD */}
        {nodes.length > 0 ? (
          <>
            <View pointerEvents="box-none" style={styles.hudLeft}>
              <Pressable
                onPress={() => {
                  triggerLightHaptic();
                  setResetZoomNonce((c) => c + 1);
                }}
                style={[
                  styles.zoomBadgePill,
                  { backgroundColor: t.surface, borderColor: t.border },
                ]}>
                <Text style={[{ color: t.textSecondary, fontSize: 11.5, fontWeight: '600' }, TabularNums]}>
                  {Math.round(liveZoom * 100)}%
                </Text>
              </Pressable>
            </View>

            <View pointerEvents="box-none" style={styles.hudContainer}>
              {mode === 'edit' && nodes.length > 1 ? (
                <Pressable
                  onPress={() => void handleTidyLayout()}
                  style={[
                    styles.hudPill,
                    { backgroundColor: t.warningSoft, borderColor: t.warning },
                  ]}>
                  <Ionicons name="grid-outline" size={14} color={t.warning} />
                  <Text style={{ color: t.warning, fontSize: 12, fontWeight: '700' }}>Tidy</Text>
                </Pressable>
              ) : null}
              <Pressable
                onPress={() => {
                  triggerLightHaptic();
                  setZoomStepRequest((prev) => ({ nonce: (prev?.nonce ?? 0) + 1, factor: 1.28 }));
                }}
                style={[
                  styles.hudCircleBtn,
                  { backgroundColor: t.surface, borderColor: t.border },
                ]}>
                <Ionicons name="add" size={18} color={t.text} />
              </Pressable>
              <Pressable
                onPress={() => {
                  triggerLightHaptic();
                  setZoomStepRequest((prev) => ({ nonce: (prev?.nonce ?? 0) + 1, factor: 0.78 }));
                }}
                style={[
                  styles.hudCircleBtn,
                  { backgroundColor: t.surface, borderColor: t.border },
                ]}>
                <Ionicons name="remove" size={18} color={t.text} />
              </Pressable>
              <Pressable
                onPress={() => {
                  triggerLightHaptic();
                  setFitAllNonce((c) => c + 1);
                }}
                style={[
                  styles.hudCircleBtn,
                  { backgroundColor: t.surface, borderColor: t.border },
                ]}>
                <Ionicons name="locate-outline" size={17} color={t.accentText} />
              </Pressable>
            </View>
          </>
        ) : null}

        {loaded && nodes.length === 0 ? (
          <View pointerEvents="box-none" style={styles.emptyOverlay}>
            <View
              style={[
                styles.emptyCard,
                { backgroundColor: t.surface, borderColor: t.border },
              ]}>
              <Text style={[styles.emptyTitle, { color: t.text }]}>
                {activeWorkspace?.name ?? 'This group'} has no people yet
              </Text>
              <Text style={[styles.emptyBody, { color: t.textSecondary }]}>
                Add people to draw how family, friends, or colleagues are connected.
              </Text>
              <Pressable
                onPress={() => {
                  setTapPlaceCoords(null);
                  setAddPersonModal(true);
                }}
                style={[styles.primaryBtn, { backgroundColor: t.accent }]}>
                <Text style={styles.primaryBtnText}>Add Person</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
      </View>

      {/* Add / Place Person Sheet */}
      <BottomSheetModal
        visible={addPersonModal}
        onClose={() => {
          setAddPersonModal(false);
          setTapPlaceCoords(null);
          setQuickPersonName('');
        }}>
        <Text style={[styles.modalTitle, { color: t.text }]}>
          Place on {activeWorkspace?.name}
        </Text>
        <View style={styles.quickRow}>
          <TextInput
            value={quickPersonName}
            onChangeText={setQuickPersonName}
            placeholder="Quick-create new person…"
            placeholderTextColor={t.textMuted}
            style={[
              styles.quickInput,
              { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted },
            ]}
          />
          <Pressable
            onPress={() => void handleQuickCreateAndPlace()}
            style={[styles.quickAddBtn, { backgroundColor: t.accent }]}>
            <Text style={styles.primaryBtnText}>Create</Text>
          </Pressable>
        </View>
        <Text style={[styles.sectionLabel, { color: t.textSecondary }]}>
          Or place existing people ({unplacedPeople.length} available)
        </Text>
        <ScrollView style={{ maxHeight: 260 }} nestedScrollEnabled>
          {unplacedPeople.length === 0 ? (
            <Text style={{ color: t.textMuted, paddingVertical: 12 }}>
              Everyone in your directory is already on this canvas.
            </Text>
          ) : (
            unplacedPeople.map((item) => (
              <Pressable
                key={item.id}
                onPress={() => void handlePlaceExistingPerson(item)}
                style={[styles.pickRow, { borderBottomColor: t.border }]}>
                <PersonAvatar name={item.displayName} avatarAssetId={item.avatarAssetId} size={36} />
                <Text style={[styles.pickName, { color: t.text }]}>{item.displayName}</Text>
                <Ionicons name="add-circle-outline" size={20} color={t.accent} />
              </Pressable>
            ))
          )}
        </ScrollView>
        <Pressable
          onPress={() => {
            setAddPersonModal(false);
            setTapPlaceCoords(null);
            setQuickPersonName('');
          }}
          style={[styles.closeBtn, { backgroundColor: t.surfaceMuted }]}>
          <Text style={[styles.closeBtnText, { color: t.text }]}>Done</Text>
        </Pressable>
      </BottomSheetModal>

      {/* Search-to-Jump Sheet */}
      <BottomSheetModal visible={jumpModal} onClose={() => setJumpModal(false)}>
        <Text style={[styles.modalTitle, { color: t.text }]}>Jump to Person on Canvas</Text>
        <ScrollView style={{ maxHeight: 300 }} nestedScrollEnabled>
          {loaded && nodes.length === 0 ? (
            <Text style={{ color: t.textMuted }}>No people placed on this workspace yet.</Text>
          ) : (
            nodes.map((item) => {
              const person = peopleById.get(item.personId);
              if (!person) return null;
              return (
                <Pressable
                  key={item.id}
                  onPress={() => {
                    setFocusTarget({ x: item.x, y: item.y, nonce: Date.now() });
                    setJumpModal(false);
                  }}
                  style={[styles.pickRow, { borderBottomColor: t.border }]}>
                  <PersonAvatar
                    name={person.displayName}
                    avatarAssetId={person.avatarAssetId}
                    size={34}
                  />
                  <Text style={[styles.pickName, { color: t.text }]}>{person.displayName}</Text>
                  <Ionicons name="locate-outline" size={18} color={t.accent} />
                </Pressable>
              );
            })
          )}
        </ScrollView>
        <Pressable
          onPress={() => setJumpModal(false)}
          style={[styles.closeBtn, { backgroundColor: t.surfaceMuted }]}>
          <Text style={[styles.closeBtnText, { color: t.text }]}>Close</Text>
        </Pressable>
      </BottomSheetModal>

      {/* Bundled Edge Relationship Inspector Sheet */}
      <BottomSheetModal visible={Boolean(selectedEdge)} onClose={() => setSelectedEdge(null)}>
        {selectedEdge ? (
          <>
            <Text style={[styles.modalTitle, { color: t.text }]}>
              {peopleById.get(selectedEdge.personAId)?.displayName} ↔{' '}
              {peopleById.get(selectedEdge.personBId)?.displayName}
            </Text>
            <ScrollView style={{ maxHeight: 280 }}>
              {selectedEdge.relationships.map((rel) => {
                const personA = peopleById.get(selectedEdge.personAId);
                const personB = peopleById.get(selectedEdge.personBId);
                const label = personA
                  ? describeRelationshipBetween(rel, personA.id)
                  : rel.relationshipType;
                const otherRole = personA ? describeOtherPersonsRole(rel, personA.id) : label;
                const heading =
                  rel.isDirected && personA && personB
                    ? `${personB.displayName} is ${personA.displayName}'s ${otherRole}`
                    : `${rel.relationshipType.replace(/_/g, ' ')} (${label})`;
                return (
                  <View
                    key={rel.id}
                    style={[styles.relItem, { backgroundColor: t.surfaceMuted }]}>
                    <View style={styles.relHeader}>
                      <Text style={[styles.relType, { color: t.text, flex: 1 }]}>{heading}</Text>
                      <Text
                        style={[
                          styles.relStatus,
                          { color: rel.isCurrent ? t.success : t.textMuted },
                        ]}>
                        {rel.isCurrent ? 'Current' : 'Past'}
                      </Text>
                    </View>
                    {rel.validFrom || rel.validTo ? (
                      <Text style={[styles.relMeta, { color: t.textSecondary }]}>
                        {rel.validFrom ?? '?'} → {rel.validTo ?? 'Present'}
                      </Text>
                    ) : null}
                    {rel.notes ? (
                      <Text style={[styles.relMeta, { color: t.textSecondary }]}>
                        {rel.notes}
                      </Text>
                    ) : null}
                    <View style={styles.relItemActions}>
                      {personA && personB ? (
                        <Pressable
                          onPress={() => {
                            const flip = rel.targetPersonId === personA.id;
                            setSelectedEdge(null);
                            setEditingRel(rel);
                            setNewRelPreset(
                              findPresetForRelationship(
                                rel.relationshipType,
                                rel.sourceRole,
                                rel.targetRole,
                                flip
                              )
                            );
                            setNewRelIsCurrent(rel.isCurrent);
                            setNewRelValidFrom(rel.validFrom ?? '');
                            setNewRelNotes(rel.notes ?? '');
                            setTimeout(() => setNewRelPair({ a: personA, b: personB }), 260);
                          }}>
                          <Text style={{ color: t.accentText, fontSize: 12, fontWeight: '600' }}>
                            Edit
                          </Text>
                        </Pressable>
                      ) : null}
                      {activeWorkspaceId ? (
                        <Pressable
                          onPress={async () => {
                            await hideRelationshipInWorkspace(
                              session.db,
                              activeWorkspaceId,
                              rel.id
                            );
                            setSelectedEdge(null);
                            showToast('Hidden in this workspace');
                            notifyDataChanged('canvas');
                          }}>
                          <Text style={{ color: t.textSecondary, fontSize: 12, fontWeight: '600' }}>
                            Hide here
                          </Text>
                        </Pressable>
                      ) : null}
                      <Pressable
                        onPress={() => {
                          Alert.alert(
                            'Delete Relationship?',
                            'This removes the relationship record across all workspaces.',
                            [
                              { text: 'Cancel', style: 'cancel' },
                              {
                                text: 'Delete',
                                style: 'destructive',
                                onPress: async () => {
                                  await deleteRelationship(session.db, rel.id);
                                  setSelectedEdge(null);
                                  notifyDataChanged(['people', 'canvas']);
                                },
                              },
                            ]
                          );
                        }}>
                        <Text style={{ color: t.danger, fontSize: 12, fontWeight: '600' }}>
                          Delete
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                );
              })}
            </ScrollView>
            <Pressable
              onPress={() => {
                const a = peopleById.get(selectedEdge.personAId);
                const b = peopleById.get(selectedEdge.personBId);
                setSelectedEdge(null);
                if (a && b) {
                  setEditingRel(null);
                  setNewRelPreset(RELATIONSHIP_PRESETS[0]);
                  setNewRelIsCurrent(true);
                  setNewRelValidFrom('');
                  setNewRelNotes('');
                  setTimeout(() => setNewRelPair({ a, b }), 260);
                }
              }}
              style={[styles.primaryBtn, { backgroundColor: t.accent }]}>
              <Text style={styles.primaryBtnText}>Add Another Relationship</Text>
            </Pressable>
            <Pressable
              onPress={() => setSelectedEdge(null)}
              style={[styles.closeBtn, { backgroundColor: t.surfaceMuted }]}>
              <Text style={[styles.closeBtnText, { color: t.text }]}>Close</Text>
            </Pressable>
          </>
        ) : null}
      </BottomSheetModal>

      {/* Edit Node Actions & Cluster Group Sheet */}
      <BottomSheetModal visible={Boolean(editNodeTarget)} onClose={() => setEditNodeTarget(null)}>
        {editNodeTarget ? (
          <>
            <Text style={[styles.modalTitle, { color: t.text }]}>
              {editNodeTarget.person.displayName}
            </Text>
            <Text style={[styles.sectionLabel, { color: t.textSecondary }]}>
              Cluster Tag (this workspace only)
            </Text>
            <View style={styles.quickRow}>
              <TextInput
                value={nodeGroupDraft}
                onChangeText={setNodeGroupDraft}
                placeholder="e.g. Family, College, Work"
                placeholderTextColor={t.textMuted}
                style={[
                  styles.quickInput,
                  { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted },
                ]}
              />
              <Pressable
                onPress={async () => {
                  await updateWorkspaceNodeGroup(
                    session.db,
                    editNodeTarget.node.id,
                    nodeGroupDraft
                  );
                  setEditNodeTarget(null);
                  triggerSuccessHaptic();
                  showToast('Updated cluster label', 'success');
                  notifyDataChanged('canvas');
                }}
                style={[styles.quickAddBtn, { backgroundColor: t.accent }]}>
                <Text style={styles.primaryBtnText}>Save</Text>
              </Pressable>
            </View>
            <Pressable
              onPress={() => {
                const id = editNodeTarget.person.id;
                setEditNodeTarget(null);
                router.push(`/person/${id}`);
              }}
              style={[styles.actionBtn, { backgroundColor: t.surfaceMuted }]}>
              <Text style={[styles.actionBtnText, { color: t.text }]}>Open Profile</Text>
            </Pressable>
            <Pressable
              onPress={() => {
                const p = editNodeTarget.person;
                setEditNodeTarget(null);
                setMode('connect');
                setConnectSource(p);
              }}
              style={[styles.actionBtn, { backgroundColor: t.surfaceMuted }]}>
              <Text style={[styles.actionBtnText, { color: t.accentText }]}>
                Connect Relationship From Here
              </Text>
            </Pressable>
            <Pressable
              onPress={async () => {
                if (!activeWorkspaceId) return;
                await removePersonFromWorkspace(
                  session.db,
                  activeWorkspaceId,
                  editNodeTarget.person.id
                );
                setEditNodeTarget(null);
                showToast('Removed from workspace');
                notifyDataChanged('canvas');
              }}
              style={[styles.actionBtn, { backgroundColor: t.dangerSoft }]}>
              <Text style={[styles.actionBtnText, { color: t.danger }]}>
                Remove from This Workspace (Keeps Profile)
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setEditNodeTarget(null)}
              style={[styles.closeBtn, { backgroundColor: t.surfaceMuted }]}>
              <Text style={[styles.closeBtnText, { color: t.text }]}>Cancel</Text>
            </Pressable>
          </>
        ) : null}
      </BottomSheetModal>

      {/* Create / Edit Relationship Sheet */}
      <BottomSheetModal
        visible={Boolean(newRelPair)}
        onClose={() => {
          setNewRelPair(null);
          setEditingRel(null);
          setNewRelValidFrom('');
          setNewRelNotes('');
        }}>
        {newRelPair ? (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <Text style={[styles.modalTitle, { color: t.text, flex: 1 }]}>
                {editingRel ? 'Edit Relationship' : 'Connect People'}
              </Text>
              {newRelPreset.isDirected ? (
                <Pressable
                  onPress={() => setNewRelPair({ a: newRelPair.b, b: newRelPair.a })}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                    backgroundColor: t.accentSoft,
                    borderRadius: 999,
                    paddingHorizontal: 10,
                    paddingVertical: 5,
                  }}>
                  <Ionicons name="swap-horizontal" size={14} color={t.accentText} />
                  <Text style={{ color: t.accentText, fontSize: 11.5, fontWeight: '600' }}>
                    Swap
                  </Text>
                </Pressable>
              ) : null}
            </View>
            <Text style={{ color: t.textSecondary, fontSize: 13 }}>
              {newRelPair.b.displayName} is {newRelPair.a.displayName}&apos;s{' '}
              <Text style={{ color: t.text, fontWeight: '700' }}>{newRelPreset.label}</Text>
            </Text>
            <View style={styles.chipWrap}>
              {RELATIONSHIP_PRESETS.map((presetItem) => {
                const active = newRelPreset.key === presetItem.key;
                return (
                  <Pressable
                    key={presetItem.key}
                    onPress={() => setNewRelPreset(presetItem)}
                    style={[
                      styles.typeChip,
                      { backgroundColor: active ? t.accent : t.surfaceMuted },
                    ]}>
                    <Text style={{ color: active ? '#FFFFFF' : t.text, fontSize: 12, fontWeight: '600' }}>
                      {presetItem.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <View style={styles.chipWrap}>
              <Pressable
                onPress={() => setNewRelIsCurrent(true)}
                style={[styles.typeChip, { backgroundColor: newRelIsCurrent ? t.success : t.surfaceMuted }]}>
                <Text style={{ color: newRelIsCurrent ? t.onSuccess : t.text, fontSize: 12, fontWeight: '600' }}>
                  Current
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setNewRelIsCurrent(false)}
                style={[styles.typeChip, { backgroundColor: !newRelIsCurrent ? t.warning : t.surfaceMuted }]}>
                <Text style={{ color: !newRelIsCurrent ? t.onWarning : t.text, fontSize: 12, fontWeight: '600' }}>
                  Past
                </Text>
              </Pressable>
            </View>
            <FuzzyDateInput
              value={newRelValidFrom}
              onChangeText={setNewRelValidFrom}
              placeholder="Since (optional, e.g. 2018 or May 2021)"
            />
            <TextInput
              value={newRelNotes}
              onChangeText={setNewRelNotes}
              placeholder="Context note (optional)"
              placeholderTextColor={t.textMuted}
              style={[
                styles.quickInput,
                { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted },
              ]}
            />
            <Pressable
              onPress={() => void handleSaveNewRelationship()}
              style={[styles.primaryBtn, { backgroundColor: t.accent }]}>
              <Text style={styles.primaryBtnText}>
                {editingRel ? 'Update Relationship' : 'Save Relationship'}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => {
                setNewRelPair(null);
                setEditingRel(null);
                setNewRelValidFrom('');
                setNewRelNotes('');
              }}
              style={[styles.closeBtn, { backgroundColor: t.surfaceMuted }]}>
              <Text style={[styles.closeBtnText, { color: t.text }]}>Cancel</Text>
            </Pressable>
          </>
        ) : null}
      </BottomSheetModal>

      {/* Workspaces Manager Sheet */}
      <BottomSheetModal
        visible={workspaceModal}
        onClose={() => {
          setWorkspaceModal(false);
          setNewWorkspaceName('');
        }}>
        <Text style={[styles.modalTitle, { color: t.text }]}>Map Groups</Text>
        <View style={styles.quickRow}>
          <TextInput
            value={newWorkspaceName}
            onChangeText={setNewWorkspaceName}
            placeholder="New group name…"
            placeholderTextColor={t.textMuted}
            style={[
              styles.quickInput,
              { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted },
            ]}
          />
          <Pressable
            onPress={() => void handleCreateWorkspace()}
            style={[styles.quickAddBtn, { backgroundColor: t.accent }]}>
            <Text style={styles.primaryBtnText}>Add</Text>
          </Pressable>
        </View>
        <ScrollView style={{ maxHeight: 240 }}>
          {workspaces.map((ws) => (
            <View key={ws.id} style={[styles.pickRow, { borderBottomColor: t.border }]}>
              <Text style={[styles.pickName, { color: t.text }]}>{ws.name}</Text>
              <Pressable onPress={() => handleDeleteWorkspace(ws)}>
                <Ionicons name="trash-outline" size={18} color={t.danger} />
              </Pressable>
            </View>
          ))}
        </ScrollView>
        {activeWorkspaceId && hiddenRelIds.size > 0 ? (
          <View style={{ gap: 6, marginTop: 4 }}>
            <Text style={[styles.sectionLabel, { color: t.textSecondary }]}>
              Hidden links in {activeWorkspace?.name ?? 'this group'}
            </Text>
            <ScrollView style={{ maxHeight: 130 }}>
              {relationships
                .filter((r) => hiddenRelIds.has(r.id))
                .map((r) => {
                  const pA = peopleById.get(r.sourcePersonId)?.displayName ?? '?';
                  const pB = peopleById.get(r.targetPersonId)?.displayName ?? '?';
                  const role = r.targetRole || r.relationshipType.replace(/_/g, ' ');
                  return (
                    <View key={r.id} style={[styles.pickRow, { borderBottomColor: t.border }]}>
                      <Text numberOfLines={1} style={[styles.pickName, { color: t.text, fontSize: 13 }]}>
                        {pA} ↔ {pB} ({role})
                      </Text>
                      <Pressable
                        onPress={async () => {
                          await unhideRelationshipInWorkspace(session.db, activeWorkspaceId, r.id);
                          showToast('Restored connection', 'success');
                          notifyDataChanged('canvas');
                        }}>
                        <Text style={{ color: t.accentText, fontSize: 12, fontWeight: '600' }}>
                          Restore
                        </Text>
                      </Pressable>
                    </View>
                  );
                })}
            </ScrollView>
          </View>
        ) : null}
        <Pressable
          onPress={() => setWorkspaceModal(false)}
          style={[styles.closeBtn, { backgroundColor: t.surfaceMuted }]}>
          <Text style={[styles.closeBtnText, { color: t.text }]}>Done</Text>
        </Pressable>
      </BottomSheetModal>
      <QuickAddSheet
        visible={quickAddOpen}
        onClose={() => setQuickAddOpen(false)}
        onSelect={handleQuickAddSelect}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  topBar: { borderBottomWidth: StyleSheet.hairlineWidth, paddingBottom: 8 },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingTop: 6,
    paddingBottom: 8,
  },
  brandLeft: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  brandBadge: {
    width: 30,
    height: 30,
    borderRadius: 9,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandTitle: { fontSize: 18, fontWeight: '700', letterSpacing: -0.3 },
  roundIconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addAccentBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wsChips: { paddingHorizontal: 14, gap: 7 },
  wsChip: {
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
  },
  wsMoreChip: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wsChipText: { fontSize: 12.5, fontWeight: '600' },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingTop: 8,
  },
  modeGroup: {
    flexDirection: 'row',
    borderRadius: 9,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 3,
    gap: 2,
  },
  modeBtn: {
    paddingHorizontal: 11,
    paddingVertical: 4.5,
    borderRadius: 6.5,
  },
  modeBtnText: { fontSize: 12, fontWeight: '600' },
  toolbarRight: { flexDirection: 'row', gap: 6 },
  toolIconBtn: {
    width: 32,
    height: 32,
    borderRadius: 9,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bannerOverlay: {
    position: 'absolute',
    top: 10,
    left: 12,
    right: 12,
    alignItems: 'center',
  },
  bannerPill: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  bannerText: { fontSize: 11.5, fontWeight: '600', textAlign: 'center' },
  canvasArea: { flex: 1 },
  hudLeft: {
    position: 'absolute',
    left: 14,
    bottom: 14,
  },
  zoomBadgePill: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  hudContainer: {
    position: 'absolute',
    right: 14,
    bottom: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  hudCircleBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hudPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  emptyOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  emptyCard: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 16,
    gap: 8,
    maxWidth: 280,
    alignItems: 'center',
  },
  emptyTitle: { fontSize: 15, fontWeight: '700', textAlign: 'center' },
  emptyBody: { fontSize: 12.5, lineHeight: 18, textAlign: 'center' },
  primaryBtn: {
    borderRadius: 9,
    paddingHorizontal: 14,
    paddingVertical: 10,
    alignItems: 'center',
    alignSelf: 'stretch',
    marginTop: 2,
  },
  primaryBtnText: { color: '#FFFFFF', fontWeight: '600', fontSize: 14 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: { borderRadius: 18, borderWidth: 1, padding: 18, gap: 12 },
  modalTitle: { fontSize: 18, fontWeight: '700' },
  quickRow: { flexDirection: 'row', gap: 8 },
  quickInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
  },
  quickAddBtn: {
    borderRadius: 10,
    paddingHorizontal: 14,
    justifyContent: 'center',
  },
  sectionLabel: { fontSize: 12, fontWeight: '600' },
  pickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  pickName: { flex: 1, fontSize: 15, fontWeight: '500' },
  closeBtn: {
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
  },
  closeBtnText: { fontSize: 14, fontWeight: '600' },
  relItem: { borderRadius: 12, padding: 12, marginBottom: 8, gap: 4 },
  relHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  relType: { fontSize: 14, fontWeight: '700', textTransform: 'capitalize' },
  relStatus: { fontSize: 12, fontWeight: '600' },
  relMeta: { fontSize: 13 },
  relItemActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 6,
  },
  actionBtn: { borderRadius: 10, padding: 13, alignItems: 'center' },
  actionBtnText: { fontSize: 14, fontWeight: '600' },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  typeChip: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 },
});

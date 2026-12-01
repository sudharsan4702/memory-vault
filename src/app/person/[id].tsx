import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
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

import { FactEditorModal } from '@/components/person/FactEditorModal';
import { parseStructuredPayload } from '@/components/person/factPresets';
import { PersonAboutSection } from '@/components/person/PersonAboutSection';
import { PersonConnectionsSection } from '@/components/person/PersonConnectionsSection';
import { PersonRecordsSection } from '@/components/person/PersonRecordsSection';
import { RelationshipEditorModal } from '@/components/person/RelationshipEditorModal';
import { StructuredRecordModal } from '@/components/person/StructuredRecordModal';
import { PersonAvatar } from '@/components/PersonAvatar';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { LoadingState, NotFoundState } from '@/components/ui/LoadingState';
import { Palette } from '@/constants/theme';
import { goBackSafely, navigateToTab } from '@/utils/navigation';
import {
  createAssociation,
  listAssociationsForSource,
  listDocumentsForPersonWithProvenance,
  removeAssociation,
} from '@/db/repositories/collectionAndAssociationRepo';
import { getPhysicalAssetById, listDocuments } from '@/db/repositories/documentRepo';
import {
  createOrganization,
  createPlace,
  listEventsForPerson,
  listOrganizations,
  listPlaces,
} from '@/db/repositories/eventOrgPlaceRepo';
import { listSavedItemsForTarget } from '@/db/repositories/savedItemRepo';
import {
  addPersonFact,
  createPerson,
  deletePerson,
  deletePersonFact,
  getPersonById,
  listPeople,
  listPersonFacts,
  updatePerson,
  updatePersonFact,
} from '@/db/repositories/peopleRepo';
import {
  createRelationship,
  deleteRelationship,
  listRelationshipsForPerson,
  updateRelationship,
} from '@/db/repositories/relationshipRepo';
import { getSelfPersonId, setSelfPersonId } from '@/db/repositories/vaultMetaRepo';
import {
  listWorkspaces,
  listWorkspacesForPerson,
  placePersonOnWorkspace,
  removePersonFromWorkspace,
} from '@/db/repositories/workspaceRepo';
import type {
  Association,
  Category,
  DocumentRecord,
  EventRecord,
  FactType,
  Organization,
  Person,
  PersonFact,
  Place,
  Relationship,
  SavedItem,
  TransitiveDocumentLink,
  Workspace,
} from '@/domain/types';
import { deleteEncryptedBlobFromDisk, importAndEncryptAsset } from '@/security/assetStorage';
import {
  evictSessionAvatarCache,
  importNewDocumentFromLocalFile,
  pickDocumentFromDevice,
  pickImageFromGallery,
} from '@/services/fileService';
import { useToast } from '@/state/ToastContext';
import { useActiveSession, useVault } from '@/state/VaultContext';

type ProfileTab = 'about' | 'connections' | 'records';

export default function PersonProfileScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const session = useActiveSession();
  const { dataRevision, notifyDataChanged } = useVault();
  const { showToast } = useToast();
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const t = Palette[scheme];

  const [loadedId, setLoadedId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ProfileTab>('about');
  const [person, setPerson] = useState<Person | null>(null);
  const [isSelfProfile, setIsSelfProfile] = useState(false);
  const [facts, setFacts] = useState<PersonFact[]>([]);
  const [relationships, setRelationships] = useState<Relationship[]>([]);
  const [allPeople, setAllPeople] = useState<Person[]>([]);
  const [allWorkspaces, setAllWorkspaces] = useState<Workspace[]>([]);
  const [personWorkspaces, setPersonWorkspaces] = useState<Workspace[]>([]);
  const [directDocs, setDirectDocs] = useState<DocumentRecord[]>([]);
  const [viaEventDocs, setViaEventDocs] = useState<TransitiveDocumentLink[]>([]);
  const [docCategoriesById, setDocCategoriesById] = useState<Record<string, Category[]>>({});
  const [allDocs, setAllDocs] = useState<DocumentRecord[]>([]);

  const [editModal, setEditModal] = useState(false);
  const [editName, setEditName] = useState('');
  const [editNote, setEditNote] = useState('');

  const [factModalOpen, setFactModalOpen] = useState(false);
  const [editingFact, setEditingFact] = useState<PersonFact | null>(null);
  const [initialFactType, setInitialFactType] = useState<FactType | null>(null);

  const [structuredModalOpen, setStructuredModalOpen] = useState(false);
  const [editingStructuredFact, setEditingStructuredFact] = useState<PersonFact | null>(null);

  const [relModalOpen, setRelModalOpen] = useState(false);
  const [editingRel, setEditingRel] = useState<Relationship | null>(null);
  const [attachDocModal, setAttachDocModal] = useState(false);
  const [docSearch, setDocSearch] = useState('');
  const [placeOrgAssocs, setPlaceOrgAssocs] = useState<Association[]>([]);
  const [personEvents, setPersonEvents] = useState<EventRecord[]>([]);
  const [personSavedItems, setPersonSavedItems] = useState<SavedItem[]>([]);
  const [allOrgs, setAllOrgs] = useState<Organization[]>([]);
  const [allPlaces, setAllPlaces] = useState<Place[]>([]);
  const [orgPlaceModalOpen, setOrgPlaceModalOpen] = useState(false);
  const [orgPlaceSearch, setOrgPlaceSearch] = useState('');
  const [orgPlaceRole, setOrgPlaceRole] = useState('');

  useEffect(() => {
    if (!id) return;
    let active = true;
    (async () => {
      const [
        p,
        selfId,
        f,
        rels,
        ppl,
        allWs,
        pWs,
        docsProv,
        docsAll,
        pAssocs,
        evs,
        savedList,
        orgsList,
        placesList,
      ] = await Promise.all([
        getPersonById(session.db, id),
        getSelfPersonId(session.db),
        listPersonFacts(session.db, id),
        listRelationshipsForPerson(session.db, id),
        listPeople(session.db),
        listWorkspaces(session.db),
        listWorkspacesForPerson(session.db, id),
        listDocumentsForPersonWithProvenance(session.db, id),
        listDocuments(session.db),
        listAssociationsForSource(session.db, 'person', id),
        listEventsForPerson(session.db, id),
        listSavedItemsForTarget(session.db, 'person', id),
        listOrganizations(session.db),
        listPlaces(session.db),
      ]);
      if (!active) return;
      setPerson(p);
      setIsSelfProfile(selfId === id);
      setFacts(f);
      setRelationships(rels);
      setAllPeople(ppl);
      setAllWorkspaces(allWs);
      setPersonWorkspaces(pWs);
      setDirectDocs(docsProv.direct);
      setViaEventDocs(docsProv.viaEvents);
      setDocCategoriesById(docsProv.categoriesByDocId);
      setAllDocs(docsAll);
      setPlaceOrgAssocs(
        pAssocs.filter((a) => a.targetType === 'organization' || a.targetType === 'place')
      );
      setPersonEvents(evs);
      setPersonSavedItems(savedList);
      setAllOrgs(orgsList);
      setAllPlaces(placesList);
      if (p) {
        setEditName(p.displayName);
        setEditNote(p.summaryNote ?? '');
      }
      setLoadedId(id);
    })();
    return () => {
      active = false;
    };
  }, [id, session.db, dataRevision]);

  const loaded = Boolean(id && loadedId === id);

  const peopleMap = useMemo(() => new Map(allPeople.map((p) => [p.id, p])), [allPeople]);
  const orgsMap = useMemo(() => new Map(allOrgs.map((o) => [o.id, o])), [allOrgs]);
  const placesMap = useMemo(() => new Map(allPlaces.map((pl) => [pl.id, pl])), [allPlaces]);
  const otherPeople = useMemo(
    () => (person ? allPeople.filter((p) => p.id !== person.id) : []),
    [allPeople, person]
  );
  const placedWorkspaceIds = useMemo(
    () => new Set(personWorkspaces.map((w) => w.id)),
    [personWorkspaces]
  );
  const akaSubtitle = useMemo(() => {
    const altNames = facts
      .filter((f) => f.factType === 'alt_name' && f.isCurrent)
      .map((f) => f.valueText);
    return altNames.length > 0 ? `Also known as ${altNames.join(', ')}` : null;
  }, [facts]);

  const filteredLinkDocs = useMemo(() => {
    const q = docSearch.trim().toLowerCase();
    if (!q) return allDocs;
    return allDocs.filter((d) => d.title.toLowerCase().includes(q));
  }, [allDocs, docSearch]);

  if (!loaded) {
    return (
      <>
        <Stack.Screen options={{ title: '' }} />
        <LoadingState label="Loading profile…" />
      </>
    );
  }

  if (!person) {
    return (
      <>
        <Stack.Screen options={{ title: 'Person Profile' }} />
        <NotFoundState label="Person not found." />
      </>
    );
  }

  const totalConnectionsCount = relationships.length;
  const totalRecordsCount = directDocs.length + viaEventDocs.length;

  const handleChangeAvatar = async () => {
    try {
      const picked = await pickImageFromGallery();
      if (!picked) return;
      const oldAvatarId = person.avatarAssetId;
      const oldAvatarAsset = oldAvatarId
        ? await getPhysicalAssetById(session.db, oldAvatarId)
        : null;
      const stored = await importAndEncryptAsset({
        db: session.db,
        sourceUri: picked.uri,
        mimeType: picked.mimeType,
        masterKeyHex: session.masterKeyHex,
      });
      await updatePerson(session.db, person.id, { avatarAssetId: stored.asset.id });
      if (oldAvatarId && oldAvatarId !== stored.asset.id) {
        evictSessionAvatarCache(oldAvatarId);
        if (oldAvatarAsset) {
          const stillReferenced = await getPhysicalAssetById(session.db, oldAvatarId);
          if (!stillReferenced) {
            deleteEncryptedBlobFromDisk(oldAvatarAsset);
          }
        }
      }
      notifyDataChanged();
      showToast('Profile photo updated', 'success');
    } catch (err) {
      Alert.alert('Photo Error', err instanceof Error ? err.message : 'Unable to update photo');
    }
  };

  const handleSaveProfile = async () => {
    if (!editName.trim()) {
      showToast('Name cannot be empty', 'warning');
      return;
    }
    try {
      await updatePerson(session.db, person.id, {
        displayName: editName.trim(),
        summaryNote: editNote.trim() || null,
      });
      setEditModal(false);
      notifyDataChanged();
      showToast('Profile updated', 'success');
    } catch (err) {
      Alert.alert('Save Error', err instanceof Error ? err.message : 'Unable to update profile');
    }
  };

  const handleToggleSelf = async () => {
    try {
      const next = isSelfProfile ? null : person.id;
      await setSelfPersonId(session.db, next);
      notifyDataChanged();
      showToast(
        next ? 'Pinned as My Quick Wallet' : 'Removed from My Quick Wallet',
        'success'
      );
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Unable to update My Quick Wallet');
    }
  };

  const handleImportNewDocument = async () => {
    try {
      const picked = await pickDocumentFromDevice();
      if (!picked) return;
      const defaultTitle = picked.name.replace(/\.[^.]+$/, '');
      const { detail } = await importNewDocumentFromLocalFile({
        session,
        file: picked,
        title: defaultTitle || picked.name,
        linkTo: [{ targetType: 'person', targetId: person.id }],
      });
      notifyDataChanged();
      showToast('Document encrypted & attached', 'success');
      router.push(`/document/${detail.document.id}`);
    } catch (err) {
      Alert.alert('Import Error', err instanceof Error ? err.message : 'Unable to import file');
    }
  };

  const handleDeletePerson = () => {
    Alert.alert(
      `Delete ${person.displayName}?`,
      'This permanently removes their profile, details, relationships, and canvas placements. Linked documents stay safe in your Document Library.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete Person',
          style: 'destructive',
          onPress: async () => {
            try {
              if (person.avatarAssetId) evictSessionAvatarCache(person.avatarAssetId);
              const orphanedAvatar = await deletePerson(session.db, person.id);
              if (orphanedAvatar) deleteEncryptedBlobFromDisk(orphanedAvatar);
              notifyDataChanged();
              goBackSafely();
            } catch (err) {
              Alert.alert('Delete Failed', err instanceof Error ? err.message : 'Unable to delete person');
            }
          },
        },
      ]
    );
  };

  const handleToggleWorkspace = async (ws: Workspace, isCurrentlyPlaced: boolean) => {
    if (isCurrentlyPlaced) {
      await removePersonFromWorkspace(session.db, ws.id, person.id);
      showToast(`Removed from ${ws.name}`);
    } else {
      await placePersonOnWorkspace(session.db, {
        workspaceId: ws.id,
        personId: person.id,
        x: 200,
        y: 260,
      });
      showToast(`Added to ${ws.name}`, 'success');
    }
    notifyDataChanged();
  };

  return (
    <>
      <Stack.Screen
        options={{
          title: '',
          headerRight: () => (
            <Pressable
              onPress={() => setEditModal(true)}
              hitSlop={8}
              style={{ paddingHorizontal: 6, paddingVertical: 4 }}>
              <Ionicons name="ellipsis-vertical" size={18} color={t.text} />
            </Pressable>
          ),
        }}
      />
      <ScrollView
        style={[styles.container, { backgroundColor: t.background }]}
        contentContainerStyle={styles.content}>
        {/* Centered Hero Identity */}
        <View style={styles.heroHeader}>
          <Pressable onPress={() => void handleChangeAvatar()} style={styles.avatarWrap}>
            <View style={[styles.avatarRing, { borderColor: t.accent, backgroundColor: t.surface }]}>
              <PersonAvatar
                name={person.displayName}
                avatarAssetId={person.avatarAssetId}
                size={84}
              />
            </View>
            <View style={[styles.cameraBadge, { backgroundColor: t.surface, borderColor: t.border }]}>
              <Ionicons name="camera" size={13} color={t.text} />
            </View>
          </Pressable>

          <View style={styles.heroTitleRow}>
            <Text style={[styles.name, { color: t.text }]}>{person.displayName}</Text>
            {isSelfProfile ? (
              <View style={[styles.selfBadge, { backgroundColor: t.accentSoft }]}>
                <Text style={{ color: t.accentText, fontSize: 10, fontWeight: '700' }}>ME</Text>
              </View>
            ) : null}
          </View>

          {akaSubtitle ? (
            <Text style={[styles.akaText, { color: t.textSecondary }]} numberOfLines={1}>
              {akaSubtitle}
            </Text>
          ) : person.summaryNote ? (
            <Text style={[styles.akaText, { color: t.textSecondary }]} numberOfLines={1}>
              {person.summaryNote}
            </Text>
          ) : null}
        </View>

        {/* Underline Tab Bar */}
        <View style={[styles.tabBar, { borderBottomColor: t.border }]}>
          {(
            [
              { key: 'about', label: 'About' },
              {
                key: 'connections',
                label:
                  totalConnectionsCount > 0 ? `Connections (${totalConnectionsCount})` : 'Connections',
              },
              {
                key: 'records',
                label: totalRecordsCount > 0 ? `Records (${totalRecordsCount})` : 'Records',
              },
            ] as { key: ProfileTab; label: string }[]
          ).map((tab) => {
            const active = activeTab === tab.key;
            return (
              <Pressable
                key={tab.key}
                onPress={() => setActiveTab(tab.key)}
                style={styles.tabBtn}>
                <Text
                  style={[
                    styles.tabText,
                    { color: active ? t.text : t.textSecondary },
                  ]}>
                  {tab.label}
                </Text>
                {active ? <View style={[styles.tabIndicator, { backgroundColor: t.accent }]} /> : null}
              </Pressable>
            );
          })}
        </View>

        {/* Tab Content */}
        {activeTab === 'about' ? (
          <PersonAboutSection
            summaryNote={person.summaryNote}
            onEditSummary={() => setEditModal(true)}
            facts={facts}
            onQuickAdd={(factType) => {
              setEditingFact(null);
              setInitialFactType(factType ?? null);
              setFactModalOpen(true);
            }}
            onQuickAddStructured={() => {
              setEditingStructuredFact(null);
              setStructuredModalOpen(true);
            }}
            onEditFact={(fact) => {
              const structured = parseStructuredPayload(fact.valueJson);
              const isStructured =
                fact.factType === 'id_record' ||
                fact.factType === 'bank_account' ||
                Boolean(structured?.fields?.length || structured?.group);
              if (isStructured) {
                setEditingStructuredFact(fact);
                setStructuredModalOpen(true);
              } else {
                setEditingFact(fact);
                setInitialFactType(null);
                setFactModalOpen(true);
              }
            }}
          />
        ) : activeTab === 'connections' ? (
          <PersonConnectionsSection
            person={person}
            relationships={relationships}
            peopleById={peopleMap}
            placeOrgLinks={placeOrgAssocs}
            orgsById={orgsMap}
            placesById={placesMap}
            events={personEvents}
            savedItems={personSavedItems}
            allWorkspaces={allWorkspaces}
            placedWorkspaceIds={placedWorkspaceIds}
            onAddRelationship={() => {
              setEditingRel(null);
              setRelModalOpen(true);
            }}
            onEditRelationship={(rel) => {
              setEditingRel(rel);
              setRelModalOpen(true);
            }}
            onDeleteRelationship={async (relId) => {
              await deleteRelationship(session.db, relId);
              notifyDataChanged();
              showToast('Connection removed');
            }}
            onLinkPlaceOrOrg={() => {
              setOrgPlaceSearch('');
              setOrgPlaceRole('');
              setOrgPlaceModalOpen(true);
            }}
            onRemovePlaceOrOrg={async (assocId) => {
              await removeAssociation(session.db, assocId);
              notifyDataChanged();
              showToast('Unlinked');
            }}
            onToggleWorkspace={handleToggleWorkspace}
            onViewOnCanvas={() =>
            navigateToTab({
              pathname: '/(tabs)/canvas',
              params: {
                focusPersonId: person.id,
                ...(personWorkspaces[0] ? { workspaceId: personWorkspaces[0].id } : {}),
                nonce: String(Date.now()),
              },
            })
          }
          />
        ) : (
          <PersonRecordsSection
            directDocs={directDocs}
            viaEventDocs={viaEventDocs}
            categoriesByDocId={docCategoriesById}
            onImportNewDoc={() => void handleImportNewDocument()}
            onLinkExistingDoc={() => {
              setDocSearch('');
              setAttachDocModal(true);
            }}
          />
        )}

        <Pressable
          onPress={handleDeletePerson}
          style={[styles.dangerBtn, { borderColor: t.border }]}>
          <Text style={{ color: t.danger, fontWeight: '600', fontSize: 13 }}>
            Delete Person Profile
          </Text>
        </Pressable>

        {/* Edit Name, Summary & Quick Wallet Toggle */}
        <BottomSheetModal
          visible={editModal}
          onClose={() => {
            setEditName(person.displayName);
            setEditNote(person.summaryNote ?? '');
            setEditModal(false);
          }}>
          <Text style={[styles.modalTitle, { color: t.text }]}>Edit Profile</Text>
          <TextInput
            value={editName}
            onChangeText={setEditName}
            placeholder="Name or nickname *"
            placeholderTextColor={t.textMuted}
            style={[
              styles.input,
              { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted },
            ]}
          />
          <TextInput
            value={editNote}
            onChangeText={setEditNote}
            placeholder="Who are they to you? (e.g. College roommate, Family doctor)"
            placeholderTextColor={t.textMuted}
            multiline
            style={[
              styles.input,
              { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted, minHeight: 74 },
            ]}
          />
          <Pressable
            onPress={() => void handleToggleSelf()}
            style={[
              styles.selfToggle,
              {
                backgroundColor: isSelfProfile ? t.accentSoft : t.surfaceMuted,
                borderColor: isSelfProfile ? t.accent : t.border,
              },
            ]}>
            <Ionicons
              name={isSelfProfile ? 'wallet' : 'wallet-outline'}
              size={18}
              color={isSelfProfile ? t.accentText : t.textSecondary}
            />
            <View style={{ flex: 1 }}>
              <Text style={{ color: isSelfProfile ? t.accentText : t.text, fontWeight: '600', fontSize: 13 }}>
                {isSelfProfile ? 'Pinned as My Quick Wallet (This is Me)' : 'Pin as My Quick Wallet (This is Me)'}
              </Text>
              <Text style={{ color: t.textSecondary, fontSize: 11 }}>
                Shows your IDs & accounts right at the top of People and Search
              </Text>
            </View>
          </Pressable>
          <View style={styles.modalActions}>
            <Pressable
              onPress={() => {
                setEditName(person.displayName);
                setEditNote(person.summaryNote ?? '');
                setEditModal(false);
              }}
              style={[styles.modalBtn, { backgroundColor: t.surfaceMuted }]}>
              <Text style={{ color: t.text, fontWeight: '600' }}>Cancel</Text>
            </Pressable>
            <Pressable
              onPress={() => void handleSaveProfile()}
              style={[styles.modalBtn, { backgroundColor: t.accent }]}>
              <Text style={{ color: '#FFFFFF', fontWeight: '600' }}>Save</Text>
            </Pressable>
          </View>
        </BottomSheetModal>

        {factModalOpen ? (
          <FactEditorModal
            key={`${editingFact?.id ?? 'new'}:${initialFactType ?? 'pick'}`}
            visible
            editingFact={editingFact}
            initialFactType={initialFactType}
            onSwitchToStructured={() => {
              setFactModalOpen(false);
              setEditingStructuredFact(null);
              setTimeout(() => setStructuredModalOpen(true), 260);
            }}
            onClose={() => {
              setFactModalOpen(false);
              setEditingFact(null);
            }}
            onSave={async (payload) => {
              if (editingFact) {
                await updatePersonFact(session.db, editingFact.id, payload);
                showToast('Updated detail', 'success');
              } else {
                await addPersonFact(session.db, {
                  personId: person.id,
                  ...payload,
                });
                showToast('Saved detail', 'success');
              }
              setFactModalOpen(false);
              setEditingFact(null);
              notifyDataChanged();
            }}
            onDelete={async (factId) => {
              await deletePersonFact(session.db, factId);
              setFactModalOpen(false);
              setEditingFact(null);
              notifyDataChanged();
              showToast('Removed detail');
            }}
          />
        ) : null}

        {structuredModalOpen ? (
          <StructuredRecordModal
            key={editingStructuredFact?.id ?? 'new-structured'}
            editingFact={editingStructuredFact}
            availableDocuments={allDocs}
            onClose={() => {
              setStructuredModalOpen(false);
              setEditingStructuredFact(null);
            }}
            onSave={async (payload) => {
              if (editingStructuredFact) {
                await updatePersonFact(session.db, editingStructuredFact.id, payload);
                showToast('Updated card', 'success');
              } else {
                await addPersonFact(session.db, {
                  personId: person.id,
                  ...payload,
                });
                showToast('Saved card', 'success');
              }
              setStructuredModalOpen(false);
              setEditingStructuredFact(null);
              notifyDataChanged();
            }}
            onDelete={async (factId) => {
              await deletePersonFact(session.db, factId);
              setStructuredModalOpen(false);
              setEditingStructuredFact(null);
              notifyDataChanged();
              showToast('Removed card');
            }}
          />
        ) : null}

        {relModalOpen ? (
          <RelationshipEditorModal
            key={editingRel?.id ?? 'new-rel'}
            visible
            subjectPerson={person}
            otherPeople={otherPeople}
            editingRelationship={editingRel}
            onCreatePerson={async (displayName) => {
              const created = await createPerson(session.db, { displayName });
              notifyDataChanged(['people', 'canvas', 'timeline']);
              return created;
            }}
            onClose={() => {
              setRelModalOpen(false);
              setEditingRel(null);
            }}
            onSave={async ({ targetPersonId, preset, isCurrent, validFrom, notes }) => {
              if (editingRel) {
                const subjectWasSource = editingRel.sourcePersonId === person.id;
                await updateRelationship(session.db, editingRel.id, {
                  relationshipType: preset.relationshipType,
                  sourceRole: subjectWasSource ? preset.sourceRole : preset.targetRole,
                  targetRole: subjectWasSource ? preset.targetRole : preset.sourceRole,
                  isDirected: preset.isDirected,
                  isCurrent,
                  validFrom,
                  notes,
                });
                showToast('Connection updated', 'success');
              } else {
                await createRelationship(session.db, {
                  sourcePersonId: person.id,
                  targetPersonId,
                  relationshipType: preset.relationshipType,
                  sourceRole: preset.sourceRole,
                  targetRole: preset.targetRole,
                  isDirected: preset.isDirected,
                  isCurrent,
                  validFrom,
                  notes,
                });
                showToast('Connection saved', 'success');
              }
              setRelModalOpen(false);
              setEditingRel(null);
              notifyDataChanged(['people', 'canvas']);
            }}
          />
        ) : null}

        <BottomSheetModal visible={attachDocModal} onClose={() => setAttachDocModal(false)}>
          <Text style={[styles.modalTitle, { color: t.text }]}>Link Existing Document</Text>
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
          <ScrollView style={{ maxHeight: 280 }}>
            {filteredLinkDocs.length === 0 ? (
              <Text style={{ color: t.textMuted, paddingVertical: 12 }}>
                No matching documents found. Use &ldquo;Import File&rdquo; instead.
              </Text>
            ) : (
              filteredLinkDocs.map((d) => (
                <Pressable
                  key={d.id}
                  onPress={async () => {
                    await createAssociation(session.db, {
                      sourceType: 'document',
                      sourceId: d.id,
                      targetType: 'person',
                      targetId: person.id,
                    });
                    setAttachDocModal(false);
                    notifyDataChanged();
                    showToast(`Linked "${d.title}"`, 'success');
                  }}
                  style={[styles.docPickRow, { borderBottomColor: t.border }]}>
                  <Ionicons name="document-outline" size={18} color={t.accent} />
                  <Text style={{ color: t.text, fontWeight: '500', flex: 1 }}>{d.title}</Text>
                </Pressable>
              ))
            )}
          </ScrollView>
        </BottomSheetModal>

        <BottomSheetModal visible={orgPlaceModalOpen} onClose={() => setOrgPlaceModalOpen(false)}>
          <Text style={[styles.modalTitle, { color: t.text }]}>Link Organization or Place</Text>
          <TextInput
            value={orgPlaceRole}
            onChangeText={setOrgPlaceRole}
            placeholder="Role / label (optional, e.g. Works here, Alumni, Hometown)"
            placeholderTextColor={t.textMuted}
            style={[
              styles.input,
              { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted },
            ]}
          />
          <TextInput
            value={orgPlaceSearch}
            onChangeText={setOrgPlaceSearch}
            placeholder="Search organizations & places…"
            placeholderTextColor={t.textMuted}
            style={[
              styles.input,
              { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted },
            ]}
          />
          <ScrollView style={{ maxHeight: 260 }}>
            {orgPlaceSearch.trim().length > 0 ? (
              <View style={{ flexDirection: 'row', gap: 8, paddingBottom: 8 }}>
                <Pressable
                  onPress={async () => {
                    const created = await createOrganization(session.db, {
                      name: orgPlaceSearch.trim(),
                    });
                    await createAssociation(session.db, {
                      sourceType: 'person',
                      sourceId: person.id,
                      targetType: 'organization',
                      targetId: created.id,
                      roleLabel: orgPlaceRole.trim() || null,
                    });
                    setOrgPlaceModalOpen(false);
                    notifyDataChanged();
                    showToast(`Created & linked ${created.name}`, 'success');
                  }}
                  style={{
                    flex: 1,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 5,
                    backgroundColor: t.accentSoft,
                    borderRadius: 9,
                    paddingVertical: 8,
                    paddingHorizontal: 8,
                  }}>
                  <Ionicons name="business-outline" size={14} color={t.accentText} />
                  <Text numberOfLines={1} style={{ color: t.accentText, fontSize: 12, fontWeight: '600' }}>
                    + Org &ldquo;{orgPlaceSearch.trim()}&rdquo;
                  </Text>
                </Pressable>
                <Pressable
                  onPress={async () => {
                    const created = await createPlace(session.db, {
                      name: orgPlaceSearch.trim(),
                    });
                    await createAssociation(session.db, {
                      sourceType: 'person',
                      sourceId: person.id,
                      targetType: 'place',
                      targetId: created.id,
                      roleLabel: orgPlaceRole.trim() || null,
                    });
                    setOrgPlaceModalOpen(false);
                    notifyDataChanged();
                    showToast(`Created & linked ${created.name}`, 'success');
                  }}
                  style={{
                    flex: 1,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 5,
                    backgroundColor: t.accentSoft,
                    borderRadius: 9,
                    paddingVertical: 8,
                    paddingHorizontal: 8,
                  }}>
                  <Ionicons name="location-outline" size={14} color={t.accentText} />
                  <Text numberOfLines={1} style={{ color: t.accentText, fontSize: 12, fontWeight: '600' }}>
                    + Place &ldquo;{orgPlaceSearch.trim()}&rdquo;
                  </Text>
                </Pressable>
              </View>
            ) : null}
            {allOrgs.length === 0 && allPlaces.length === 0 && !orgPlaceSearch.trim() ? (
              <Text style={{ color: t.textMuted, paddingVertical: 14 }}>
                Type a school, workplace, or city above to create and link it.
              </Text>
            ) : (
              [
                ...allOrgs.map((o) => ({
                  kind: 'organization' as const,
                  id: o.id,
                  name: o.name,
                  sub: o.orgType ?? 'Organization',
                })),
                ...allPlaces.map((pl) => ({
                  kind: 'place' as const,
                  id: pl.id,
                  name: pl.name,
                  sub: pl.addressText || 'Place',
                })),
              ]
                .filter((item) => {
                  const sq = orgPlaceSearch.trim().toLowerCase();
                  return !sq || item.name.toLowerCase().includes(sq);
                })
                .map((item) => (
                  <Pressable
                    key={`${item.kind}:${item.id}`}
                    onPress={async () => {
                      await createAssociation(session.db, {
                        sourceType: 'person',
                        sourceId: person.id,
                        targetType: item.kind,
                        targetId: item.id,
                        roleLabel: orgPlaceRole.trim() || null,
                      });
                      setOrgPlaceModalOpen(false);
                      notifyDataChanged();
                      showToast(`Linked ${item.name}`, 'success');
                    }}
                    style={[styles.docPickRow, { borderBottomColor: t.border }]}>
                    <Ionicons
                      name={item.kind === 'organization' ? 'business-outline' : 'location-outline'}
                      size={17}
                      color={t.accentText}
                    />
                    <Text style={{ color: t.text, fontWeight: '500', flex: 1 }}>{item.name}</Text>
                    <Text style={{ color: t.textSecondary, fontSize: 11.5 }}>{item.sub}</Text>
                  </Pressable>
                ))
            )}
          </ScrollView>
        </BottomSheetModal>
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 14, gap: 12, paddingBottom: 36 },
  heroHeader: { alignItems: 'center', paddingTop: 2, paddingBottom: 4, gap: 6 },
  avatarWrap: { position: 'relative' },
  avatarRing: { padding: 3, borderRadius: 999, borderWidth: 2 },
  cameraBadge: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  name: { fontSize: 22, fontWeight: '700', letterSpacing: -0.3 },
  selfBadge: { borderRadius: 5, paddingHorizontal: 6, paddingVertical: 2 },
  akaText: { fontSize: 13, fontWeight: '500', textAlign: 'center' },
  tabBar: {
    flexDirection: 'row',
    borderBottomWidth: StyleSheet.hairlineWidth,
    marginBottom: 2,
  },
  tabBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 10,
    position: 'relative',
  },
  tabText: { fontSize: 13, fontWeight: '600' },
  tabIndicator: {
    position: 'absolute',
    bottom: 0,
    left: 16,
    right: 16,
    height: 2.5,
    borderRadius: 2,
  },
  dangerBtn: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
    marginTop: 6,
  },
  modalTitle: { fontSize: 17, fontWeight: '700' },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 9,
    paddingHorizontal: 11,
    paddingVertical: 9,
    fontSize: 14,
  },
  selfToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
    padding: 10,
  },
  modalActions: { flexDirection: 'row', gap: 8, marginTop: 4 },
  modalBtn: { flex: 1, paddingVertical: 11, borderRadius: 9, alignItems: 'center' },
  docPickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});

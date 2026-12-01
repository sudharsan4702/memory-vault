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

import { PersonAvatar } from '@/components/PersonAvatar';
import { BatchImportModal } from '@/components/documents/BatchImportModal';
import { DocumentThumbnail } from '@/components/documents/DocumentThumbnail';
import { ImagePreviewModal } from '@/components/documents/ImagePreviewModal';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { FuzzyDateInput } from '@/components/ui/FuzzyDateInput';
import { LoadingState, NotFoundState } from '@/components/ui/LoadingState';
import { Palette, TabularNums } from '@/constants/theme';
import { goBackSafely } from '@/utils/navigation';
import {
  addDocumentToCollection,
  createAssociation,
  listAssociationsForSource,
  listAssociationsForTarget,
  listCollections,
  removeAssociation,
} from '@/db/repositories/collectionAndAssociationRepo';
import { getDocumentDetail, listCategories, listDocumentSummaries, type DocumentSummary } from '@/db/repositories/documentRepo';
import {
  createNote,
  createOrganization,
  createPlace,
  deleteEvent,
  deleteNote,
  getEventById,
  listNotesForTarget,
  listOrganizations,
  listPlaces,
  updateEvent,
  updateNote,
} from '@/db/repositories/eventOrgPlaceRepo';
import { createPerson, listPeople } from '@/db/repositories/peopleRepo';
import type {
  Association,
  Category,
  Collection,
  DocumentRecord,
  EventRecord,
  EventType,
  NoteRecord,
  Organization,
  Person,
  PhysicalAsset,
  Place,
} from '@/domain/types';
import {
  deletePreviewFileUri,
  importNewDocumentFromLocalFile,
  materializeImageForInAppPreview,
  pickMultipleImagesFromGallery,
  previewDocumentFile,
  shareDocumentFile,
  type PickedLocalFile,
} from '@/services/fileService';
import { useToast } from '@/state/ToastContext';
import { useActiveSession, useVault } from '@/state/VaultContext';
import { triggerSuccessHaptic } from '@/utils/haptics';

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

function EditEventSheet({
  event,
  places,
  onClose,
  onSave,
}: {
  event: EventRecord;
  places: Place[];
  onClose: () => void;
  onSave: (patch: {
    title: string;
    eventType: EventType | null;
    dateDisplay: string | null;
    placeId: string | null;
    notes: string | null;
  }) => Promise<void>;
}) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const t = Palette[scheme];

  const [title, setTitle] = useState(event.title);
  const [eventType, setEventType] = useState<EventType>(event.eventType ?? 'memory');
  const [dateDisplay, setDateDisplay] = useState(event.dateDisplay ?? '');
  const [placeId, setPlaceId] = useState<string | null>(event.placeId);
  const [notes, setNotes] = useState(event.notes ?? '');
  const [newPlaceName, setNewPlaceName] = useState('');
  const [localPlaces, setLocalPlaces] = useState(places);
  const session = useActiveSession();

  const handleAddPlaceInline = async () => {
    const trimmed = newPlaceName.trim();
    if (!trimmed) return;
    const created = await createPlace(session.db, { name: trimmed });
    setLocalPlaces((prev) => [...prev, created]);
    setPlaceId(created.id);
    setNewPlaceName('');
  };

  return (
    <BottomSheetModal visible onClose={onClose}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
        <Text style={[styles.sheetTitle, { color: t.text }]}>Edit Memory / Event</Text>
        <TextInput
          value={title}
          onChangeText={setTitle}
          placeholder="Title *"
          placeholderTextColor={t.textMuted}
          style={[styles.input, { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted }]}
        />
        <FuzzyDateInput
          value={dateDisplay}
          onChangeText={setDateDisplay}
          placeholder="Date (e.g. 2022-05-14 or May 2022)"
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

        <Text style={[styles.fieldLabel, { color: t.textSecondary }]}>PLACE</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          <Pressable
            onPress={() => setPlaceId(null)}
            style={[styles.chip, { backgroundColor: placeId === null ? t.accent : t.surfaceMuted }]}>
            <Text style={{ color: placeId === null ? '#FFFFFF' : t.text, fontSize: 12 }}>None</Text>
          </Pressable>
          {localPlaces.map((pl) => {
            const active = placeId === pl.id;
            return (
              <Pressable
                key={pl.id}
                onPress={() => setPlaceId(pl.id)}
                style={[styles.chip, { backgroundColor: active ? t.accent : t.surfaceMuted }]}>
                <Text style={{ color: active ? '#FFFFFF' : t.text, fontSize: 12 }}>{pl.name}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TextInput
            value={newPlaceName}
            onChangeText={setNewPlaceName}
            placeholder="Quick add place…"
            placeholderTextColor={t.textMuted}
            style={[
              styles.input,
              { flex: 1, color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted },
            ]}
          />
          <Pressable
            onPress={() => void handleAddPlaceInline()}
            style={[styles.inlineBtn, { backgroundColor: t.accentSoft }]}>
            <Text style={{ color: t.accentText, fontWeight: '700', fontSize: 12 }}>+ Add</Text>
          </Pressable>
        </View>

        <TextInput
          value={notes}
          onChangeText={setNotes}
          placeholder="Story or summary…"
          placeholderTextColor={t.textMuted}
          multiline
          style={[
            styles.input,
            { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted, minHeight: 74 },
          ]}
        />
        <View style={styles.modalActions}>
          <Pressable onPress={onClose} style={[styles.modalBtn, { backgroundColor: t.surfaceMuted }]}>
            <Text style={{ color: t.text, fontWeight: '600' }}>Cancel</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              if (!title.trim()) {
                Alert.alert('Required', 'Title cannot be empty.');
                return;
              }
              void onSave({
                title: title.trim(),
                eventType,
                dateDisplay: dateDisplay.trim() || null,
                placeId,
                notes: notes.trim() || null,
              });
            }}
            style={[styles.modalBtn, { backgroundColor: t.accent }]}>
            <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>Save</Text>
          </Pressable>
        </View>
      </ScrollView>
    </BottomSheetModal>
  );
}

export default function EventDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const session = useActiveSession();
  const { dataRevision, notifyDataChanged } = useVault();
  const { showToast } = useToast();
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const t = Palette[scheme];

  const [loadedId, setLoadedId] = useState<string | null>(null);
  const [event, setEvent] = useState<EventRecord | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [docSummaries, setDocSummaries] = useState<DocumentSummary[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [places, setPlaces] = useState<Place[]>([]);
  const [eventNotes, setEventNotes] = useState<NoteRecord[]>([]);
  const [personAssocs, setPersonAssocs] = useState<Association[]>([]);
  const [orgAssocs, setOrgAssocs] = useState<Association[]>([]);
  const [docAssocs, setDocAssocs] = useState<Association[]>([]);

  const [editOpen, setEditOpen] = useState(false);
  const [noteSheetOpen, setNoteSheetOpen] = useState(false);
  const [editingNote, setEditingNote] = useState<NoteRecord | null>(null);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');

  const [pickerModal, setPickerModal] = useState<'person' | 'document' | 'organization' | null>(
    null
  );
  const [pickerSearch, setPickerSearch] = useState('');

  const [batchPhotos, setBatchPhotos] = useState<PickedLocalFile[]>([]);
  const [importingBatch, setImportingBatch] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);

  const [inAppImage, setInAppImage] = useState<{
    uri: string;
    asset: PhysicalAsset;
    filename: string;
    doc: DocumentRecord;
  } | null>(null);

  useEffect(() => {
    if (!id) return;
    let active = true;
    (async () => {
      try {
        const [ev, ppl, docs, cats, cols, orgs, pls, nts, pAssocs, dAssocs] = await Promise.all([
          getEventById(session.db, id),
          listPeople(session.db),
          listDocumentSummaries(session.db),
          listCategories(session.db),
          listCollections(session.db),
          listOrganizations(session.db),
          listPlaces(session.db),
          listNotesForTarget(session.db, 'event', id),
          listAssociationsForSource(session.db, 'event', id),
          listAssociationsForTarget(session.db, 'event', id),
        ]);
        if (!active) return;
        setEvent(ev);
        setPeople(ppl);
        setDocSummaries(docs);
        setCategories(cats);
        setCollections(cols);
        setOrganizations(orgs);
        setPlaces(pls);
        setEventNotes(nts);
        setPersonAssocs(pAssocs.filter((a) => a.targetType === 'person'));
        setOrgAssocs(pAssocs.filter((a) => a.targetType === 'organization'));
        setDocAssocs(dAssocs.filter((a) => a.sourceType === 'document'));
        setLoadedId(id);
      } catch (err) {
        if (active) {
          setLoadedId(id);
          showToast(err instanceof Error ? err.message : 'Unable to load event', 'warning');
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [id, session.db, dataRevision, showToast]);

  const loaded = Boolean(id && loadedId === id);

  const placeName = useMemo(
    () => places.find((pl) => pl.id === event?.placeId)?.name ?? null,
    [places, event?.placeId]
  );

  if (!loaded) {
    return <LoadingState label="Loading event…" />;
  }

  if (!event) {
    return <NotFoundState label="Event not found." />;
  }

  const peopleMap = new Map(people.map((p) => [p.id, p]));
  const docSummaryMap = new Map(docSummaries.map((s) => [s.document.id, s]));
  const orgsMap = new Map(organizations.map((o) => [o.id, o]));
  const linkedPersonIds = new Set(personAssocs.map((a) => a.targetId));
  const linkedDocIds = new Set(docAssocs.map((a) => a.sourceId));
  const linkedOrgIds = new Set(orgAssocs.map((a) => a.targetId));

  const handleBatchPhotoPick = async () => {
    try {
      const files = await pickMultipleImagesFromGallery();
      if (files.length === 0) return;
      setBatchPhotos(files);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to pick photos', 'warning');
    }
  };

  const openNoteModal = (existing: NoteRecord | null) => {
    setEditingNote(existing);
    setNoteTitle(existing?.title ?? '');
    setNoteBody(existing?.body ?? '');
    setNoteSheetOpen(true);
  };

  const handleSaveNote = async () => {
    if (!noteBody.trim()) {
      showToast('Write a memory or note first', 'warning');
      return;
    }
    try {
      if (editingNote) {
        await updateNote(session.db, editingNote.id, {
          title: noteTitle.trim() || null,
          body: noteBody.trim(),
        });
        showToast('Updated memory note', 'success');
      } else {
        const created = await createNote(session.db, {
          title: noteTitle.trim() || null,
          body: noteBody.trim(),
        });
        await createAssociation(session.db, {
          sourceType: 'note',
          sourceId: created.id,
          targetType: 'event',
          targetId: event.id,
        });
        showToast('Added memory note', 'success');
      }
      setEditingNote(null);
      setNoteTitle('');
      setNoteBody('');
      setNoteSheetOpen(false);
      triggerSuccessHaptic();
      notifyDataChanged('timeline');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to save note', 'warning');
    }
  };

  const handlePreviewLinkedDoc = async (doc: DocumentRecord) => {
    try {
      const detail = await getDocumentDetail(session.db, doc.id);
      const primary = detail?.files.find((f) => f.isPrimary) ?? detail?.files[0];
      if (!primary) {
        router.push(`/document/${doc.id}`);
        return;
      }
      if (primary.asset.mimeType.toLowerCase().startsWith('image/')) {
        const uri = await materializeImageForInAppPreview({
          session,
          asset: primary.asset,
          filename: primary.originalFilename,
          title: doc.title,
          sensitivity: doc.sensitivity,
        });
        setInAppImage({
          uri,
          asset: primary.asset,
          filename: primary.originalFilename,
          doc,
        });
        return;
      }
      await previewDocumentFile({
        session,
        asset: primary.asset,
        filename: primary.originalFilename,
        title: doc.title,
        sensitivity: doc.sensitivity,
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to open file', 'warning');
    }
  };

  const pq = pickerSearch.trim().toLowerCase();
  const availablePeople = people.filter(
    (p) => !linkedPersonIds.has(p.id) && (!pq || p.displayName.toLowerCase().includes(pq))
  );
  const availableDocs = docSummaries.filter(
    (s) => !linkedDocIds.has(s.document.id) && (!pq || s.document.title.toLowerCase().includes(pq))
  );
  const availableOrgs = organizations.filter(
    (o) => !linkedOrgIds.has(o.id) && (!pq || o.name.toLowerCase().includes(pq))
  );

  const typeLabel = event.eventType
    ? `${event.eventType.charAt(0).toUpperCase()}${event.eventType.slice(1)}`
    : 'Event';

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: t.background }]}
      contentContainerStyle={styles.content}>
      {/* Hero Summary */}
      <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
        <View style={styles.headerRow}>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={[styles.title, { color: t.text }]}>{event.title}</Text>
            <Text style={[{ color: t.accentText, fontSize: 13, fontWeight: '600' }, TabularNums]}>
              {[event.dateDisplay || 'Undated', typeLabel].join(' · ')}
            </Text>
            {placeName && event.placeId ? (
              <Pressable
                onPress={() =>
                  router.push({
                    pathname: '/explore/orgs-places',
                    params: {
                      tab: 'places',
                      selectedId: event.placeId!,
                      nonce: event.placeId!,
                    },
                  })
                }
                style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Ionicons name="location-outline" size={14} color={t.accentText} />
                <Text style={{ color: t.accentText, fontSize: 13, fontWeight: '600' }}>
                  {placeName}
                </Text>
              </Pressable>
            ) : null}
          </View>
          <Pressable
            onPress={() => setEditOpen(true)}
            hitSlop={6}
            style={[styles.editBtn, { backgroundColor: t.surfaceMuted }]}>
            <Ionicons name="create-outline" size={16} color={t.text} />
          </Pressable>
        </View>
        {event.notes ? (
          <Text style={{ color: t.textSecondary, fontSize: 13.5, lineHeight: 20 }}>
            {event.notes}
          </Text>
        ) : null}
      </View>

      {/* People Involved */}
      <View style={styles.sectionHeaderRow}>
        <Text style={[styles.sectionHeaderLabel, TabularNums, { color: t.textSecondary }]}>
          PEOPLE ({personAssocs.length})
        </Text>
        <Pressable
          onPress={() => {
            setPickerSearch('');
            setPickerModal('person');
          }}>
          <Text style={{ color: t.accentText, fontSize: 12, fontWeight: '600' }}>+ Add Person</Text>
        </Pressable>
      </View>
      <View style={[styles.groupCard, { backgroundColor: t.surface, borderColor: t.border }]}>
        {personAssocs.length === 0 ? (
          <Text style={{ color: t.textMuted, fontSize: 13, padding: 12 }}>
            No people linked yet.
          </Text>
        ) : (
          personAssocs.map((a, idx) => {
            const p = peopleMap.get(a.targetId);
            return (
              <View
                key={a.id}
                style={[
                  styles.groupedRow,
                  idx < personAssocs.length - 1 && {
                    borderBottomWidth: StyleSheet.hairlineWidth,
                    borderBottomColor: t.border,
                  },
                ]}>
                <Pressable
                  onPress={() => router.push(`/person/${a.targetId}`)}
                  style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <PersonAvatar
                    name={p?.displayName ?? '?'}
                    avatarAssetId={p?.avatarAssetId ?? null}
                    size={32}
                  />
                  <Text style={{ color: t.text, fontWeight: '600', fontSize: 14.5 }}>
                    {p?.displayName ?? 'Linked person'}
                  </Text>
                </Pressable>
                <Pressable
                  onPress={async () => {
                    await removeAssociation(session.db, a.id);
                    notifyDataChanged();
                  }}
                  hitSlop={8}>
                  <Ionicons name="close-circle-outline" size={18} color={t.textMuted} />
                </Pressable>
              </View>
            );
          })
        )}
      </View>

      {/* Organizations */}
      <View style={styles.sectionHeaderRow}>
        <Text style={[styles.sectionHeaderLabel, TabularNums, { color: t.textSecondary }]}>
          ORGANIZATIONS ({orgAssocs.length})
        </Text>
        <Pressable
          onPress={() => {
            setPickerSearch('');
            setPickerModal('organization');
          }}>
          <Text style={{ color: t.accentText, fontSize: 12, fontWeight: '600' }}>+ Add Org</Text>
        </Pressable>
      </View>
      <View style={[styles.groupCard, { backgroundColor: t.surface, borderColor: t.border }]}>
        {orgAssocs.length === 0 ? (
          <Text style={{ color: t.textMuted, fontSize: 13, padding: 12 }}>
            No organizations linked yet.
          </Text>
        ) : (
          orgAssocs.map((a, idx) => {
            const org = orgsMap.get(a.targetId);
            return (
              <View
                key={a.id}
                style={[
                  styles.groupedRow,
                  idx < orgAssocs.length - 1 && {
                    borderBottomWidth: StyleSheet.hairlineWidth,
                    borderBottomColor: t.border,
                  },
                ]}>
                <Pressable
                  onPress={() =>
                    router.push({
                      pathname: '/explore/orgs-places',
                      params: {
                        tab: 'organizations',
                        selectedId: a.targetId,
                        nonce: a.id,
                      },
                    })
                  }
                  style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <View
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: 9,
                      backgroundColor: t.accentSoft,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}>
                    <Ionicons name="business-outline" size={16} color={t.accentText} />
                  </View>
                  <View style={{ flex: 1, gap: 1 }}>
                    <Text numberOfLines={1} style={{ color: t.text, fontWeight: '600', fontSize: 14.5 }}>
                      {org?.name ?? 'Linked organization'}
                    </Text>
                    {org?.orgType ? (
                      <Text numberOfLines={1} style={{ color: t.textSecondary, fontSize: 12 }}>
                        {org.orgType}
                      </Text>
                    ) : null}
                  </View>
                </Pressable>
                <Pressable
                  onPress={async () => {
                    await removeAssociation(session.db, a.id);
                    notifyDataChanged();
                  }}
                  hitSlop={8}>
                  <Ionicons name="close-circle-outline" size={18} color={t.textMuted} />
                </Pressable>
              </View>
            );
          })
        )}
      </View>

      {/* Photos & Files */}
      <View style={styles.sectionHeaderRow}>
        <Text style={[styles.sectionHeaderLabel, TabularNums, { color: t.textSecondary }]}>
          PHOTOS & FILES ({docAssocs.length})
        </Text>
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <Pressable onPress={() => void handleBatchPhotoPick()}>
            <Text style={{ color: t.accentText, fontSize: 12, fontWeight: '600' }}>+ Photos</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              setPickerSearch('');
              setPickerModal('document');
            }}>
            <Text style={{ color: t.accentText, fontSize: 12, fontWeight: '600' }}>+ Link File</Text>
          </Pressable>
        </View>
      </View>
      <View style={[styles.groupCard, { backgroundColor: t.surface, borderColor: t.border }]}>
        {docAssocs.length === 0 ? (
          <Text style={{ color: t.textMuted, fontSize: 13, padding: 12 }}>
            No photos or files linked yet.
          </Text>
        ) : (
          docAssocs.map((a, idx) => {
            const ds = docSummaryMap.get(a.sourceId);
            const d = ds?.document;
            return (
              <View
                key={a.id}
                style={[
                  styles.groupedRow,
                  idx < docAssocs.length - 1 && {
                    borderBottomWidth: StyleSheet.hairlineWidth,
                    borderBottomColor: t.border,
                  },
                ]}>
                <Pressable
                  onPress={() => {
                    if (d) void handlePreviewLinkedDoc(d);
                    else router.push(`/document/${a.sourceId}`);
                  }}
                  style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <DocumentThumbnail
                    assetId={ds?.primaryAssetId ?? null}
                    asset={ds?.primaryAsset ?? null}
                    mimeType={ds?.primaryMimeType ?? null}
                    restricted={d?.sensitivity === 'restricted'}
                    size={34}
                  />
                  <View style={{ flex: 1, gap: 1 }}>
                    <Text numberOfLines={1} style={{ color: t.text, fontWeight: '600', fontSize: 14 }}>
                      {d?.title ?? 'Linked file'}
                    </Text>
                    {d?.documentDateDisplay ? (
                      <Text style={[{ color: t.textSecondary, fontSize: 12 }, TabularNums]}>
                        {d.documentDateDisplay}
                      </Text>
                    ) : null}
                  </View>
                </Pressable>
                <Pressable
                  onPress={() => router.push(`/document/${a.sourceId}`)}
                  hitSlop={8}
                  style={{ paddingHorizontal: 4 }}>
                  <Ionicons name="open-outline" size={16} color={t.textSecondary} />
                </Pressable>
                <Pressable
                  onPress={async () => {
                    await removeAssociation(session.db, a.id);
                    notifyDataChanged();
                  }}
                  hitSlop={8}>
                  <Ionicons name="close-circle-outline" size={18} color={t.textMuted} />
                </Pressable>
              </View>
            );
          })
        )}
      </View>

      {/* Memory Journal / Notes */}
      <View style={styles.sectionHeaderRow}>
        <Text style={[styles.sectionHeaderLabel, TabularNums, { color: t.textSecondary }]}>
          MEMORIES & NOTES ({eventNotes.length})
        </Text>
        <Pressable onPress={() => openNoteModal(null)}>
          <Text style={{ color: t.accentText, fontSize: 12, fontWeight: '600' }}>+ Add Note</Text>
        </Pressable>
      </View>
      <View style={[styles.groupCard, { backgroundColor: t.surface, borderColor: t.border }]}>
        {eventNotes.length === 0 ? (
          <Text style={{ color: t.textMuted, fontSize: 13, padding: 12 }}>
            No extra memory notes attached yet.
          </Text>
        ) : (
          eventNotes.map((nt, idx) => (
            <View
              key={nt.id}
              style={[
                styles.groupedRow,
                idx < eventNotes.length - 1 && {
                  borderBottomWidth: StyleSheet.hairlineWidth,
                  borderBottomColor: t.border,
                },
              ]}>
              <Pressable onPress={() => openNoteModal(nt)} style={{ flex: 1, gap: 2 }}>
                {nt.title ? (
                  <Text style={{ color: t.text, fontWeight: '700', fontSize: 13.5 }}>{nt.title}</Text>
                ) : null}
                <Text style={{ color: t.textSecondary, fontSize: 13, lineHeight: 19 }}>{nt.body}</Text>
              </Pressable>
              <Pressable
                onPress={async () => {
                  await deleteNote(session.db, nt.id);
                  showToast('Note removed');
                  notifyDataChanged('timeline');
                }}
                hitSlop={8}>
                <Ionicons name="trash-outline" size={16} color={t.textMuted} />
              </Pressable>
            </View>
          ))
        )}
      </View>

      <Pressable
        onPress={() => {
          Alert.alert(
            `Delete "${event.title}"?`,
            'Deletes the event record only. Linked people and files stay intact.',
            [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Delete',
                style: 'destructive',
                onPress: async () => {
                  await deleteEvent(session.db, event.id);
                  notifyDataChanged();
                  goBackSafely();
                },
              },
            ]
          );
        }}
        style={[styles.dangerBtn, { borderColor: t.border }]}>
        <Text style={{ color: t.danger, fontWeight: '600', fontSize: 13 }}>Delete Event</Text>
      </Pressable>

      {editOpen ? (
        <EditEventSheet
          key={`${event.id}-${event.updatedAt}`}
          event={event}
          places={places}
          onClose={() => setEditOpen(false)}
          onSave={async (patch) => {
            await updateEvent(session.db, event.id, patch);
            setEditOpen(false);
            triggerSuccessHaptic();
            showToast('Updated event', 'success');
            notifyDataChanged();
          }}
        />
      ) : null}

      {/* Add / Edit Note Sheet */}
      <BottomSheetModal
        visible={noteSheetOpen}
        onClose={() => {
          setNoteSheetOpen(false);
          setEditingNote(null);
          setNoteTitle('');
          setNoteBody('');
        }}>
        <Text style={[styles.sheetTitle, { color: t.text }]}>
          {editingNote ? 'Edit Memory Note' : 'Add Memory Note'}
        </Text>
        <TextInput
          value={noteTitle}
          onChangeText={setNoteTitle}
          placeholder="Heading (optional)"
          placeholderTextColor={t.textMuted}
          style={[styles.input, { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted }]}
        />
        <TextInput
          value={noteBody}
          onChangeText={setNoteBody}
          placeholder="Write memory or story *"
          placeholderTextColor={t.textMuted}
          multiline
          style={[
            styles.input,
            { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted, minHeight: 96 },
          ]}
        />
        <View style={styles.modalActions}>
          <Pressable
            onPress={() => {
              setNoteSheetOpen(false);
              setEditingNote(null);
            }}
            style={[styles.modalBtn, { backgroundColor: t.surfaceMuted }]}>
            <Text style={{ color: t.text, fontWeight: '600' }}>Cancel</Text>
          </Pressable>
          <Pressable
            onPress={() => void handleSaveNote()}
            style={[styles.modalBtn, { backgroundColor: t.accent }]}>
            <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>Save</Text>
          </Pressable>
        </View>
      </BottomSheetModal>

      {/* Searchable Add Person / Link File / Link Organization Modal */}
      <BottomSheetModal visible={Boolean(pickerModal)} onClose={() => setPickerModal(null)}>
        <Text style={[styles.sheetTitle, { color: t.text }]}>
          {pickerModal === 'person'
            ? 'Add Person to Event'
            : pickerModal === 'organization'
              ? 'Link Organization to Event'
              : 'Link File to Event'}
        </Text>
        <TextInput
          value={pickerSearch}
          onChangeText={setPickerSearch}
          placeholder={
            pickerModal === 'person'
              ? 'Search people…'
              : pickerModal === 'organization'
                ? 'Search organizations…'
                : 'Search files…'
          }
          placeholderTextColor={t.textMuted}
          autoFocus
          style={[styles.input, { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted }]}
        />
        <ScrollView style={{ maxHeight: 280 }}>
          {pickerModal === 'person' ? (
            <>
              {pickerSearch.trim().length > 0 &&
              !availablePeople.some(
                (p) => p.displayName.trim().toLowerCase() === pickerSearch.trim().toLowerCase()
              ) ? (
                <Pressable
                  onPress={async () => {
                    const name = pickerSearch.trim();
                    const created = await createPerson(session.db, { displayName: name });
                    await createAssociation(session.db, {
                      sourceType: 'event',
                      sourceId: event.id,
                      targetType: 'person',
                      targetId: created.id,
                      roleLabel: 'Participant',
                    });
                    setPickerModal(null);
                    notifyDataChanged();
                    showToast(`Created & added ${created.displayName}`, 'success');
                  }}
                  style={[styles.pickRow, { borderBottomColor: t.border }]}>
                  <Ionicons name="person-add-outline" size={18} color={t.accentText} />
                  <Text style={{ color: t.accentText, fontWeight: '600', flex: 1 }}>
                    + Create &ldquo;{pickerSearch.trim()}&rdquo;
                  </Text>
                </Pressable>
              ) : null}
              {availablePeople.length === 0 && !pickerSearch.trim() ? (
                <Text style={{ color: t.textMuted, paddingVertical: 14 }}>
                  No matching people left to add. Type a name to create one.
                </Text>
              ) : (
                availablePeople.map((p) => (
                  <Pressable
                    key={p.id}
                    onPress={async () => {
                      await createAssociation(session.db, {
                        sourceType: 'event',
                        sourceId: event.id,
                        targetType: 'person',
                        targetId: p.id,
                        roleLabel: 'Participant',
                      });
                      setPickerModal(null);
                      notifyDataChanged();
                      showToast(`Added ${p.displayName}`, 'success');
                    }}
                    style={[styles.pickRow, { borderBottomColor: t.border }]}>
                    <PersonAvatar name={p.displayName} avatarAssetId={p.avatarAssetId} size={30} />
                    <Text style={{ color: t.text, fontWeight: '500', flex: 1 }}>{p.displayName}</Text>
                  </Pressable>
                ))
              )}
            </>
          ) : pickerModal === 'organization' ? (
            <>
              {pickerSearch.trim().length > 0 &&
              !availableOrgs.some(
                (o) => o.name.trim().toLowerCase() === pickerSearch.trim().toLowerCase()
              ) ? (
                <Pressable
                  onPress={async () => {
                    const name = pickerSearch.trim();
                    const created = await createOrganization(session.db, { name });
                    await createAssociation(session.db, {
                      sourceType: 'event',
                      sourceId: event.id,
                      targetType: 'organization',
                      targetId: created.id,
                    });
                    setPickerModal(null);
                    notifyDataChanged();
                    showToast(`Created & linked ${created.name}`, 'success');
                  }}
                  style={[styles.pickRow, { borderBottomColor: t.border }]}>
                  <Ionicons name="add-circle-outline" size={18} color={t.accentText} />
                  <Text style={{ color: t.accentText, fontWeight: '600', flex: 1 }}>
                    + Create org &ldquo;{pickerSearch.trim()}&rdquo;
                  </Text>
                </Pressable>
              ) : null}
              {availableOrgs.length === 0 && !pickerSearch.trim() ? (
                <Text style={{ color: t.textMuted, paddingVertical: 14 }}>
                  No organizations yet. Type a name above to create one.
                </Text>
              ) : (
                availableOrgs.map((org) => (
                  <Pressable
                    key={org.id}
                    onPress={async () => {
                      await createAssociation(session.db, {
                        sourceType: 'event',
                        sourceId: event.id,
                        targetType: 'organization',
                        targetId: org.id,
                      });
                      setPickerModal(null);
                      notifyDataChanged();
                      showToast(`Linked ${org.name}`, 'success');
                    }}
                    style={[styles.pickRow, { borderBottomColor: t.border }]}>
                    <Ionicons name="business-outline" size={18} color={t.accentText} />
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: t.text, fontWeight: '500' }}>{org.name}</Text>
                      {org.orgType ? (
                        <Text style={{ color: t.textSecondary, fontSize: 12 }}>{org.orgType}</Text>
                      ) : null}
                    </View>
                  </Pressable>
                ))
              )}
            </>
          ) : availableDocs.length === 0 ? (
            <Text style={{ color: t.textMuted, paddingVertical: 14 }}>
              No matching files left to link.
            </Text>
          ) : (
            availableDocs.map((s) => (
              <Pressable
                key={s.document.id}
                onPress={async () => {
                  await createAssociation(session.db, {
                    sourceType: 'document',
                    sourceId: s.document.id,
                    targetType: 'event',
                    targetId: event.id,
                  });
                  setPickerModal(null);
                  notifyDataChanged();
                  showToast(`Linked ${s.document.title}`, 'success');
                }}
                style={[styles.pickRow, { borderBottomColor: t.border }]}>
                <DocumentThumbnail
                  assetId={s.primaryAssetId}
                  asset={s.primaryAsset}
                  mimeType={s.primaryMimeType}
                  restricted={s.document.sensitivity === 'restricted'}
                  size={28}
                />
                <Text style={{ color: t.text, fontWeight: '500', flex: 1 }}>{s.document.title}</Text>
              </Pressable>
            ))
          )}
        </ScrollView>
      </BottomSheetModal>

      {batchPhotos.length > 0 ? (
        <BatchImportModal
          pickedFiles={batchPhotos}
          categories={categories}
          collections={collections}
          people={people}
          importing={importingBatch}
          progress={batchProgress}
          onCancel={() => {
            setBatchPhotos([]);
            setBatchProgress(null);
          }}
          onConfirm={async (payload) => {
            setImportingBatch(true);
            setBatchProgress({ done: 0, total: batchPhotos.length });
            try {
              let done = 0;
              for (const file of batchPhotos) {
                const links: { targetType: 'event' | 'person'; targetId: string }[] = [
                  { targetType: 'event', targetId: event.id },
                ];
                if (payload.personId) {
                  links.push({ targetType: 'person', targetId: payload.personId });
                }
                const { detail } = await importNewDocumentFromLocalFile({
                  session,
                  file,
                  title: file.name.replace(/\.[^.]+$/, '') || `${event.title} Photo`,
                  documentDateDisplay: event.dateDisplay,
                  sensitivity: payload.sensitivity,
                  role: 'original',
                  categoryIds: payload.categoryIds,
                  linkTo: links,
                });
                if (payload.collectionId) {
                  await addDocumentToCollection(session.db, {
                    collectionId: payload.collectionId,
                    documentId: detail.document.id,
                  });
                }
                done += 1;
                setBatchProgress({ done, total: batchPhotos.length });
              }
              setBatchPhotos([]);
              setBatchProgress(null);
              triggerSuccessHaptic();
              showToast(`Imported ${done} photos into "${event.title}"`, 'success');
              notifyDataChanged();
            } catch (err) {
              Alert.alert('Import Failed', err instanceof Error ? err.message : 'Unable to import photos');
            } finally {
              setImportingBatch(false);
              setBatchProgress(null);
            }
          }}
        />
      ) : null}

      {inAppImage ? (
        <ImagePreviewModal
          uri={inAppImage.uri}
          title={inAppImage.doc.title}
          onClose={() => {
            const stale = inAppImage.uri;
            setInAppImage(null);
            deletePreviewFileUri(stale);
          }}
          onShare={() => {
            const target = inAppImage;
            setInAppImage(null);
            deletePreviewFileUri(target.uri);
            const runShare = () =>
              setTimeout(() => {
                void shareDocumentFile({
                  session,
                  asset: target.asset,
                  filename: target.filename,
                  title: target.doc.title,
                  sensitivity: target.doc.sensitivity,
                }).catch((err) => {
                  Alert.alert('Share Failed', err instanceof Error ? err.message : 'Unable to share file');
                });
              }, 260);
            if (target.doc.sensitivity === 'restricted') {
              Alert.alert(
                'Export Restricted Record?',
                'This temporarily sends an unencrypted copy to the app you choose.',
                [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Export', onPress: runShare },
                ]
              );
            } else {
              runShare();
            }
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
  card: { borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, padding: 14, gap: 8 },
  headerRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  editBtn: {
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
    paddingHorizontal: 4,
    marginTop: 4,
  },
  sectionHeaderLabel: { fontSize: 11, fontWeight: '700', letterSpacing: 0.6 },
  groupCard: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  groupedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  inlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  title: { fontSize: 19, fontWeight: '700' },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { borderRadius: 999, paddingHorizontal: 11, paddingVertical: 5.5 },
  pickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  dangerBtn: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
    marginTop: 6,
  },
  sheetTitle: { fontSize: 17, fontWeight: '700' },
  fieldLabel: { fontSize: 11, fontWeight: '700', letterSpacing: 0.6 },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 9,
    paddingHorizontal: 11,
    paddingVertical: 9,
    fontSize: 14,
  },
  modalActions: { flexDirection: 'row', gap: 8, marginTop: 4 },
  modalBtn: { flex: 1, paddingVertical: 11, borderRadius: 9, alignItems: 'center' },
});

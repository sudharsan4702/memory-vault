import Ionicons from '@expo/vector-icons/Ionicons';
import React, { useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useColorScheme,
  View,
} from 'react-native';

import { PersonAvatar } from '@/components/PersonAvatar';
import { FuzzyDateInput } from '@/components/ui/FuzzyDateInput';
import { ModalSecurityOverlay } from '@/components/ui/ModalSecurityOverlay';
import { Palette } from '@/constants/theme';
import type {
  Category,
  Collection,
  DocumentFileRole,
  Person,
  Sensitivity,
  Tag,
} from '@/domain/types';
import type { PickedLocalFile } from '@/services/fileService';
import { FILE_ROLE_OPTIONS, formatBytes } from './documentHelpers';

interface DocumentImportModalProps {
  pickedFile: PickedLocalFile;
  duplicateFound: boolean;
  categories: Category[];
  tags: Tag[];
  collections: Collection[];
  people: Person[];
  importing: boolean;
  onCreateCategory: (name: string) => Promise<Category>;
  onCreateTag: (name: string) => Promise<Tag>;
  onCancel: () => void;
  onConfirm: (payload: {
    title: string;
    documentDateDisplay: string | null;
    sensitivity: Sensitivity;
    role: DocumentFileRole;
    categoryIds: string[];
    tagIds: string[];
    personId: string | null;
    collectionId: string | null;
  }) => Promise<void>;
}

export function DocumentImportModal({
  pickedFile,
  duplicateFound,
  categories,
  tags,
  collections,
  people,
  importing,
  onCreateCategory,
  onCreateTag,
  onCancel,
  onConfirm,
}: DocumentImportModalProps) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const t = Palette[scheme];

  const [title, setTitle] = useState(pickedFile.name.replace(/\.[^.]+$/, '') || pickedFile.name);
  const [selectedCats, setSelectedCats] = useState<string[]>([]);
  const [selectedPersonId, setSelectedPersonId] = useState<string | null>(null);
  const [personPickerOpen, setPersonPickerOpen] = useState(false);
  const [personQuery, setPersonQuery] = useState('');

  const [showMore, setShowMore] = useState(false);
  const [dateDisplay, setDateDisplay] = useState('');
  const [role, setRole] = useState<DocumentFileRole>('original');
  const [sensitivity, setSensitivity] = useState<Sensitivity>('standard');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [selectedCollectionId, setSelectedCollectionId] = useState<string | null>(null);

  const [newCatInput, setNewCatInput] = useState('');
  const [addingCat, setAddingCat] = useState(false);
  const [newTagInput, setNewTagInput] = useState('');
  const [addingTag, setAddingTag] = useState(false);

  const filteredPeople = useMemo(() => {
    const q = personQuery.trim().toLowerCase();
    if (!q) return people;
    return people.filter((p) => p.displayName.toLowerCase().includes(q));
  }, [people, personQuery]);

  const selectedPerson = useMemo(
    () => people.find((p) => p.id === selectedPersonId) ?? null,
    [people, selectedPersonId]
  );

  const toggle = (list: string[], id: string) =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  return (
    <Modal
      visible
      transparent
      animationType="slide"
      onRequestClose={() => {
        if (!importing) onCancel();
      }}>
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView contentContainerStyle={styles.scrollWrap} keyboardShouldPersistTaps="handled">
          <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
            <View style={styles.headerRow}>
              <Text style={[styles.title, { color: t.text }]}>Store Document</Text>
              <Pressable disabled={importing} onPress={onCancel}>
                <Ionicons name="close" size={22} color={t.textSecondary} />
              </Pressable>
            </View>

            <View style={[styles.fileBanner, { backgroundColor: t.surfaceMuted }]}>
              <Ionicons name="document-attach-outline" size={18} color={t.accent} />
              <Text numberOfLines={1} style={{ color: t.text, fontSize: 13, fontWeight: '600', flex: 1 }}>
                {pickedFile.name}
              </Text>
              {pickedFile.size ? (
                <Text style={{ color: t.textSecondary, fontSize: 12 }}>
                  {formatBytes(pickedFile.size)}
                </Text>
              ) : null}
            </View>

            {duplicateFound ? (
              <View style={[styles.noticeBox, { backgroundColor: t.accentSoft }]}>
                <Text style={{ color: t.accentText, fontSize: 12 }}>
                  Identical bytes already exist in your vault. Physical storage will be reused
                  automatically without duplicating disk space.
                </Text>
              </View>
            ) : null}

            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: t.textSecondary }]}>Title</Text>
              <TextInput
                value={title}
                onChangeText={setTitle}
                placeholder="Document title *"
                placeholderTextColor={t.textMuted}
                style={[
                  styles.input,
                  { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted },
                ]}
              />
            </View>

            <View style={styles.fieldGroup}>
              <View style={styles.headerRow}>
                <Text style={[styles.label, { color: t.textSecondary }]}>Category (what is it?)</Text>
                <Pressable onPress={() => setAddingCat((v) => !v)}>
                  <Text style={{ color: t.accentText, fontSize: 12, fontWeight: '600' }}>
                    {addingCat ? 'Done' : '+ New'}
                  </Text>
                </Pressable>
              </View>
              {addingCat ? (
                <View style={styles.inlineAdd}>
                  <TextInput
                    value={newCatInput}
                    onChangeText={setNewCatInput}
                    placeholder="Category name…"
                    placeholderTextColor={t.textMuted}
                    style={[
                      styles.input,
                      { flex: 1, color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted },
                    ]}
                  />
                  <Pressable
                    onPress={async () => {
                      if (!newCatInput.trim()) return;
                      const created = await onCreateCategory(newCatInput.trim());
                      setSelectedCats((prev) => [...prev, created.id]);
                      setNewCatInput('');
                      setAddingCat(false);
                    }}
                    style={[styles.inlineAddBtn, { backgroundColor: t.accent }]}>
                    <Text style={{ color: '#FFFFFF', fontWeight: '600', fontSize: 13 }}>Add</Text>
                  </Pressable>
                </View>
              ) : null}
              <View style={styles.chipWrap}>
                {categories.map((cat) => {
                  const active = selectedCats.includes(cat.id);
                  return (
                    <Pressable
                      key={cat.id}
                      onPress={() => setSelectedCats((prev) => toggle(prev, cat.id))}
                      style={[
                        styles.chip,
                        { backgroundColor: active ? t.accent : t.surfaceMuted },
                      ]}>
                      <Text style={{ color: active ? '#FFFFFF' : t.text, fontSize: 12, fontWeight: '600' }}>
                        {cat.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {/* Searchable Person Picker */}
            {people.length > 0 ? (
              <View style={styles.fieldGroup}>
                <Text style={[styles.label, { color: t.textSecondary }]}>
                  Belongs to Person (optional)
                </Text>
                <Pressable
                  onPress={() => setPersonPickerOpen((v) => !v)}
                  style={[
                    styles.selectorRow,
                    { backgroundColor: t.surfaceMuted, borderColor: t.border },
                  ]}>
                  {selectedPerson ? (
                    <>
                      <PersonAvatar
                        name={selectedPerson.displayName}
                        avatarAssetId={selectedPerson.avatarAssetId}
                        size={26}
                      />
                      <Text style={{ color: t.text, fontWeight: '600', flex: 1 }}>
                        {selectedPerson.displayName}
                      </Text>
                      <Pressable onPress={() => setSelectedPersonId(null)}>
                        <Ionicons name="close-circle" size={18} color={t.textMuted} />
                      </Pressable>
                    </>
                  ) : (
                    <>
                      <Ionicons name="person-outline" size={17} color={t.textMuted} />
                      <Text style={{ color: t.textMuted, flex: 1, fontSize: 14 }}>
                        Tap to choose a person…
                      </Text>
                      <Ionicons
                        name={personPickerOpen ? 'chevron-up' : 'chevron-down'}
                        size={17}
                        color={t.textMuted}
                      />
                    </>
                  )}
                </Pressable>

                {personPickerOpen ? (
                  <View style={[styles.pickerDropdown, { borderColor: t.border, backgroundColor: t.surfaceMuted }]}>
                    <TextInput
                      value={personQuery}
                      onChangeText={setPersonQuery}
                      placeholder="Filter people…"
                      placeholderTextColor={t.textMuted}
                      style={[
                        styles.input,
                        { color: t.text, borderColor: t.border, backgroundColor: t.surface },
                      ]}
                    />
                    <ScrollView style={{ maxHeight: 150 }} nestedScrollEnabled>
                      {filteredPeople.map((p) => (
                        <Pressable
                          key={p.id}
                          onPress={() => {
                            setSelectedPersonId(p.id);
                            setPersonPickerOpen(false);
                          }}
                          style={[styles.personPickRow, { borderBottomColor: t.border }]}>
                          <PersonAvatar
                            name={p.displayName}
                            avatarAssetId={p.avatarAssetId}
                            size={28}
                          />
                          <Text style={{ color: t.text, fontWeight: '500', flex: 1 }}>
                            {p.displayName}
                          </Text>
                        </Pressable>
                      ))}
                    </ScrollView>
                  </View>
                ) : null}
              </View>
            ) : null}

            {/* Progressive Disclosure: Advanced Options */}
            <Pressable
              onPress={() => setShowMore((v) => !v)}
              style={styles.advancedToggle}>
              <Ionicons
                name={showMore ? 'chevron-up' : 'chevron-down'}
                size={16}
                color={t.accentText}
              />
              <Text style={{ color: t.accentText, fontSize: 13, fontWeight: '600' }}>
                {showMore
                  ? 'Hide extra options'
                  : 'Date, copy type, lock, tags & collection (optional)'}
              </Text>
            </Pressable>

            {showMore ? (
              <View style={[styles.advancedBox, { backgroundColor: t.surfaceMuted }]}>
                <View style={styles.fieldGroup}>
                  <Text style={[styles.label, { color: t.textSecondary }]}>Document Date</Text>
                  <FuzzyDateInput
                    value={dateDisplay}
                    onChangeText={setDateDisplay}
                    placeholder="e.g. 2018-05-10, May 2018, or ~2015"
                    inputBackgroundColor={t.surface}
                  />
                </View>

                <View style={styles.fieldGroup}>
                  <Text style={[styles.label, { color: t.textSecondary }]}>Copy Type</Text>
                  <View style={styles.chipWrap}>
                    {FILE_ROLE_OPTIONS.map((opt) => {
                      const active = role === opt.value;
                      return (
                        <Pressable
                          key={opt.value}
                          onPress={() => setRole(opt.value)}
                          style={[
                            styles.chip,
                            { backgroundColor: active ? t.accent : t.surface },
                          ]}>
                          <Text
                            style={{
                              color: active ? '#FFFFFF' : t.text,
                              fontSize: 12,
                            }}>
                            {opt.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                <View style={styles.fieldGroup}>
                  <Text style={[styles.label, { color: t.textSecondary }]}>Privacy Lock</Text>
                  <View style={styles.chipWrap}>
                    {(['standard', 'restricted'] as Sensitivity[]).map((s) => {
                      const active = sensitivity === s;
                      return (
                        <Pressable
                          key={s}
                          onPress={() => setSensitivity(s)}
                          style={[
                            styles.chip,
                            {
                              backgroundColor: active
                                ? s === 'restricted'
                                  ? t.warning
                                  : t.accent
                                : t.surface,
                            },
                          ]}>
                          <Text
                            style={{
                              color: active ? (s === 'restricted' ? t.onWarning : '#FFFFFF') : t.text,
                              fontSize: 12,
                            }}>
                            {s === 'restricted' ? 'Restricted (Ask auth to open)' : 'Standard'}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                <View style={styles.fieldGroup}>
                  <View style={styles.headerRow}>
                    <Text style={[styles.label, { color: t.textSecondary }]}>Tags</Text>
                    <Pressable onPress={() => setAddingTag((v) => !v)}>
                      <Text style={{ color: t.accentText, fontSize: 12, fontWeight: '600' }}>
                        {addingTag ? 'Done' : '+ New Tag'}
                      </Text>
                    </Pressable>
                  </View>
                  {addingTag ? (
                    <View style={styles.inlineAdd}>
                      <TextInput
                        value={newTagInput}
                        onChangeText={setNewTagInput}
                        placeholder="Tag name…"
                        placeholderTextColor={t.textMuted}
                        style={[
                          styles.input,
                          { flex: 1, color: t.text, borderColor: t.border, backgroundColor: t.surface },
                        ]}
                      />
                      <Pressable
                        onPress={async () => {
                          if (!newTagInput.trim()) return;
                          const created = await onCreateTag(newTagInput.trim());
                          setSelectedTags((prev) => [...prev, created.id]);
                          setNewTagInput('');
                          setAddingTag(false);
                        }}
                        style={[styles.inlineAddBtn, { backgroundColor: t.success }]}>
                        <Text style={{ color: t.onSuccess, fontWeight: '600', fontSize: 13 }}>
                          Add
                        </Text>
                      </Pressable>
                    </View>
                  ) : null}
                  <View style={styles.chipWrap}>
                    {tags.map((tg) => {
                      const active = selectedTags.includes(tg.id);
                      return (
                        <Pressable
                          key={tg.id}
                          onPress={() => setSelectedTags((prev) => toggle(prev, tg.id))}
                          style={[
                            styles.chip,
                            { backgroundColor: active ? t.success : t.surface },
                          ]}>
                          <Text
                            style={{
                              color: active ? t.onSuccess : t.text,
                              fontSize: 12,
                            }}>
                            #{tg.name}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                {collections.length > 0 ? (
                  <View style={styles.fieldGroup}>
                    <Text style={[styles.label, { color: t.textSecondary }]}>
                      Add to Collection (optional)
                    </Text>
                    <View style={styles.chipWrap}>
                      {collections.map((col) => {
                        const active = selectedCollectionId === col.id;
                        return (
                          <Pressable
                            key={col.id}
                            onPress={() => setSelectedCollectionId(active ? null : col.id)}
                            style={[
                              styles.chip,
                              { backgroundColor: active ? t.accent : t.surface },
                            ]}>
                            <Text
                              style={{
                                color: active ? '#FFFFFF' : t.text,
                                fontSize: 12,
                              }}>
                              {col.name}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                ) : null}
              </View>
            ) : null}

            <View style={styles.actions}>
              <Pressable
                disabled={importing}
                onPress={onCancel}
                style={[styles.actionBtn, { backgroundColor: t.surfaceMuted, opacity: importing ? 0.5 : 1 }]}>
                <Text style={{ color: t.text, fontWeight: '600' }}>Cancel</Text>
              </Pressable>
              <Pressable
                disabled={importing}
                onPress={() =>
                  void onConfirm({
                    title: title.trim() || pickedFile.name,
                    documentDateDisplay: dateDisplay.trim() || null,
                    sensitivity,
                    role,
                    categoryIds: selectedCats,
                    tagIds: selectedTags,
                    personId: selectedPersonId,
                    collectionId: selectedCollectionId,
                  })
                }
                style={[styles.actionBtn, { backgroundColor: t.accent }]}>
                <Text style={{ color: '#FFFFFF', fontWeight: '600' }}>
                  {importing ? 'Encrypting…' : 'Save to Vault'}
                </Text>
              </Pressable>
            </View>
          </View>
        </ScrollView>
        <ModalSecurityOverlay />
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    padding: 16,
  },
  scrollWrap: { flexGrow: 1, justifyContent: 'center' },
  card: { borderRadius: 20, borderWidth: 1, padding: 18, gap: 12 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 18, fontWeight: '700' },
  fileBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 10,
  },
  noticeBox: { borderRadius: 10, padding: 10 },
  fieldGroup: { gap: 6 },
  label: { fontSize: 12, fontWeight: '600' },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
  },
  inlineAdd: { flexDirection: 'row', gap: 8 },
  inlineAddBtn: { borderRadius: 10, paddingHorizontal: 14, justifyContent: 'center' },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { borderRadius: 999, paddingHorizontal: 11, paddingVertical: 6 },
  selectorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  pickerDropdown: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 8,
    gap: 6,
  },
  personPickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  advancedToggle: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 2 },
  advancedBox: { borderRadius: 12, padding: 12, gap: 10 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 4 },
  actionBtn: { flex: 1, paddingVertical: 12, borderRadius: 11, alignItems: 'center' },
});

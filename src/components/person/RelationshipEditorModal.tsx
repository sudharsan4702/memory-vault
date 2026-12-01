import Ionicons from '@expo/vector-icons/Ionicons';
import React, { useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, useColorScheme, View } from 'react-native';

import { PersonAvatar } from '@/components/PersonAvatar';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { FuzzyDateInput } from '@/components/ui/FuzzyDateInput';
import { Palette } from '@/constants/theme';
import type { Person, Relationship } from '@/domain/types';
import {
  findPresetForRelationship,
  RELATIONSHIP_PRESETS,
  type RelationshipPreset,
} from './factPresets';

interface RelationshipEditorModalProps {
  visible: boolean;
  subjectPerson: Person;
  otherPeople: Person[];
  editingRelationship?: Relationship | null;
  onCreatePerson?: (name: string) => Promise<Person>;
  onClose: () => void;
  onSave: (payload: {
    targetPersonId: string;
    preset: RelationshipPreset;
    isCurrent: boolean;
    validFrom: string | null;
    notes: string | null;
  }) => Promise<void>;
}

export function RelationshipEditorModal({
  visible,
  subjectPerson,
  otherPeople,
  editingRelationship = null,
  onCreatePerson,
  onClose,
  onSave,
}: RelationshipEditorModalProps) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const t = Palette[scheme];

  const isEditing = Boolean(editingRelationship);
  const initialOtherId = editingRelationship
    ? editingRelationship.sourcePersonId === subjectPerson.id
      ? editingRelationship.targetPersonId
      : editingRelationship.sourcePersonId
    : null;
  const initialFlip = Boolean(
    editingRelationship && editingRelationship.targetPersonId === subjectPerson.id
  );

  const [personQuery, setPersonQuery] = useState('');
  const [targetId, setTargetId] = useState<string | null>(initialOtherId);
  const [createdPeople, setCreatedPeople] = useState<Person[]>([]);
  const [preset, setPreset] = useState<RelationshipPreset>(() =>
    editingRelationship
      ? findPresetForRelationship(
          editingRelationship.relationshipType,
          editingRelationship.sourceRole,
          editingRelationship.targetRole,
          initialFlip
        )
      : RELATIONSHIP_PRESETS[0]
  );
  const [showDetails, setShowDetails] = useState(
    Boolean(
      editingRelationship &&
        (!editingRelationship.isCurrent ||
          editingRelationship.validFrom ||
          editingRelationship.notes)
    )
  );
  const [isCurrent, setIsCurrent] = useState(
    editingRelationship ? editingRelationship.isCurrent : true
  );
  const [sinceText, setSinceText] = useState(editingRelationship?.validFrom ?? '');
  const [notes, setNotes] = useState(editingRelationship?.notes ?? '');

  const allChoices = useMemo(() => {
    const map = new Map<string, Person>();
    for (const p of otherPeople) map.set(p.id, p);
    for (const p of createdPeople) map.set(p.id, p);
    return Array.from(map.values());
  }, [otherPeople, createdPeople]);

  const filteredPeople = useMemo(() => {
    const q = personQuery.trim().toLowerCase();
    if (!q) return allChoices;
    return allChoices.filter((p) => p.displayName.toLowerCase().includes(q));
  }, [allChoices, personQuery]);

  const selectedPerson = useMemo(
    () => allChoices.find((p) => p.id === targetId) ?? null,
    [allChoices, targetId]
  );

  const trimmedQuery = personQuery.trim();
  const canCreateInline =
    Boolean(onCreatePerson) &&
    trimmedQuery.length > 0 &&
    !allChoices.some((p) => p.displayName.trim().toLowerCase() === trimmedQuery.toLowerCase());

  const handleSave = async () => {
    if (!targetId) {
      Alert.alert('Choose a Person', 'Select who you want to connect.');
      return;
    }
    await onSave({
      targetPersonId: targetId,
      preset,
      isCurrent,
      validFrom: sinceText.trim() || null,
      notes: notes.trim() || null,
    });
  };

  return (
    <BottomSheetModal visible={visible} onClose={onClose}>
      <View style={styles.headerRow}>
        <Text style={[styles.title, { color: t.text }]}>
          {isEditing ? 'Edit Connection' : 'Connect Person'}
        </Text>
        <Pressable onPress={onClose} hitSlop={8}>
          <Ionicons name="close" size={22} color={t.textSecondary} />
        </Pressable>
      </View>

      {allChoices.length === 0 && !onCreatePerson ? (
        <Text style={{ color: t.textMuted, fontSize: 13 }}>
          Add another person to your People directory first before connecting relationships.
        </Text>
      ) : (
        <>
          <Text style={[styles.label, { color: t.textSecondary }]}>
            {isEditing ? 'Connected person' : `1. Who is connected to ${subjectPerson.displayName}?`}
          </Text>

          {selectedPerson ? (
            <Pressable
              disabled={isEditing}
              onPress={() => {
                if (!isEditing) setTargetId(null);
              }}
              style={[styles.selectedPill, { backgroundColor: t.accentSoft }]}>
              <PersonAvatar
                name={selectedPerson.displayName}
                avatarAssetId={selectedPerson.avatarAssetId}
                size={32}
              />
              <Text style={{ color: t.accentText, fontWeight: '700', flex: 1 }}>
                {selectedPerson.displayName}
              </Text>
              {!isEditing ? (
                <Text style={{ color: t.accentText, fontSize: 12, fontWeight: '600' }}>Change</Text>
              ) : null}
            </Pressable>
          ) : (
            <>
              <TextInput
                value={personQuery}
                onChangeText={setPersonQuery}
                placeholder={onCreatePerson ? 'Search or type a new name…' : 'Search people…'}
                placeholderTextColor={t.textMuted}
                style={[
                  styles.input,
                  { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted },
                ]}
              />
              <ScrollView style={styles.peopleList} nestedScrollEnabled>
                {canCreateInline && onCreatePerson ? (
                  <Pressable
                    onPress={async () => {
                      const created = await onCreatePerson(trimmedQuery);
                      setCreatedPeople((prev) => [...prev, created]);
                      setTargetId(created.id);
                      setPersonQuery('');
                    }}
                    style={[styles.personRow, { borderBottomColor: t.border }]}>
                    <Ionicons name="person-add-outline" size={18} color={t.accentText} />
                    <Text style={{ color: t.accentText, fontWeight: '600', flex: 1 }}>
                      + Create &ldquo;{trimmedQuery}&rdquo;
                    </Text>
                  </Pressable>
                ) : null}
                {filteredPeople.length === 0 && !canCreateInline ? (
                  <Text style={{ color: t.textMuted, fontSize: 13, paddingVertical: 10 }}>
                    No people found.
                  </Text>
                ) : (
                  filteredPeople.map((p) => (
                    <Pressable
                      key={p.id}
                      onPress={() => setTargetId(p.id)}
                      style={[styles.personRow, { borderBottomColor: t.border }]}>
                      <PersonAvatar
                        name={p.displayName}
                        avatarAssetId={p.avatarAssetId}
                        size={32}
                      />
                      <Text style={{ color: t.text, fontWeight: '500', flex: 1 }}>
                        {p.displayName}
                      </Text>
                      <Ionicons name="add-circle-outline" size={18} color={t.accent} />
                    </Pressable>
                  ))
                )}
              </ScrollView>
            </>
          )}

          <Text style={[styles.label, { color: t.textSecondary }]}>
            {isEditing ? 'Relationship' : `2. ${selectedPerson ? `${selectedPerson.displayName} is` : 'They are'} ${subjectPerson.displayName}'s…`}
          </Text>
          <View style={styles.chipRow}>
            {RELATIONSHIP_PRESETS.map((item) => {
              const active = preset.key === item.key;
              return (
                <Pressable
                  key={item.key}
                  onPress={() => setPreset(item)}
                  style={[
                    styles.chip,
                    { backgroundColor: active ? t.accent : t.surfaceMuted },
                  ]}>
                  <Text
                    style={{
                      color: active ? '#FFFFFF' : t.text,
                      fontSize: 12,
                      fontWeight: '600',
                    }}>
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Pressable
            onPress={() => setShowDetails((v) => !v)}
            style={styles.advancedToggle}>
            <Ionicons
              name={showDetails ? 'chevron-up' : 'chevron-down'}
              size={16}
              color={t.accentText}
            />
            <Text style={{ color: t.accentText, fontSize: 13, fontWeight: '600' }}>
              {showDetails ? 'Hide dates & note' : 'Add status, date or note (optional)'}
            </Text>
          </Pressable>

          {showDetails ? (
            <View style={[styles.advancedBox, { backgroundColor: t.surfaceMuted }]}>
              <View style={styles.chipRow}>
                <Pressable
                  onPress={() => setIsCurrent(true)}
                  style={[
                    styles.chip,
                    { backgroundColor: isCurrent ? t.success : t.surface },
                  ]}>
                  <Text
                    style={{
                      color: isCurrent ? t.onSuccess : t.text,
                      fontSize: 12,
                      fontWeight: '600',
                    }}>
                    Current
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => setIsCurrent(false)}
                  style={[
                    styles.chip,
                    { backgroundColor: !isCurrent ? t.warning : t.surface },
                  ]}>
                  <Text
                    style={{
                      color: !isCurrent ? t.onWarning : t.text,
                      fontSize: 12,
                      fontWeight: '600',
                    }}>
                    Past
                  </Text>
                </Pressable>
              </View>
              <FuzzyDateInput
                value={sinceText}
                onChangeText={setSinceText}
                placeholder="Since (e.g. 2016 or May 2021)"
                inputBackgroundColor={t.surface}
              />
              <TextInput
                value={notes}
                onChangeText={setNotes}
                placeholder="Where you met or context note"
                placeholderTextColor={t.textMuted}
                style={[
                  styles.input,
                  { color: t.text, borderColor: t.border, backgroundColor: t.surface },
                ]}
              />
            </View>
          ) : null}
        </>
      )}

      <View style={styles.actions}>
        <Pressable
          onPress={onClose}
          style={[styles.actionBtn, { backgroundColor: t.surfaceMuted }]}>
          <Text style={{ color: t.text, fontWeight: '600' }}>Cancel</Text>
        </Pressable>
        {(allChoices.length > 0 || onCreatePerson) ? (
          <Pressable
            onPress={() => void handleSave()}
            style={[styles.actionBtn, { backgroundColor: t.accent }]}>
            <Text style={{ color: '#FFFFFF', fontWeight: '600' }}>
              {isEditing ? 'Update' : 'Save Connection'}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 18, fontWeight: '700' },
  label: { fontSize: 12, fontWeight: '600' },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  peopleList: { maxHeight: 160 },
  personRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  selectedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 12,
  },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { borderRadius: 999, paddingHorizontal: 11, paddingVertical: 6 },
  advancedToggle: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 2 },
  advancedBox: { borderRadius: 12, padding: 12, gap: 8 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 4 },
  actionBtn: { flex: 1, paddingVertical: 12, borderRadius: 11, alignItems: 'center' },
});

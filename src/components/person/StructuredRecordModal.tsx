import Ionicons from '@expo/vector-icons/Ionicons';
import React, { useState } from 'react';
import {
  Alert,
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

import { FuzzyDateInput } from '@/components/ui/FuzzyDateInput';
import { ModalSecurityOverlay } from '@/components/ui/ModalSecurityOverlay';
import { Palette } from '@/constants/theme';
import type {
  DocumentRecord,
  FactType,
  PersonFact,
  StructuredFactPayload,
  StructuredField,
} from '@/domain/types';
import {
  buildStructuredValueText,
  ID_ACCOUNT_PRESETS,
  parseStructuredPayload,
  type StructuredRecordPreset,
} from './factPresets';

interface StructuredRecordModalProps {
  editingFact: PersonFact | null;
  availableDocuments: DocumentRecord[];
  onClose: () => void;
  onSave: (payload: {
    factType: FactType;
    label: string;
    valueText: string;
    valueJson: Record<string, unknown>;
    sourceNote: string | null;
    isCurrent: boolean;
  }) => Promise<void>;
  onDelete?: (factId: string) => Promise<void>;
}

export function StructuredRecordModal({
  editingFact,
  availableDocuments,
  onClose,
  onSave,
  onDelete,
}: StructuredRecordModalProps) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const t = Palette[scheme];

  const existingStructured = editingFact ? parseStructuredPayload(editingFact.valueJson) : null;

  const [step, setStep] = useState<'pick' | 'form'>(editingFact ? 'form' : 'pick');
  const [factType, setFactType] = useState<FactType>(editingFact?.factType ?? 'id_record');
  const [presetKey, setPresetKey] = useState<string>(
    existingStructured?.presetKey ?? 'custom_group'
  );
  const [title, setTitle] = useState(editingFact?.label ?? '');
  const groupName = existingStructured?.group ?? 'IDs & Accounts';

  const [fields, setFields] = useState<StructuredField[]>(() => {
    if (existingStructured?.fields?.length) {
      return existingStructured.fields;
    }
    if (editingFact) {
      return [{ key: editingFact.label || 'Value', value: editingFact.valueText }];
    }
    return [{ key: 'Number / ID', value: '' }];
  });

  const [masked, setMasked] = useState<boolean>(existingStructured?.masked ?? false);
  const [linkedDocId, setLinkedDocId] = useState<string | null>(
    existingStructured?.linkedDocumentId ?? null
  );
  const [docPickerOpen, setDocPickerOpen] = useState(false);
  const [sourceNote, setSourceNote] = useState(editingFact?.sourceNote ?? '');
  const [isCurrent, setIsCurrent] = useState(editingFact ? editingFact.isCurrent : true);
  const [showOptions, setShowOptions] = useState(
    Boolean(
      existingStructured?.presetKey === 'custom_group' ||
        existingStructured?.linkedDocumentId ||
        editingFact?.sourceNote ||
        (editingFact && !editingFact.isCurrent)
    )
  );

  const selectPreset = (preset: StructuredRecordPreset) => {
    setFactType(preset.factType);
    setPresetKey(preset.key);
    setTitle(preset.key === 'custom_group' ? '' : preset.title);
    setMasked(preset.maskedByDefault);
    setFields(preset.defaultFields.map((f) => ({ key: f.key, value: '' })));
    setShowOptions(preset.key === 'custom_group');
    setStep('form');
  };

  const updateField = (index: number, patch: Partial<StructuredField>) => {
    setFields((prev) => prev.map((f, i) => (i === index ? { ...f, ...patch } : f)));
  };

  const removeField = (index: number) => {
    setFields((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== index)));
  };

  const addFieldRow = () => {
    setFields((prev) => [...prev, { key: '', value: '' }]);
  };

  const handleSave = async () => {
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      Alert.alert('Title Required', 'Give this card a recognizable name (e.g. Aadhaar, SBI Account).');
      return;
    }

    const cleanedFields = fields
      .map((f) => ({ key: f.key.trim() || 'Value', value: f.value.trim() }))
      .filter((f) => f.value.length > 0);

    if (cleanedFields.length === 0) {
      Alert.alert('Value Required', 'Enter at least one ID number or field value.');
      return;
    }

    const finalGroup = groupName.trim() || 'IDs & Accounts';
    const payloadJson: StructuredFactPayload = {
      group: finalGroup,
      presetKey,
      masked,
      linkedDocumentId: linkedDocId,
      fields: cleanedFields,
    };

    await onSave({
      factType,
      label: cleanTitle,
      valueText: buildStructuredValueText(cleanedFields),
      valueJson: payloadJson as unknown as Record<string, unknown>,
      sourceNote: sourceNote.trim() || null,
      isCurrent,
    });
  };

  const linkedDoc = availableDocuments.find((d) => d.id === linkedDocId) ?? null;

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView contentContainerStyle={styles.scrollWrap} keyboardShouldPersistTaps="handled">
          <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
            {step === 'pick' ? (
              <>
                <View style={styles.headerRow}>
                  <Text style={[styles.title, { color: t.text }]}>Add ID or Account</Text>
                  <Pressable onPress={onClose}>
                    <Ionicons name="close" size={22} color={t.textSecondary} />
                  </Pressable>
                </View>

                <View style={styles.grid}>
                  {ID_ACCOUNT_PRESETS.map((preset) => (
                    <Pressable
                      key={preset.key}
                      onPress={() => selectPreset(preset)}
                      style={[
                        styles.gridTile,
                        { backgroundColor: t.surfaceMuted, borderColor: t.border },
                      ]}>
                      <Ionicons name={preset.icon} size={20} color={t.accent} />
                      <Text style={[styles.tileText, { color: t.text }]}>{preset.title}</Text>
                    </Pressable>
                  ))}
                </View>
              </>
            ) : (
              <>
                <View style={styles.headerRow}>
                  <View style={styles.titleWithBack}>
                    {!editingFact ? (
                      <Pressable onPress={() => setStep('pick')} style={{ paddingRight: 4 }}>
                        <Ionicons name="arrow-back" size={20} color={t.text} />
                      </Pressable>
                    ) : null}
                    <Text style={[styles.title, { color: t.text }]}>
                      {editingFact ? `Edit ${title || 'Record'}` : title || 'Custom Card'}
                    </Text>
                  </View>
                  <Pressable onPress={onClose}>
                    <Ionicons name="close" size={22} color={t.textSecondary} />
                  </Pressable>
                </View>

                {showOptions || presetKey === 'custom_group' ? (
                  <View style={styles.fieldGroup}>
                    <Text style={[styles.label, { color: t.textSecondary }]}>Card Name</Text>
                    <TextInput
                      value={title}
                      onChangeText={setTitle}
                      placeholder="e.g. Aadhaar, PAN Card, SBI Account"
                      placeholderTextColor={t.textMuted}
                      style={[
                        styles.input,
                        { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted },
                      ]}
                    />
                  </View>
                ) : null}

                <View style={styles.fieldGroup}>
                  {fields.map((field, idx) => (
                    <View key={idx} style={styles.multiFieldBox}>
                      {showOptions || presetKey === 'custom_group' ? (
                        <View style={styles.multiFieldRow}>
                          <TextInput
                            value={field.key}
                            onChangeText={(txt) => updateField(idx, { key: txt })}
                            placeholder="Field label (e.g. IFSC)"
                            placeholderTextColor={t.textMuted}
                            style={[
                              styles.keyInput,
                              { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted },
                            ]}
                          />
                          {fields.length > 1 ? (
                            <Pressable onPress={() => removeField(idx)} style={{ padding: 6 }}>
                              <Ionicons name="close-circle" size={18} color={t.textMuted} />
                            </Pressable>
                          ) : null}
                        </View>
                      ) : (
                        <Text style={[styles.label, { color: t.textSecondary }]}>
                          {field.key || 'Value'}
                        </Text>
                      )}
                      {field.key === 'Expiry Date' || field.key === 'Valid Till' ? (
                        <FuzzyDateInput
                          value={field.value}
                          onChangeText={(txt) => updateField(idx, { value: txt })}
                          placeholder={
                            ID_ACCOUNT_PRESETS.find((p) => p.key === presetKey)?.defaultFields[idx]
                              ?.placeholder ?? 'e.g. 2032-08-14'
                          }
                          showTodayPresets={false}
                        />
                      ) : (
                        <TextInput
                          value={field.value}
                          onChangeText={(txt) => updateField(idx, { value: txt })}
                          placeholder={
                            ID_ACCOUNT_PRESETS.find((p) => p.key === presetKey)?.defaultFields[idx]
                              ?.placeholder ?? 'Enter value *'
                          }
                          placeholderTextColor={t.textMuted}
                          autoFocus={idx === 0 && !editingFact && presetKey !== 'custom_group'}
                          autoCapitalize={presetKey === 'pan' || presetKey === 'passport' ? 'characters' : 'none'}
                          style={[
                            styles.input,
                            { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted },
                          ]}
                        />
                      )}
                    </View>
                  ))}
                  {showOptions ? (
                    <Pressable onPress={addFieldRow} style={{ alignSelf: 'flex-start', paddingTop: 2 }}>
                      <Text style={{ color: t.accentText, fontSize: 12, fontWeight: '700' }}>
                        + Add another field
                      </Text>
                    </Pressable>
                  ) : null}
                </View>

                <Pressable
                  onPress={() => setShowOptions((v) => !v)}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 2 }}>
                  <Ionicons
                    name={showOptions ? 'chevron-up' : 'chevron-down'}
                    size={16}
                    color={t.accentText}
                  />
                  <Text style={{ color: t.accentText, fontSize: 13, fontWeight: '600' }}>
                    {showOptions ? 'Hide extra options' : 'More options (rename, mask, link file)'}
                  </Text>
                </Pressable>

                {showOptions ? (
                  <View style={{ gap: 10 }}>
                    <View style={styles.chipRow}>
                      <Pressable
                        onPress={() => setMasked((v) => !v)}
                        style={[
                          styles.chip,
                          { backgroundColor: masked ? t.warning : t.surfaceMuted },
                        ]}>
                        <Text
                          style={{
                            color: masked ? t.onWarning : t.text,
                            fontSize: 12,
                            fontWeight: '600',
                          }}>
                          {masked ? 'Masked on screen (•••• 1234)' : 'Show full digits on screen'}
                        </Text>
                      </Pressable>

                      <Pressable
                        onPress={() => setIsCurrent((v) => !v)}
                        style={[
                          styles.chip,
                          { backgroundColor: isCurrent ? t.success : t.surfaceMuted },
                        ]}>
                        <Text
                          style={{
                            color: isCurrent ? t.onSuccess : t.text,
                            fontSize: 12,
                            fontWeight: '600',
                          }}>
                          {isCurrent ? 'Active' : 'Expired / Past'}
                        </Text>
                      </Pressable>
                    </View>

                    {availableDocuments.length > 0 ? (
                      <View style={styles.fieldGroup}>
                        <Pressable
                          onPress={() => setDocPickerOpen((v) => !v)}
                          style={[
                            styles.selectorRow,
                            { backgroundColor: t.surfaceMuted, borderColor: t.border },
                          ]}>
                          <Ionicons name="document-text-outline" size={16} color={t.accent} />
                          <Text numberOfLines={1} style={{ color: t.text, fontSize: 13, flex: 1 }}>
                            {linkedDoc
                              ? `Linked file: ${linkedDoc.title}`
                              : 'Link scanned file (optional)'}
                          </Text>
                          {linkedDoc ? (
                            <Pressable onPress={() => setLinkedDocId(null)}>
                              <Ionicons name="close-circle" size={17} color={t.textMuted} />
                            </Pressable>
                          ) : (
                            <Ionicons
                              name={docPickerOpen ? 'chevron-up' : 'chevron-down'}
                              size={16}
                              color={t.textMuted}
                            />
                          )}
                        </Pressable>
                        {docPickerOpen ? (
                          <ScrollView
                            style={[
                              styles.docDropdown,
                              { borderColor: t.border, backgroundColor: t.surfaceMuted },
                            ]}
                            nestedScrollEnabled>
                            {availableDocuments.map((d) => (
                              <Pressable
                                key={d.id}
                                onPress={() => {
                                  setLinkedDocId(d.id);
                                  setDocPickerOpen(false);
                                }}
                                style={[styles.docOption, { borderBottomColor: t.border }]}>
                                <Text style={{ color: t.text, fontSize: 13 }}>{d.title}</Text>
                              </Pressable>
                            ))}
                          </ScrollView>
                        ) : null}
                      </View>
                    ) : null}

                    <TextInput
                      value={sourceNote}
                      onChangeText={setSourceNote}
                      placeholder="Optional note (e.g. Joint account, Valid till 2030)"
                      placeholderTextColor={t.textMuted}
                      style={[
                        styles.input,
                        { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted },
                      ]}
                    />
                  </View>
                ) : null}

                <View style={styles.actions}>
                  {editingFact && onDelete ? (
                    <Pressable
                      onPress={() => {
                        Alert.alert('Remove Card?', 'Delete this ID/account entry?', [
                          { text: 'Cancel', style: 'cancel' },
                          {
                            text: 'Delete',
                            style: 'destructive',
                            onPress: () => void onDelete(editingFact.id),
                          },
                        ]);
                      }}
                      style={[styles.deleteBtn, { backgroundColor: t.dangerSoft }]}>
                      <Ionicons name="trash-outline" size={18} color={t.danger} />
                    </Pressable>
                  ) : null}
                  <Pressable
                    onPress={onClose}
                    style={[styles.actionBtn, { backgroundColor: t.surfaceMuted }]}>
                    <Text style={{ color: t.text, fontWeight: '600' }}>Cancel</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => void handleSave()}
                    style={[styles.actionBtn, { backgroundColor: t.accent }]}>
                    <Text style={{ color: '#FFFFFF', fontWeight: '600' }}>Save</Text>
                  </Pressable>
                </View>
              </>
            )}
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
  titleWithBack: { flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 },
  title: { fontSize: 18, fontWeight: '700' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  gridTile: {
    width: '48.5%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  tileText: { fontSize: 13, fontWeight: '600', flexShrink: 1 },
  fieldGroup: { gap: 6 },
  label: { fontSize: 12, fontWeight: '600' },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
  },
  multiFieldBox: { gap: 5 },
  multiFieldRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  keyInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 12,
    fontWeight: '600',
  },
  inlineBtn: { borderRadius: 10, paddingHorizontal: 14, justifyContent: 'center' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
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
  docDropdown: { maxHeight: 130, borderWidth: 1, borderRadius: 10, paddingHorizontal: 10 },
  docOption: { paddingVertical: 9, borderBottomWidth: StyleSheet.hairlineWidth },
  actions: { flexDirection: 'row', gap: 8, marginTop: 4 },
  actionBtn: { flex: 1, paddingVertical: 12, borderRadius: 11, alignItems: 'center' },
  deleteBtn: {
    width: 44,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

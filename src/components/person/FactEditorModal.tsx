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
import type { ConfidenceLevel, FactType, PersonFact } from '@/domain/types';
import { CONFIDENCE_OPTIONS, FACT_PRESETS, getFactPreset } from './factPresets';

interface FactEditorModalProps {
  visible: boolean;
  editingFact: PersonFact | null;
  initialFactType?: FactType | null;
  onSwitchToStructured?: () => void;
  onClose: () => void;
  onSave: (payload: {
    factType: FactType;
    label: string | null;
    valueText: string;
    fuzzyDateDisplay: string | null;
    isCurrent: boolean;
    confidence: ConfidenceLevel;
    sourceNote: string | null;
  }) => Promise<void>;
  onDelete?: (factId: string) => Promise<void>;
}

export function FactEditorModal({
  visible,
  editingFact,
  initialFactType,
  onSwitchToStructured,
  onClose,
  onSave,
  onDelete,
}: FactEditorModalProps) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const t = Palette[scheme];

  const [selectedType, setSelectedType] = useState<FactType | null>(
    editingFact?.factType ?? initialFactType ?? null
  );
  const [label, setLabel] = useState(editingFact?.label ?? '');
  const [valueText, setValueText] = useState(editingFact?.valueText ?? '');
  const [dateText, setDateText] = useState(editingFact?.fuzzyDateDisplay ?? '');
  const [isCurrent, setIsCurrent] = useState(editingFact ? editingFact.isCurrent : true);
  const [confidence, setConfidence] = useState<ConfidenceLevel>(
    editingFact?.confidence ?? 'verified'
  );
  const [sourceNote, setSourceNote] = useState(editingFact?.sourceNote ?? '');
  const [showAdvanced, setShowAdvanced] = useState(
    editingFact
      ? !editingFact.isCurrent ||
        editingFact.confidence !== 'verified' ||
        Boolean(editingFact.sourceNote)
      : false
  );

  const activePreset = selectedType ? getFactPreset(selectedType) : null;

  const handleSave = async () => {
    if (!selectedType || !valueText.trim()) {
      Alert.alert('Missing Information', 'Please fill in the main field before saving.');
      return;
    }
    const isDateFact = selectedType === 'dob' || selectedType === 'important_date';
    const supportsLabel = Boolean(activePreset?.labelChips || activePreset?.secondaryLabelTitle);
    await onSave({
      factType: selectedType,
      label: supportsLabel ? label.trim() || null : null,
      valueText: valueText.trim(),
      fuzzyDateDisplay: isDateFact ? valueText.trim() : dateText.trim() || null,
      isCurrent,
      confidence,
      sourceNote: sourceNote.trim() || null,
    });
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView contentContainerStyle={styles.scrollWrap} keyboardShouldPersistTaps="handled">
          <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
            {!selectedType ? (
              <>
                <View style={styles.headerRow}>
                  <Text style={[styles.title, { color: t.text }]}>What would you like to add?</Text>
                  <Pressable onPress={onClose}>
                    <Ionicons name="close" size={22} color={t.textSecondary} />
                  </Pressable>
                </View>

                <View style={styles.grid}>
                  {FACT_PRESETS.map((preset) => (
                    <Pressable
                      key={preset.factType}
                      onPress={() => {
                        if (preset.factType === 'id_record' && onSwitchToStructured) {
                          onSwitchToStructured();
                          return;
                        }
                        setSelectedType(preset.factType);
                      }}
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
            ) : activePreset ? (
              <>
                <View style={styles.headerRow}>
                  <View style={styles.titleWithBack}>
                    {!editingFact && !initialFactType ? (
                      <Pressable
                        onPress={() => {
                          setSelectedType(null);
                          setLabel('');
                          setDateText('');
                        }}
                        style={styles.backBtn}>
                        <Ionicons name="arrow-back" size={20} color={t.text} />
                      </Pressable>
                    ) : null}
                    <Ionicons name={activePreset.icon} size={20} color={t.accent} />
                    <Text style={[styles.title, { color: t.text }]}>
                      {editingFact ? `Edit ${activePreset.title}` : activePreset.title}
                    </Text>
                  </View>
                  <Pressable onPress={onClose}>
                    <Ionicons name="close" size={22} color={t.textSecondary} />
                  </Pressable>
                </View>

                {selectedType === 'dob' || selectedType === 'important_date' ? (
                  <FuzzyDateInput
                    value={valueText}
                    onChangeText={setValueText}
                    placeholder={activePreset.primaryPlaceholder}
                    showTodayPresets={selectedType === 'important_date'}
                    autoFocus
                  />
                ) : (
                  <TextInput
                    value={valueText}
                    onChangeText={setValueText}
                    placeholder={activePreset.primaryPlaceholder}
                    placeholderTextColor={t.textMuted}
                    keyboardType={activePreset.keyboardType ?? 'default'}
                    multiline={activePreset.multiline}
                    autoFocus
                    style={[
                      styles.input,
                      activePreset.multiline && { minHeight: 82, textAlignVertical: 'top' },
                      { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted },
                    ]}
                  />
                )}

                {activePreset.labelChips ? (
                  <View style={styles.chipRow}>
                    {activePreset.labelChips.map((chip) => {
                      const active = label.toLowerCase() === chip.toLowerCase();
                      return (
                        <Pressable
                          key={chip}
                          onPress={() => setLabel(active ? '' : chip)}
                          style={[
                            styles.chip,
                            { backgroundColor: active ? t.accent : t.surfaceMuted },
                          ]}>
                          <Text style={{ color: active ? '#FFFFFF' : t.text, fontSize: 12, fontWeight: '600' }}>
                            {chip}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                ) : null}

                {activePreset.secondaryLabelTitle ? (
                  <View style={styles.fieldGroup}>
                    <Text style={[styles.fieldLabel, { color: t.textSecondary }]}>
                      {activePreset.secondaryLabelTitle}
                    </Text>
                    <TextInput
                      value={label}
                      onChangeText={setLabel}
                      placeholder={activePreset.secondaryLabelPlaceholder}
                      placeholderTextColor={t.textMuted}
                      style={[
                        styles.input,
                        { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted },
                      ]}
                    />
                  </View>
                ) : null}

                {activePreset.showDateField ? (
                  <View style={styles.fieldGroup}>
                    <Text style={[styles.fieldLabel, { color: t.textSecondary }]}>When</Text>
                    <FuzzyDateInput
                      value={dateText}
                      onChangeText={setDateText}
                      placeholder={activePreset.datePlaceholder ?? 'Date or year (optional)'}
                      showTodayPresets={false}
                    />
                  </View>
                ) : null}

                {/* Progressive Disclosure for History, Certainty & Source */}
                <Pressable
                  onPress={() => setShowAdvanced((v) => !v)}
                  style={styles.advancedToggle}>
                  <Ionicons
                    name={showAdvanced ? 'chevron-up' : 'chevron-down'}
                    size={16}
                    color={t.accentText}
                  />
                  <Text style={{ color: t.accentText, fontSize: 13, fontWeight: '600' }}>
                    {showAdvanced
                      ? 'Hide history, certainty & source'
                      : 'History, certainty or source (optional)'}
                  </Text>
                </Pressable>

                {showAdvanced ? (
                  <View style={[styles.advancedBox, { backgroundColor: t.surfaceMuted }]}>
                    {activePreset.supportsCurrentToggle ? (
                      <View style={styles.fieldGroup}>
                        <Text style={[styles.fieldLabel, { color: t.textSecondary }]}>Status</Text>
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
                              Past / Old
                            </Text>
                          </Pressable>
                        </View>
                      </View>
                    ) : null}

                    <View style={styles.fieldGroup}>
                      <Text style={[styles.fieldLabel, { color: t.textSecondary }]}>
                        How sure are you?
                      </Text>
                      <View style={styles.chipRow}>
                        {CONFIDENCE_OPTIONS.map((opt) => {
                          const active = confidence === opt.value;
                          return (
                            <Pressable
                              key={opt.value}
                              onPress={() => setConfidence(opt.value)}
                              style={[
                                styles.chip,
                                { backgroundColor: active ? t.accent : t.surface },
                              ]}>
                              <Text
                                style={{
                                  color: active ? '#FFFFFF' : t.text,
                                  fontSize: 12,
                                  fontWeight: '600',
                                }}>
                                {opt.label}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    </View>

                    {!activePreset.showDateField && selectedType !== 'dob' && selectedType !== 'important_date' ? (
                      <View style={styles.fieldGroup}>
                        <Text style={[styles.fieldLabel, { color: t.textSecondary }]}>
                          Date or period (optional)
                        </Text>
                        <FuzzyDateInput
                          value={dateText}
                          onChangeText={setDateText}
                          placeholder="e.g. 2019, May 2021, ~1990"
                          showTodayPresets={false}
                          inputBackgroundColor={t.surface}
                        />
                      </View>
                    ) : null}

                    <View style={styles.fieldGroup}>
                      <Text style={[styles.fieldLabel, { color: t.textSecondary }]}>
                        Where did this come from? (optional)
                      </Text>
                      <TextInput
                        value={sourceNote}
                        onChangeText={setSourceNote}
                        placeholder="e.g. Told by Mom, Passport, LinkedIn"
                        placeholderTextColor={t.textMuted}
                        style={[
                          styles.input,
                          { color: t.text, borderColor: t.border, backgroundColor: t.surface },
                        ]}
                      />
                    </View>
                  </View>
                ) : null}

                <View style={styles.actions}>
                  {editingFact && onDelete ? (
                    <Pressable
                      onPress={() => {
                        Alert.alert('Remove Entry?', 'Delete this detail from the profile?', [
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
            ) : null}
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
  titleWithBack: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 },
  backBtn: { paddingRight: 4 },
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
  input: {
    borderWidth: 1,
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
  },
  fieldGroup: { gap: 5 },
  fieldLabel: { fontSize: 12, fontWeight: '600' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { borderRadius: 999, paddingHorizontal: 11, paddingVertical: 6 },
  advancedToggle: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4 },
  advancedBox: { borderRadius: 12, padding: 12, gap: 10 },
  actions: { flexDirection: 'row', gap: 8, marginTop: 4 },
  actionBtn: { flex: 1, paddingVertical: 12, borderRadius: 11, alignItems: 'center' },
  deleteBtn: {
    width: 44,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

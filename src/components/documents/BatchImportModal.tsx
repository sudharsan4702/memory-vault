import Ionicons from '@expo/vector-icons/Ionicons';
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useColorScheme,
  View,
} from 'react-native';

import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { Palette, TabularNums } from '@/constants/theme';
import type { Category, Collection, Person, Sensitivity } from '@/domain/types';
import type { PickedLocalFile } from '@/services/fileService';
import { formatBytes } from './documentHelpers';

export interface BatchImportPayload {
  categoryIds: string[];
  personId: string | null;
  collectionId: string | null;
  sensitivity: Sensitivity;
}

interface BatchImportModalProps {
  pickedFiles: PickedLocalFile[];
  categories: Category[];
  collections: Collection[];
  people: Person[];
  initialPersonId?: string | null;
  importing: boolean;
  progress: { done: number; total: number } | null;
  onCancel: () => void;
  onConfirm: (payload: BatchImportPayload) => Promise<void>;
}

export function BatchImportModal({
  pickedFiles,
  categories,
  collections,
  people,
  initialPersonId = null,
  importing,
  progress,
  onCancel,
  onConfirm,
}: BatchImportModalProps) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const t = Palette[scheme];

  const [selectedCats, setSelectedCats] = useState<string[]>([]);
  const [selectedPersonId, setSelectedPersonId] = useState<string | null>(initialPersonId);
  const [selectedCollectionId, setSelectedCollectionId] = useState<string | null>(null);
  const [sensitivity, setSensitivity] = useState<Sensitivity>('standard');
  const [personQuery, setPersonQuery] = useState('');

  const filteredPeople = useMemo(() => {
    const q = personQuery.trim().toLowerCase();
    return q ? people.filter((p) => p.displayName.toLowerCase().includes(q)) : people.slice(0, 12);
  }, [people, personQuery]);

  const totalBytes = useMemo(
    () => pickedFiles.reduce((acc, f) => acc + (f.size || 0), 0),
    [pickedFiles]
  );

  const toggleCat = (id: string) => {
    setSelectedCats((prev) => (prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id]));
  };

  return (
    <BottomSheetModal visible={pickedFiles.length > 0} onClose={importing ? () => {} : onCancel}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        <View style={styles.headerRow}>
          <View style={[styles.badgeIcon, { backgroundColor: t.accentSoft }]}>
            <Ionicons name="documents-outline" size={20} color={t.accent} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.title, { color: t.text }]}>
              Import {pickedFiles.length} Files
            </Text>
            <Text style={[{ color: t.textSecondary, fontSize: 12 }, TabularNums]}>
              Total size: {formatBytes(totalBytes)} · Each file becomes its own encrypted document
            </Text>
          </View>
        </View>

        {/* Preview list of files */}
        <View style={[styles.filePreviewBox, { backgroundColor: t.surfaceMuted, borderColor: t.border }]}>
          {pickedFiles.slice(0, 5).map((f, idx) => (
            <View key={`${f.uri}-${idx}`} style={styles.fileRow}>
              <Ionicons
                name={f.mimeType.startsWith('image/') ? 'image-outline' : 'document-outline'}
                size={15}
                color={t.accent}
              />
              <Text numberOfLines={1} style={{ color: t.text, fontSize: 12, flex: 1 }}>
                {f.name}
              </Text>
              <Text style={[{ color: t.textMuted, fontSize: 11 }, TabularNums]}>
                {formatBytes(f.size ?? 0)}
              </Text>
            </View>
          ))}
          {pickedFiles.length > 5 ? (
            <Text style={[{ color: t.textSecondary, fontSize: 11, marginTop: 2 }, TabularNums]}>
              + {pickedFiles.length - 5} more file{pickedFiles.length - 5 === 1 ? '' : 's'}
            </Text>
          ) : null}
        </View>

        {/* Categories */}
        <Text style={[styles.sectionLabel, { color: t.textSecondary }]}>SHARED CATEGORY (OPTIONAL)</Text>
        <View style={styles.chipWrap}>
          {categories.map((cat) => {
            const active = selectedCats.includes(cat.id);
            return (
              <Pressable
                key={cat.id}
                disabled={importing}
                onPress={() => toggleCat(cat.id)}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? t.accent : t.surfaceMuted,
                    borderColor: active ? t.accent : t.border,
                  },
                ]}>
                <Text
                  style={{
                    color: active ? '#FFFFFF' : t.text,
                    fontSize: 12,
                    fontWeight: '600',
                  }}>
                  {cat.name}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Optional Person link */}
        <Text style={[styles.sectionLabel, { color: t.textSecondary }]}>LINK TO PERSON (OPTIONAL)</Text>
        <TextInput
          value={personQuery}
          onChangeText={setPersonQuery}
          placeholder="Filter people…"
          placeholderTextColor={t.textMuted}
          editable={!importing}
          style={[styles.input, { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted }]}
        />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hRow}>
          <Pressable
            disabled={importing}
            onPress={() => setSelectedPersonId(null)}
            style={[
              styles.chip,
              {
                backgroundColor: selectedPersonId === null ? t.accent : t.surfaceMuted,
                borderColor: selectedPersonId === null ? t.accent : t.border,
              },
            ]}>
            <Text style={{ color: selectedPersonId === null ? '#FFFFFF' : t.text, fontSize: 12, fontWeight: '600' }}>
              None
            </Text>
          </Pressable>
          {filteredPeople.map((p) => {
            const active = selectedPersonId === p.id;
            return (
              <Pressable
                key={p.id}
                disabled={importing}
                onPress={() => setSelectedPersonId(p.id)}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? t.accent : t.surfaceMuted,
                    borderColor: active ? t.accent : t.border,
                  },
                ]}>
                <Text
                  style={{
                    color: active ? '#FFFFFF' : t.text,
                    fontSize: 12,
                    fontWeight: '600',
                  }}>
                  {p.displayName}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Optional Collection */}
        {collections.length > 0 ? (
          <>
            <Text style={[styles.sectionLabel, { color: t.textSecondary }]}>ADD TO COLLECTION</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hRow}>
              <Pressable
                disabled={importing}
                onPress={() => setSelectedCollectionId(null)}
                style={[
                  styles.chip,
                  {
                    backgroundColor: selectedCollectionId === null ? t.accent : t.surfaceMuted,
                    borderColor: selectedCollectionId === null ? t.accent : t.border,
                  },
                ]}>
                <Text style={{ color: selectedCollectionId === null ? '#FFFFFF' : t.text, fontSize: 12, fontWeight: '600' }}>
                  None
                </Text>
              </Pressable>
              {collections.map((c) => {
                const active = selectedCollectionId === c.id;
                return (
                  <Pressable
                    key={c.id}
                    disabled={importing}
                    onPress={() => setSelectedCollectionId(c.id)}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: active ? t.accent : t.surfaceMuted,
                        borderColor: active ? t.accent : t.border,
                      },
                    ]}>
                    <Text
                      style={{
                        color: active ? '#FFFFFF' : t.text,
                        fontSize: 12,
                        fontWeight: '600',
                      }}>
                      {c.name}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </>
        ) : null}

        {/* Sensitivity */}
        <Text style={[styles.sectionLabel, { color: t.textSecondary }]}>SENSITIVITY</Text>
        <View style={styles.hRow}>
          {(['standard', 'restricted'] as Sensitivity[]).map((s) => {
            const active = sensitivity === s;
            return (
              <Pressable
                key={s}
                disabled={importing}
                onPress={() => setSensitivity(s)}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? (s === 'restricted' ? t.warning : t.accent) : t.surfaceMuted,
                    borderColor: active ? (s === 'restricted' ? t.warning : t.accent) : t.border,
                  },
                ]}>
                <Text
                  style={{
                    color: active ? (s === 'restricted' ? t.onWarning : '#FFFFFF') : t.text,
                    fontSize: 12,
                    fontWeight: '600',
                  }}>
                  {s === 'restricted' ? 'Locked / Restricted' : 'Standard'}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {importing && progress ? (
          <View style={[styles.progressBox, { backgroundColor: t.accentSoft }]}>
            <ActivityIndicator size="small" color={t.accent} />
            <Text style={[{ color: t.accentText, fontSize: 13, fontWeight: '600' }, TabularNums]}>
              Encrypting & storing {progress.done} of {progress.total}…
            </Text>
          </View>
        ) : null}

        <View style={styles.actions}>
          <Pressable
            disabled={importing}
            onPress={onCancel}
            style={[styles.btn, { backgroundColor: t.surfaceMuted, opacity: importing ? 0.5 : 1 }]}>
            <Text style={{ color: t.text, fontWeight: '600' }}>Cancel</Text>
          </Pressable>
          <Pressable
            disabled={importing}
            onPress={() =>
              void onConfirm({
                categoryIds: selectedCats,
                personId: selectedPersonId,
                collectionId: selectedCollectionId,
                sensitivity,
              })
            }
            style={[styles.btn, { backgroundColor: t.accent, opacity: importing ? 0.7 : 1 }]}>
            <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>
              {importing ? 'Importing…' : `Import All (${pickedFiles.length})`}
            </Text>
          </Pressable>
        </View>
      </ScrollView>
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  content: { gap: 10, paddingBottom: 8 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  badgeIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 18, fontWeight: '700' },
  filePreviewBox: { borderWidth: 1, borderRadius: 12, padding: 10, gap: 6 },
  fileRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sectionLabel: { fontSize: 11, fontWeight: '700', letterSpacing: 0.6, marginTop: 4 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  hRow: { flexDirection: 'row', gap: 8, paddingVertical: 2 },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 13,
  },
  progressBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 12,
  },
  actions: { flexDirection: 'row', gap: 10, marginTop: 6 },
  btn: { flex: 1, borderRadius: 12, paddingVertical: 13, alignItems: 'center' },
});

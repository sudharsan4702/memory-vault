import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  useColorScheme,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PersonAvatar } from '@/components/PersonAvatar';
import { parseStructuredPayload } from '@/components/person/factPresets';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { Palette, TabularNums } from '@/constants/theme';
import { createPerson, listPeople, listPersonFacts } from '@/db/repositories/peopleRepo';
import { getSelfPersonId, setSelfPersonId as persistSelfPersonId } from '@/db/repositories/vaultMetaRepo';
import type { Person, PersonFact } from '@/domain/types';
import { useToast } from '@/state/ToastContext';
import { useActiveSession, useVault } from '@/state/VaultContext';
import { copyTextToClipboard, maskSensitiveValue } from '@/utils/clipboard';
import { navigateToTab } from '@/utils/navigation';

export default function PeopleDirectoryScreen() {
  const session = useActiveSession();
  const { revisions, notifyDataChanged, clipboardClearSec } = useVault();
  const { showToast } = useToast();
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const t = Palette[scheme];

  const [people, setPeople] = useState<Person[]>([]);
  const [selfPersonId, setSelfPersonId] = useState<string | null>(null);
  const [selfQuickFacts, setSelfQuickFacts] = useState<PersonFact[]>([]);
  const [query, setQuery] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newNote, setNewNote] = useState('');
  const [pinAsSelf, setPinAsSelf] = useState(false);
  const [creating, setCreating] = useState(false);

  const openAddModal = (asSelf = false) => {
    setNewName('');
    setNewNote('');
    setPinAsSelf(asSelf);
    setModalOpen(true);
  };

  const closeAddModal = () => {
    if (creating) return;
    setModalOpen(false);
    setNewName('');
    setNewNote('');
    setPinAsSelf(false);
  };

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [rows, selfId] = await Promise.all([
          listPeople(session.db),
          getSelfPersonId(session.db),
        ]);
        if (!active) return;
        setPeople(rows);
        setSelfPersonId(selfId);

        if (selfId) {
          const facts = await listPersonFacts(session.db, selfId);
          if (!active) return;
          const quick = facts
            .filter(
              (f) =>
                f.isCurrent &&
                (f.factType === 'id_record' ||
                  f.factType === 'bank_account' ||
                  f.factType === 'phone')
            )
            .slice(0, 4);
          setSelfQuickFacts(quick);
        } else {
          setSelfQuickFacts([]);
        }
        setLoaded(true);
      } catch (err) {
        if (active) {
          setLoaded(true);
          showToast(err instanceof Error ? err.message : 'Unable to load people', 'warning');
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [session.db, revisions.people, showToast]);

  const selfPerson = useMemo(
    () => (selfPersonId ? people.find((p) => p.id === selfPersonId) ?? null : null),
    [people, selfPersonId]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return people.filter((p) => {
      if (selfPerson && p.id === selfPerson.id && !q) return false;
      if (!q) return true;
      return (
        p.displayName.toLowerCase().includes(q) ||
        (p.summaryNote?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [people, query, selfPerson]);

  const handleCreate = async () => {
    if (creating) return;
    const trimmed = newName.trim();
    if (!trimmed) {
      showToast('Enter a name', 'warning');
      return;
    }
    setCreating(true);
    try {
      const created = await createPerson(session.db, {
        displayName: trimmed,
        summaryNote: newNote.trim() || null,
      });
      if (pinAsSelf) {
        await persistSelfPersonId(session.db, created.id);
      }
      setNewName('');
      setNewNote('');
      setPinAsSelf(false);
      setModalOpen(false);
      notifyDataChanged(['people', 'canvas', 'timeline']);
      showToast(`Added ${created.displayName}`, 'success');
      router.push(`/person/${created.id}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to create person', 'warning');
    } finally {
      setCreating(false);
    }
  };

  const handleCopyQuickFact = (fact: PersonFact) => {
    const structured = parseStructuredPayload(fact.valueJson);
    const val = structured?.fields?.[0]?.value ?? fact.valueText;
    const sensitive = Boolean(structured?.masked);
    void copyTextToClipboard(val, sensitive, clipboardClearSec).then(() => {
      showToast(
        sensitive && clipboardClearSec > 0
          ? `Copied · clears in ${clipboardClearSec}s`
          : 'Copied',
        'success'
      );
    });
  };

  const shortcuts: {
    key: string;
    label: string;
    icon: keyof typeof Ionicons.glyphMap;
    onPress: () => void;
  }[] = [
      {
        key: 'saved',
        label: 'Favorites & Links',
        icon: 'bookmarks-outline',
        onPress: () => router.push('/explore/saved'),
      },
      {
        key: 'orgs',
        label: 'Orgs & Places',
        icon: 'business-outline',
        onPress: () => router.push('/explore/orgs-places'),
      },
      {
        key: 'files',
        label: 'Files',
        icon: 'folder-outline',
        onPress: () => navigateToTab('/(tabs)/documents'),
      },
      {
        key: 'canvas',
        label: 'Relationship Map',
        icon: 'git-network-outline',
        onPress: () => navigateToTab('/(tabs)/canvas'),
      },
    ];

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: t.background }]} edges={['top']}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: t.text }]}>People</Text>
        <View style={styles.headerActions}>
          <Pressable
            onPress={() => router.push('/explore/saved')}
            hitSlop={6}
            accessibilityLabel="Favorites and Links"
            style={[styles.iconBtn, { backgroundColor: t.surface, borderColor: t.border }]}>
            <Ionicons name="bookmarks-outline" size={17} color={t.text} />
          </Pressable>
          <Pressable
            onPress={() => router.push('/explore/orgs-places')}
            hitSlop={6}
            accessibilityLabel="Organizations and Places"
            style={[styles.iconBtn, { backgroundColor: t.surface, borderColor: t.border }]}>
            <Ionicons name="business-outline" size={17} color={t.text} />
          </Pressable>
          <Pressable
            onPress={() => router.push('/vault/settings')}
            hitSlop={6}
            accessibilityLabel="Vault Security and Settings"
            style={[styles.iconBtn, { backgroundColor: t.surface, borderColor: t.border }]}>
            <Ionicons name="shield-checkmark-outline" size={17} color={t.text} />
          </Pressable>
          <Pressable
            onPress={() => openAddModal(false)}
            hitSlop={6}
            accessibilityLabel="Add Person"
            style={[styles.addAccentBtn, { backgroundColor: t.accent }]}>
            <Ionicons name="add" size={19} color="#FFFFFF" />
          </Pressable>
        </View>
      </View>

      <View style={[styles.searchBox, { backgroundColor: t.surfaceMuted }]}>
        <Ionicons name="search" size={16} color={t.textMuted} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search people"
          placeholderTextColor={t.textMuted}
          style={[styles.searchInput, { color: t.text }]}
        />
        {query ? (
          <Pressable onPress={() => setQuery('')} hitSlop={8}>
            <Ionicons name="close-circle" size={16} color={t.textMuted} />
          </Pressable>
        ) : null}
      </View>

      <FlatList
        data={filtered}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        ListHeaderComponent={
          loaded && !query.trim() && (people.length > 0 || selfPerson) ? (
            <View style={styles.sectionBlock}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.shortcutStrip}>
                {shortcuts.map((item) => (
                  <Pressable
                    key={item.key}
                    onPress={item.onPress}
                    style={({ pressed }) => [
                      styles.shortcutPill,
                      {
                        backgroundColor: pressed ? t.surfaceMuted : t.surface,
                        borderColor: t.border,
                      },
                    ]}>
                    <Ionicons name={item.icon} size={14} color={t.accentText} />
                    <Text style={[styles.shortcutPillText, { color: t.text }]}>{item.label}</Text>
                  </Pressable>
                ))}
              </ScrollView>

              {selfPerson ? (
                <>
                  <Text style={[styles.sectionHeader, { color: t.textSecondary }]}>MY WALLET</Text>
                  <View style={[styles.groupCard, { backgroundColor: t.surface, borderColor: t.border }]}>
                    <Pressable
                      onPress={() => router.push(`/person/${selfPerson.id}`)}
                      style={[
                        styles.walletRow,
                        selfQuickFacts.length > 0 && {
                          borderBottomWidth: StyleSheet.hairlineWidth,
                          borderBottomColor: t.border,
                        },
                      ]}>
                      <PersonAvatar
                        name={selfPerson.displayName}
                        avatarAssetId={selfPerson.avatarAssetId}
                        size={36}
                      />
                      <Text style={[styles.rowTitle, { color: t.text, flex: 1 }]}>
                        {selfPerson.displayName}
                      </Text>
                      <Ionicons name="chevron-forward" size={16} color={t.textMuted} />
                    </Pressable>

                    {selfQuickFacts.map((fact, idx) => {
                      const structured = parseStructuredPayload(fact.valueJson);
                      const rawVal = structured?.fields?.[0]?.value ?? fact.valueText;
                      const displayVal = structured?.masked ? maskSensitiveValue(rawVal) : rawVal;
                      return (
                        <Pressable
                          key={fact.id}
                          onPress={() => handleCopyQuickFact(fact)}
                          style={[
                            styles.walletFactRow,
                            idx < selfQuickFacts.length - 1 && {
                              borderBottomWidth: StyleSheet.hairlineWidth,
                              borderBottomColor: t.border,
                            },
                          ]}>
                          <Text style={{ color: t.textSecondary, fontSize: 13, width: 92 }} numberOfLines={1}>
                            {fact.label || fact.factType.replace(/_/g, ' ')}
                          </Text>
                          <Text
                            numberOfLines={1}
                            style={[{ color: t.text, fontSize: 13.5, fontWeight: '600', flex: 1 }, TabularNums]}>
                            {displayVal}
                          </Text>
                          <Ionicons name="copy-outline" size={14} color={t.accentText} />
                        </Pressable>
                      );
                    })}
                  </View>
                </>
              ) : (
                <Pressable
                  onPress={() => openAddModal(true)}
                  style={[styles.walletPromptCard, { backgroundColor: t.surface, borderColor: t.border }]}>
                  <View style={[styles.walletPromptIcon, { backgroundColor: t.accentSoft }]}>
                    <Ionicons name="person-circle-outline" size={20} color={t.accentText} />
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[styles.rowTitle, { color: t.text }]}>Set up My Wallet (Me)</Text>
                    <Text style={[styles.rowSub, { color: t.textSecondary }]}>
                      Pin yourself here for 1-tap access to IDs & numbers
                    </Text>
                  </View>
                  <View style={[styles.walletPromptBtn, { backgroundColor: t.accentSoft }]}>
                    <Text style={{ color: t.accentText, fontSize: 12, fontWeight: '700' }}>Create</Text>
                  </View>
                </Pressable>
              )}

              {filtered.length > 0 ? (
                <Text style={[styles.sectionHeader, { color: t.textSecondary, marginTop: 14 }]}>
                  CONTACTS ({filtered.length})
                </Text>
              ) : null}
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          !loaded ? undefined : query.trim().length > 0 ? (
            <View style={styles.empty}>
              <Text style={[styles.emptyTitle, { color: t.textSecondary }]}>No results</Text>
            </View>
          ) : people.length === 0 && !selfPerson ? (
            <View style={styles.onboardingWrap}>
              <View style={[styles.onboardingHero, { backgroundColor: t.surface, borderColor: t.border }]}>
                <View style={[styles.heroBadge, { backgroundColor: t.accentSoft }]}>
                  <Ionicons name="sparkles-outline" size={22} color={t.accentText} />
                </View>
                <Text style={[styles.onboardingTitle, { color: t.text }]}>
                  Start Your Private Vault
                </Text>
                <Text style={[styles.onboardingSub, { color: t.textSecondary }]}>
                  Create your own quick-access profile first, or add family and friends. Everything stays encrypted on your phone.
                </Text>
              </View>

              <Text style={[styles.sectionHeader, { color: t.textSecondary, marginTop: 6 }]}>
                GET STARTED
              </Text>

              <Pressable
                onPress={() => openAddModal(true)}
                style={({ pressed }) => [
                  styles.actionCard,
                  {
                    backgroundColor: pressed ? t.surfaceMuted : t.surface,
                    borderColor: t.accent,
                  },
                ]}>
                <View style={[styles.actionIcon, { backgroundColor: t.accentSoft }]}>
                  <Ionicons name="card-outline" size={20} color={t.accentText} />
                </View>
                <View style={styles.actionBody}>
                  <Text style={[styles.actionTitle, { color: t.text }]}>Set Up My Wallet (Me)</Text>
                  <Text style={[styles.actionSub, { color: t.textSecondary }]}>
                    Pin your own IDs, emergency contacts, and numbers at the top
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={t.accentText} />
              </Pressable>

              <Pressable
                onPress={() => openAddModal(false)}
                style={({ pressed }) => [
                  styles.actionCard,
                  {
                    backgroundColor: pressed ? t.surfaceMuted : t.surface,
                    borderColor: t.border,
                  },
                ]}>
                <View style={[styles.actionIcon, { backgroundColor: t.surfaceMuted }]}>
                  <Ionicons name="person-add-outline" size={20} color={t.text} />
                </View>
                <View style={styles.actionBody}>
                  <Text style={[styles.actionTitle, { color: t.text }]}>Add Family or Friend</Text>
                  <Text style={[styles.actionSub, { color: t.textSecondary }]}>
                    Save birthdays, gift preferences, notes, and shared files
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={t.textMuted} />
              </Pressable>

              <Text style={[styles.sectionHeader, { color: t.textSecondary, marginTop: 8 }]}>
                QUICK SHORTCUTS
              </Text>
              <View style={styles.shortcutGrid}>
                {shortcuts.map((item) => (
                  <Pressable
                    key={item.key}
                    onPress={item.onPress}
                    style={({ pressed }) => [
                      styles.shortcutTile,
                      {
                        backgroundColor: pressed ? t.surfaceMuted : t.surface,
                        borderColor: t.border,
                      },
                    ]}>
                    <Ionicons name={item.icon} size={18} color={t.accentText} />
                    <Text style={[styles.shortcutTileText, { color: t.text }]} numberOfLines={1}>
                      {item.label}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>
          ) : undefined
        }
        renderItem={({ item, index }) => {
          const isFirst = index === 0;
          const isLast = index === filtered.length - 1;
          return (
            <Pressable
              onPress={() => router.push(`/person/${item.id}`)}
              style={({ pressed }) => [
                styles.row,
                {
                  backgroundColor: t.surface,
                  borderColor: t.border,
                  borderTopWidth: isFirst ? StyleSheet.hairlineWidth : 0,
                  borderBottomWidth: StyleSheet.hairlineWidth,
                  borderTopLeftRadius: isFirst ? 12 : 0,
                  borderTopRightRadius: isFirst ? 12 : 0,
                  borderBottomLeftRadius: isLast ? 12 : 0,
                  borderBottomRightRadius: isLast ? 12 : 0,
                  opacity: pressed ? 0.7 : 1,
                },
              ]}>
              <PersonAvatar name={item.displayName} avatarAssetId={item.avatarAssetId} size={38} />
              <View style={styles.rowText}>
                <Text numberOfLines={1} style={[styles.rowTitle, { color: t.text }]}>
                  {item.displayName}
                </Text>
                {item.summaryNote ? (
                  <Text numberOfLines={1} style={[styles.rowSub, { color: t.textSecondary }]}>
                    {item.summaryNote}
                  </Text>
                ) : null}
              </View>
              <Ionicons name="chevron-forward" size={16} color={t.textMuted} />
            </Pressable>
          );
        }}
      />

      {modalOpen ? (
        <BottomSheetModal visible onClose={closeAddModal}>
          <Text style={[styles.modalTitle, { color: t.text }]}>New Person</Text>
          <TextInput
            value={newName}
            onChangeText={setNewName}
            placeholder="Name *"
            placeholderTextColor={t.textMuted}
            autoFocus
            style={[
              styles.modalInput,
              { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted },
            ]}
          />
          <TextInput
            value={newNote}
            onChangeText={setNewNote}
            placeholder="Note (optional, e.g. Sister, Doctor, Friend)"
            placeholderTextColor={t.textMuted}
            style={[
              styles.modalInput,
              { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted },
            ]}
          />
          {!selfPerson ? (
            <Pressable
              onPress={() => setPinAsSelf((v) => !v)}
              style={[
                styles.selfToggleRow,
                {
                  borderColor: pinAsSelf ? t.accent : t.border,
                  backgroundColor: pinAsSelf ? t.accentSoft : t.surfaceMuted,
                },
              ]}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[styles.selfToggleTitle, { color: t.text }]}>
                  Pin as My Wallet (This is Me)
                </Text>
                <Text style={[styles.selfToggleSub, { color: t.textSecondary }]}>
                  Shows at the top of People for quick-copy IDs & numbers
                </Text>
              </View>
              <Switch
                value={pinAsSelf}
                onValueChange={setPinAsSelf}
                trackColor={{ false: t.border, true: t.accent }}
                thumbColor="#FFFFFF"
              />
            </Pressable>
          ) : null}
          <View style={styles.modalActions}>
            <Pressable
              disabled={creating}
              onPress={closeAddModal}
              style={[styles.modalBtn, { backgroundColor: t.surfaceMuted }]}>
              <Text style={[styles.modalBtnText, { color: t.text }]}>Cancel</Text>
            </Pressable>
            <Pressable
              disabled={creating}
              onPress={() => void handleCreate()}
              style={[styles.modalBtn, { backgroundColor: t.accent, opacity: creating ? 0.65 : 1 }]}>
              <Text style={[styles.modalBtnText, { color: '#FFFFFF' }]}>
                {creating ? 'Saving…' : 'Create'}
              </Text>
            </Pressable>
          </View>
        </BottomSheetModal>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    height: 48,
  },
  title: { fontSize: 22, fontWeight: '700', letterSpacing: -0.3 },
  headerActions: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  iconBtn: {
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
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginBottom: 10,
    paddingHorizontal: 12,
    borderRadius: 11,
    height: 38,
  },
  searchInput: { flex: 1, fontSize: 14, paddingVertical: 0 },
  listContent: { paddingHorizontal: 16, paddingBottom: 24 },
  sectionBlock: { marginBottom: 6 },
  sectionHeader: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
    marginBottom: 6,
    paddingHorizontal: 4,
  },
  groupCard: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  walletRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  walletFactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderRightWidth: StyleSheet.hairlineWidth,
  },
  rowText: { flex: 1, gap: 1 },
  rowTitle: { fontSize: 15, fontWeight: '600' },
  rowSub: { fontSize: 12 },
  empty: { alignItems: 'center', paddingVertical: 56, gap: 10 },
  emptyTitle: { fontSize: 15, fontWeight: '600' },
  emptyBtn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 9 },
  modalTitle: { fontSize: 17, fontWeight: '700' },
  modalInput: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  modalActions: { flexDirection: 'row', gap: 10, marginTop: 4 },
  modalBtn: { flex: 1, paddingVertical: 11, borderRadius: 10, alignItems: 'center' },
  modalBtnText: { fontSize: 14, fontWeight: '600' },
  selfToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  selfToggleTitle: { fontSize: 13.5, fontWeight: '600' },
  selfToggleSub: { fontSize: 11.5, lineHeight: 15 },
  shortcutStrip: { gap: 8, paddingBottom: 12, paddingTop: 2 },
  shortcutPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  shortcutPillText: { fontSize: 12.5, fontWeight: '600' },
  walletPromptCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    marginBottom: 4,
  },
  walletPromptIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  walletPromptBtn: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 8,
  },
  onboardingWrap: { gap: 10, paddingTop: 6, paddingBottom: 24 },
  onboardingHero: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 16,
    padding: 16,
    alignItems: 'center',
    gap: 8,
  },
  heroBadge: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  onboardingTitle: { fontSize: 17, fontWeight: '700', textAlign: 'center' },
  onboardingSub: { fontSize: 13, lineHeight: 18, textAlign: 'center' },
  actionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  actionIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionBody: { flex: 1, gap: 2 },
  actionTitle: { fontSize: 14.5, fontWeight: '700' },
  actionSub: { fontSize: 12.5, lineHeight: 17 },
  shortcutGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  shortcutTile: {
    width: '48.8%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  shortcutTileText: { fontSize: 13, fontWeight: '600', flex: 1 },
});

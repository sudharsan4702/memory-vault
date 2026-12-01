import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, useColorScheme, View } from 'react-native';

import { Palette, TabularNums, type ThemeTokens } from '@/constants/theme';
import type { FactType, PersonFact } from '@/domain/types';
import { useToast } from '@/state/ToastContext';
import { useVault } from '@/state/VaultContext';
import { copyTextToClipboard, maskSensitiveValue } from '@/utils/clipboard';
import {
  formatConfidenceLabel,
  getFactPreset,
  ID_ACCOUNT_PRESETS,
  parseStructuredPayload,
} from './factPresets';

interface PersonAboutSectionProps {
  summaryNote?: string | null;
  onEditSummary?: () => void;
  facts: PersonFact[];
  onQuickAdd: (factType?: FactType) => void;
  onQuickAddStructured: () => void;
  onEditFact: (fact: PersonFact) => void;
}

function getFactIconName(factType: FactType): keyof typeof Ionicons.glyphMap {
  if (factType === 'phone') return 'call-outline';
  if (factType === 'email') return 'mail-outline';
  if (factType === 'address' || factType === 'birthplace') return 'location-outline';
  if (factType === 'dob' || factType === 'important_date') return 'calendar-outline';
  if (factType === 'employment' || factType === 'occupation') return 'briefcase-outline';
  if (factType === 'education') return 'school-outline';
  if (factType === 'alt_name' || factType === 'gender' || factType === 'language') return 'person-outline';
  return 'document-text-outline';
}

const CONTACT_TYPES = new Set<FactType>(['phone', 'email', 'address']);
const PERSONAL_TYPES = new Set<FactType>([
  'dob',
  'birthplace',
  'alt_name',
  'language',
  'important_date',
  'gender',
]);
const CAREER_TYPES = new Set<FactType>(['employment', 'occupation', 'education']);

function FactRow({
  fact,
  t,
  isLast,
  copyable,
  copiedId,
  onCopy,
  onPress,
}: {
  fact: PersonFact;
  t: ThemeTokens;
  isLast: boolean;
  copyable?: boolean;
  copiedId: string | null;
  onCopy: (key: string, val: string, isSensitive?: boolean) => void;
  onPress: () => void;
}) {
  const preset = getFactPreset(fact.factType);

  const metaParts: string[] = [];
  const hasDistinctLabel =
    Boolean(fact.label) &&
    fact.label!.trim().toLowerCase() !== fact.valueText.trim().toLowerCase();
  if (hasDistinctLabel) metaParts.push(fact.label!);
  else if (
    fact.factType === 'dob' ||
    fact.factType === 'birthplace' ||
    fact.factType === 'language' ||
    fact.factType === 'alt_name' ||
    fact.factType === 'phone' ||
    fact.factType === 'email'
  ) {
    metaParts.push(preset.title);
  }
  if (
    fact.factType !== 'dob' &&
    fact.factType !== 'important_date' &&
    fact.fuzzyDateDisplay &&
    fact.fuzzyDateDisplay.trim().toLowerCase() !== fact.valueText.trim().toLowerCase()
  ) {
    metaParts.push(fact.fuzzyDateDisplay);
  }
  if (!fact.isCurrent) metaParts.push('Past');
  if (fact.confidence !== 'verified') metaParts.push(formatConfidenceLabel(fact.confidence));

  const canCall = fact.factType === 'phone';
  const canEmail = fact.factType === 'email';
  const isCopied = copiedId === `fact:${fact.id}`;
  const iconName = getFactIconName(fact.factType);

  const suppressFallbackPreset =
    fact.factType === 'custom' ||
    fact.factType === 'employment' ||
    fact.factType === 'education' ||
    fact.factType === 'occupation';
  const metaText = metaParts.join(' · ') || (suppressFallbackPreset ? '' : preset.title);

  return (
    <View
      style={[
        styles.factRow,
        !isLast && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border },
        { opacity: fact.isCurrent ? 1 : 0.65 },
      ]}>
      <View style={[styles.factIconWrap, { backgroundColor: t.accentSoft }]}>
        <Ionicons name={iconName} size={15} color={t.accentText} />
      </View>
      <Pressable onPress={onPress} style={styles.factTapArea}>
        <View style={styles.factBody}>
          <Text style={[styles.factValue, TabularNums, { color: t.text }]}>{fact.valueText}</Text>
          {metaText ? (
            <Text style={[styles.factMeta, { color: t.textSecondary }]}>{metaText}</Text>
          ) : null}
        </View>
      </Pressable>

      <View style={styles.rowActions}>
        {canCall ? (
          <Pressable
            onPress={() => {
              const telUrl = `tel:${fact.valueText.replace(/\s+/g, '')}`;
              void Linking.canOpenURL(telUrl)
                .then((supported) => {
                  if (supported) return Linking.openURL(telUrl);
                  onCopy(`fact:${fact.id}`, fact.valueText);
                  return undefined;
                })
                .catch(() => onCopy(`fact:${fact.id}`, fact.valueText));
            }}
            hitSlop={6}
            style={[styles.miniIconBtn, { backgroundColor: t.successSoft }]}>
            <Ionicons name="call" size={14} color={t.success} />
          </Pressable>
        ) : null}
        {canEmail ? (
          <Pressable
            onPress={() => {
              const mailUrl = `mailto:${fact.valueText.trim()}`;
              void Linking.canOpenURL(mailUrl)
                .then((supported) => {
                  if (supported) return Linking.openURL(mailUrl);
                  onCopy(`fact:${fact.id}`, fact.valueText);
                  return undefined;
                })
                .catch(() => onCopy(`fact:${fact.id}`, fact.valueText));
            }}
            hitSlop={6}
            style={[styles.miniIconBtn, { backgroundColor: t.accentSoft }]}>
            <Ionicons name="mail" size={14} color={t.accentText} />
          </Pressable>
        ) : null}
        {copyable ? (
          <Pressable
            onPress={() => onCopy(`fact:${fact.id}`, fact.valueText)}
            hitSlop={6}
            style={styles.iconAction}>
            <Ionicons
              name={isCopied ? 'checkmark' : 'copy-outline'}
              size={15}
              color={isCopied ? t.success : t.accentText}
            />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

function getStructuredIcon(presetKey?: string): keyof typeof Ionicons.glyphMap {
  if (presetKey) {
    const found = ID_ACCOUNT_PRESETS.find((p) => p.key === presetKey);
    if (found) return found.icon;
  }
  return 'card-outline';
}

function SingleIdRow({
  fact,
  t,
  isLast,
  copiedId,
  onCopy,
  onEdit,
}: {
  fact: PersonFact;
  t: ThemeTokens;
  isLast: boolean;
  copiedId: string | null;
  onCopy: (key: string, val: string, isSensitive?: boolean) => void;
  onEdit: () => void;
}) {
  const structured = parseStructuredPayload(fact.valueJson);
  const [revealed, setRevealed] = useState(false);

  const singleField = structured?.fields?.[0];
  const rawValue = singleField?.value ?? fact.valueText;
  const isMasked = Boolean(structured?.masked) && !revealed;
  const cKey = `field:${fact.id}:0`;
  const isCopied = copiedId === cKey;
  const metaLabel = [fact.label || singleField?.key || 'ID / Account', !fact.isCurrent ? 'Past' : null]
    .filter(Boolean)
    .join(' · ');

  return (
    <View
      style={[
        styles.factRow,
        !isLast && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border },
        { opacity: fact.isCurrent ? 1 : 0.65 },
      ]}>
      <View style={[styles.factIconWrap, { backgroundColor: t.accentSoft }]}>
        <Ionicons name={getStructuredIcon(structured?.presetKey)} size={15} color={t.accentText} />
      </View>
      <Pressable onPress={onEdit} style={styles.factTapArea}>
        <View style={styles.factBody}>
          <Text numberOfLines={1} style={[styles.factValue, TabularNums, { color: t.text }]}>
            {isMasked ? maskSensitiveValue(rawValue) : rawValue}
          </Text>
          <Text numberOfLines={1} style={[styles.factMeta, { color: t.textSecondary }]}>
            {metaLabel}
          </Text>
        </View>
      </Pressable>
      <View style={styles.rowActions}>
        {structured?.masked ? (
          <Pressable onPress={() => setRevealed((v) => !v)} hitSlop={6} style={styles.iconAction}>
            <Ionicons
              name={revealed ? 'eye-off-outline' : 'eye-outline'}
              size={15}
              color={t.textSecondary}
            />
          </Pressable>
        ) : null}
        {structured?.linkedDocumentId ? (
          <Pressable
            onPress={() => router.push(`/document/${structured.linkedDocumentId}`)}
            hitSlop={6}
            style={styles.iconAction}>
            <Ionicons name="document-text-outline" size={15} color={t.accentText} />
          </Pressable>
        ) : null}
        <Pressable
          onPress={() => onCopy(cKey, rawValue, Boolean(structured?.masked))}
          hitSlop={6}
          style={styles.iconAction}>
          <Ionicons
            name={isCopied ? 'checkmark' : 'copy-outline'}
            size={15}
            color={isCopied ? t.success : t.accentText}
          />
        </Pressable>
      </View>
    </View>
  );
}

function StructuredCard({
  fact,
  t,
  copiedId,
  onCopy,
  onEdit,
}: {
  fact: PersonFact;
  t: ThemeTokens;
  copiedId: string | null;
  onCopy: (key: string, val: string, isSensitive?: boolean) => void;
  onEdit: () => void;
}) {
  const structured = parseStructuredPayload(fact.valueJson);
  const [revealed, setRevealed] = useState(false);

  const fields = structured?.fields?.length
    ? structured.fields
    : [{ key: fact.label || 'Value', value: fact.valueText }];
  const isMasked = Boolean(structured?.masked) && !revealed;

  return (
    <View
      style={[
        styles.groupCard,
        {
          backgroundColor: t.surface,
          borderColor: t.border,
          opacity: fact.isCurrent ? 1 : 0.7,
        },
      ]}>
      <View style={[styles.structuredHeader, { borderBottomColor: t.border }]}>
        <Pressable onPress={onEdit} style={styles.structuredTitleWrap}>
          <Ionicons
            name={getStructuredIcon(structured?.presetKey)}
            size={16}
            color={t.accentText}
          />
          <Text numberOfLines={1} style={[styles.structuredTitle, { color: t.text }]}>
            {fact.label || 'Record'}
          </Text>
          {!fact.isCurrent ? (
            <Text style={{ color: t.warning, fontSize: 11, fontWeight: '600' }}>Past</Text>
          ) : null}
        </Pressable>

        <View style={styles.structuredHeaderActions}>
          {structured?.masked ? (
            <Pressable onPress={() => setRevealed((v) => !v)} hitSlop={8} style={styles.headerIconBtn}>
              <Ionicons
                name={revealed ? 'eye-off-outline' : 'eye-outline'}
                size={16}
                color={t.textSecondary}
              />
            </Pressable>
          ) : null}
          {structured?.linkedDocumentId ? (
            <Pressable
              onPress={() => router.push(`/document/${structured.linkedDocumentId}`)}
              hitSlop={8}
              style={styles.headerIconBtn}>
              <Ionicons name="document-text-outline" size={15} color={t.accentText} />
            </Pressable>
          ) : null}
          <Pressable onPress={onEdit} hitSlop={8} style={styles.headerIconBtn}>
            <Ionicons name="create-outline" size={15} color={t.textMuted} />
          </Pressable>
        </View>
      </View>

      {fields.map((field, idx) => {
        const cKey = `field:${fact.id}:${idx}`;
        const isCopied = copiedId === cKey;
        return (
          <Pressable
            key={`${fact.id}:${idx}`}
            onPress={() => onCopy(cKey, field.value, Boolean(structured?.masked))}
            style={({ pressed }) => [
              styles.structuredFieldRow,
              idx < fields.length - 1 && {
                borderBottomWidth: StyleSheet.hairlineWidth,
                borderBottomColor: t.border,
              },
              pressed && { opacity: 0.7 },
            ]}>
            <View style={{ flex: 1, gap: 1 }}>
              <Text style={{ color: t.textSecondary, fontSize: 11.5 }}>{field.key}</Text>
              <Text selectable style={[styles.structuredVal, TabularNums, { color: t.text }]}>
                {isMasked ? maskSensitiveValue(field.value) : field.value}
              </Text>
            </View>
            <Ionicons
              name={isCopied ? 'checkmark' : 'copy-outline'}
              size={15}
              color={isCopied ? t.success : t.accentText}
            />
          </Pressable>
        );
      })}
    </View>
  );
}

function FactGroupCard({
  title,
  items,
  copyable,
  copiedId,
  onCopy,
  t,
  onEditFact,
}: {
  title: string;
  items: PersonFact[];
  copyable?: boolean;
  copiedId: string | null;
  onCopy: (key: string, val: string, isSensitive?: boolean) => void;
  t: ThemeTokens;
  onEditFact: (fact: PersonFact) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  if (items.length === 0) return null;
  const canCollapse = items.length > 6;
  const visible = canCollapse && !expanded ? items.slice(0, 5) : items;

  return (
    <View style={styles.groupBlock}>
      <Text style={[styles.groupHeading, { color: t.textSecondary }]}>{title}</Text>
      <View style={[styles.groupCard, { backgroundColor: t.surface, borderColor: t.border }]}>
        {visible.map((fact, idx) => (
          <FactRow
            key={fact.id}
            fact={fact}
            t={t}
            isLast={idx === visible.length - 1 && !canCollapse}
            copyable={copyable}
            copiedId={copiedId}
            onCopy={onCopy}
            onPress={() => onEditFact(fact)}
          />
        ))}
        {canCollapse ? (
          <Pressable
            onPress={() => setExpanded((v) => !v)}
            style={{ paddingVertical: 10, alignItems: 'center' }}>
            <Text style={{ color: t.accentText, fontSize: 12.5, fontWeight: '600' }}>
              {expanded ? 'Show less' : `Show all (${items.length})`}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

export function PersonAboutSection({
  summaryNote,
  onEditSummary,
  facts,
  onQuickAdd,
  onQuickAddStructured,
  onEditFact,
}: PersonAboutSectionProps) {
  const { clipboardClearSec } = useVault();
  const { showToast } = useToast();
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const t = Palette[scheme];

  const [showPast, setShowPast] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopy = (key: string, val: string, isSensitive?: boolean) => {
    void copyTextToClipboard(val, Boolean(isSensitive), clipboardClearSec).then(() => {
      setCopiedId(key);
      showToast(
        isSensitive && clipboardClearSec > 0
          ? `Copied · clears in ${clipboardClearSec}s`
          : 'Copied',
        'success'
      );
      setTimeout(() => {
        setCopiedId((curr) => (curr === key ? null : curr));
      }, 1500);
    });
  };

  const pastCount = useMemo(() => facts.filter((f) => !f.isCurrent).length, [facts]);
  const visibleFacts = useMemo(
    () => (showPast ? facts : facts.filter((f) => f.isCurrent)),
    [facts, showPast]
  );

  const { singleIdFacts, multiFieldFacts, contactFacts, personalFacts, careerFacts, noteFacts } =
    useMemo(() => {
      const singleIds: PersonFact[] = [];
      const multiCards: PersonFact[] = [];
      const contact: PersonFact[] = [];
      const personal: PersonFact[] = [];
      const career: PersonFact[] = [];
      const notes: PersonFact[] = [];

      for (const f of visibleFacts) {
        const structured = parseStructuredPayload(f.valueJson);
        const isStructured =
          f.factType === 'id_record' ||
          f.factType === 'bank_account' ||
          Boolean(structured?.fields?.length || structured?.group);

        if (isStructured) {
          if ((structured?.fields?.length ?? 1) <= 1) {
            singleIds.push(f);
          } else {
            multiCards.push(f);
          }
        } else if (CONTACT_TYPES.has(f.factType)) {
          contact.push(f);
        } else if (PERSONAL_TYPES.has(f.factType)) {
          personal.push(f);
        } else if (CAREER_TYPES.has(f.factType)) {
          career.push(f);
        } else {
          notes.push(f);
        }
      }

      return {
        singleIdFacts: singleIds,
        multiFieldFacts: multiCards,
        contactFacts: contact,
        personalFacts: personal,
        careerFacts: career,
        noteFacts: notes,
      };
    }, [visibleFacts]);

  const hasIdSection = singleIdFacts.length > 0 || multiFieldFacts.length > 0;

  return (
    <View style={styles.wrapper}>
      {summaryNote ? (
        <Pressable
          onPress={onEditSummary}
          style={[styles.summaryCard, { backgroundColor: t.surface, borderColor: t.border }]}>
          <View style={styles.summaryTop}>
            <Text style={[styles.summaryLabel, { color: t.text }]}>About</Text>
            {onEditSummary ? <Ionicons name="create-outline" size={14} color={t.textMuted} /> : null}
          </View>
          <Text style={[styles.summaryBody, { color: t.textSecondary }]}>{summaryNote}</Text>
        </Pressable>
      ) : null}

      <View style={styles.quickStrip}>
        <Pressable
          onPress={() => onQuickAdd(undefined)}
          style={[styles.quickChip, { backgroundColor: t.surface, borderColor: t.border }]}>
          <Ionicons name="add" size={14} color={t.text} />
          <Text style={[styles.quickText, { color: t.text }]}>Add Info</Text>
        </Pressable>
        <Pressable
          onPress={onQuickAddStructured}
          style={[styles.quickChip, { backgroundColor: t.accentSoft, borderColor: t.accentSoft }]}>
          <Ionicons name="card-outline" size={13} color={t.accentText} />
          <Text style={[styles.quickText, { color: t.accentText }]}>+ ID / Bank</Text>
        </Pressable>
      </View>

      {facts.length === 0 ? (
        <View style={styles.emptyBox}>
          <Text style={{ color: t.textSecondary, fontSize: 13 }}>No details saved yet</Text>
        </View>
      ) : (
        <>
          <FactGroupCard
            title="CONTACT"
            items={contactFacts}
            copyable
            copiedId={copiedId}
            onCopy={handleCopy}
            t={t}
            onEditFact={onEditFact}
          />

          {hasIdSection ? (
            <View style={styles.groupBlock}>
              <Text style={[styles.groupHeading, { color: t.textSecondary }]}>IDs & ACCOUNTS</Text>
              {singleIdFacts.length > 0 ? (
                <View style={[styles.groupCard, { backgroundColor: t.surface, borderColor: t.border }]}>
                  {singleIdFacts.map((fact, idx) => (
                    <SingleIdRow
                      key={fact.id}
                      fact={fact}
                      t={t}
                      isLast={idx === singleIdFacts.length - 1}
                      copiedId={copiedId}
                      onCopy={handleCopy}
                      onEdit={() => onEditFact(fact)}
                    />
                  ))}
                </View>
              ) : null}
              {multiFieldFacts.map((fact) => (
                <StructuredCard
                  key={fact.id}
                  fact={fact}
                  t={t}
                  copiedId={copiedId}
                  onCopy={handleCopy}
                  onEdit={() => onEditFact(fact)}
                />
              ))}
            </View>
          ) : null}

          <FactGroupCard
            title="PERSONAL"
            items={personalFacts}
            copiedId={copiedId}
            onCopy={handleCopy}
            t={t}
            onEditFact={onEditFact}
          />
          <FactGroupCard
            title="WORK & EDUCATION"
            items={careerFacts}
            copiedId={copiedId}
            onCopy={handleCopy}
            t={t}
            onEditFact={onEditFact}
          />
          <FactGroupCard
            title="NOTES"
            items={noteFacts}
            copyable
            copiedId={copiedId}
            onCopy={handleCopy}
            t={t}
            onEditFact={onEditFact}
          />

          {pastCount > 0 ? (
            <Pressable
              onPress={() => setShowPast((v) => !v)}
              style={[styles.pastToggle, { backgroundColor: t.surfaceMuted }]}>
              <Text style={{ color: t.textSecondary, fontSize: 12, fontWeight: '600' }}>
                {showPast ? `Hide past (${pastCount})` : `Show past (${pastCount})`}
              </Text>
            </Pressable>
          ) : null}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { gap: 12 },
  summaryCard: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 13,
    paddingVertical: 11,
    gap: 4,
  },
  summaryTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  summaryLabel: { fontSize: 13, fontWeight: '700' },
  summaryBody: { fontSize: 13, lineHeight: 19 },
  quickStrip: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  quickChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    height: 28,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  quickText: { fontSize: 12, fontWeight: '600' },
  groupBlock: { gap: 6 },
  groupHeading: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
    paddingHorizontal: 4,
  },
  groupCard: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  factRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  factIconWrap: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  factTapArea: { flex: 1 },
  factBody: { gap: 1 },
  factMeta: { fontSize: 11.5 },
  factValue: { fontSize: 14, fontWeight: '600' },
  rowActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  miniIconBtn: {
    width: 28,
    height: 28,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconAction: { padding: 4 },
  structuredHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  structuredTitleWrap: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
  structuredTitle: { fontSize: 14, fontWeight: '700', flexShrink: 1 },
  structuredHeaderActions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  headerIconBtn: { padding: 2 },
  structuredFieldRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 13,
    paddingVertical: 9,
  },
  structuredVal: { fontSize: 14.5, fontWeight: '600', letterSpacing: 0.2 },
  emptyBox: { alignItems: 'center', paddingVertical: 28 },
  pastToggle: {
    alignItems: 'center',
    paddingVertical: 9,
    borderRadius: 10,
  },
});

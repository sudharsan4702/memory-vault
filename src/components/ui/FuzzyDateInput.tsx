import Ionicons from '@expo/vector-icons/Ionicons';
import React, { useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useColorScheme,
  View,
} from 'react-native';

import { Palette, TabularNums } from '@/constants/theme';
import {
  daysInMonth,
  describeFuzzyDate,
  getLocalIsoDate,
  getLocalYesterdayIso,
  parseFuzzyDate,
} from '@/domain/fuzzyDate';

const MONTH_LABELS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];
const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const QUICK_YEARS = [2026, 2025, 2024, 2020, 2015, 2010, 2000, 1990, 1980, 1970, 1960, 1950];

export type DatePrecision = 'day' | 'month' | 'year';

interface FuzzyDateInputProps {
  value: string;
  onChangeText: (next: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
  /** Shows Today / Yesterday quick buttons (turn off for Birthday inputs). */
  showTodayPresets?: boolean;
  /** Optional background color override for the text box (e.g. inside nested muted cards). */
  inputBackgroundColor?: string;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function FuzzyDateInput({
  value,
  onChangeText,
  placeholder = 'Date (e.g. 2024-06-15, May 2022, ~1990)',
  autoFocus = false,
  showTodayPresets = true,
  inputBackgroundColor,
}: FuzzyDateInputProps) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const t = Palette[scheme];

  const [pickerOpen, setPickerOpen] = useState(false);
  const [precision, setPrecision] = useState<DatePrecision>('day');
  const [approx, setApprox] = useState(false);
  const [year, setYear] = useState(2026);
  const [month, setMonth] = useState(1);
  const [selectedDay, setSelectedDay] = useState<number | null>(null);

  const status = useMemo(() => describeFuzzyDate(value), [value]);

  const openPickerFromCurrent = () => {
    if (pickerOpen) {
      setPickerOpen(false);
      return;
    }
    const parsed = parseFuzzyDate(value);
    const now = new Date();
    if (parsed && parsed.dateMin !== null) {
      const y = Math.floor(parsed.dateMin / 10000);
      const m = Math.floor((parsed.dateMin % 10000) / 100) || 1;
      const d = parsed.dateMin % 100 || 1;
      setYear(y);
      setMonth(m);
      setApprox(parsed.isApproximate);
      if (parsed.dateMin === parsed.dateMax) {
        setPrecision('day');
        setSelectedDay(d);
      } else if ((parsed.dateMax ?? 0) - parsed.dateMin <= 31) {
        setPrecision('month');
        setSelectedDay(null);
      } else {
        setPrecision('year');
        setSelectedDay(null);
      }
    } else {
      setYear(now.getFullYear());
      setMonth(now.getMonth() + 1);
      setSelectedDay(now.getDate());
      setPrecision('day');
      setApprox(false);
    }
    setPickerOpen(true);
  };

  const formatAndEmit = (nextPrecision: DatePrecision, y: number, m: number, d: number, isApprox: boolean) => {
    const prefix = isApprox ? '~' : '';
    if (nextPrecision === 'year') {
      onChangeText(`${prefix}${y}`);
      return;
    }
    if (nextPrecision === 'month') {
      onChangeText(`${prefix}${MONTH_LABELS[m - 1]} ${y}`);
      return;
    }
    onChangeText(`${prefix}${y}-${pad2(m)}-${pad2(d)}`);
  };

  const dayCells = useMemo(() => {
    const totalDays = daysInMonth(year, month);
    const firstWeekday = new Date(year, month - 1, 1).getDay();
    const cells: (number | null)[] = [];
    for (let i = 0; i < firstWeekday; i++) cells.push(null);
    for (let d = 1; d <= totalDays; d++) cells.push(d);
    while (cells.length % 7 !== 0) cells.push(null);
    return cells;
  }, [year, month]);

  const boxBg = inputBackgroundColor ?? t.surfaceMuted;

  return (
    <View style={styles.wrapper}>
      <View style={styles.inputRow}>
        <View style={[styles.inputBox, { backgroundColor: boxBg, borderColor: t.border }]}>
          <TextInput
            value={value}
            onChangeText={onChangeText}
            placeholder={placeholder}
            placeholderTextColor={t.textMuted}
            autoFocus={autoFocus}
            style={[styles.input, TabularNums, { color: t.text }]}
          />
          {value.length > 0 ? (
            <Pressable onPress={() => onChangeText('')} hitSlop={8}>
              <Ionicons name="close-circle" size={16} color={t.textMuted} />
            </Pressable>
          ) : null}
          <Pressable
            onPress={openPickerFromCurrent}
            hitSlop={6}
            accessibilityLabel="Open date picker"
            style={[
              styles.calBtn,
              { backgroundColor: pickerOpen ? t.accent : t.surface, borderColor: t.border },
            ]}>
            <Ionicons
              name="calendar-outline"
              size={15}
              color={pickerOpen ? '#FFFFFF' : t.accentText}
            />
          </Pressable>
        </View>

        {showTodayPresets ? (
          <Pressable
            onPress={() => {
              onChangeText(getLocalIsoDate());
              setPickerOpen(false);
            }}
            style={[styles.todayBtn, { backgroundColor: t.accentSoft }]}>
            <Text style={{ color: t.accentText, fontSize: 12, fontWeight: '700' }}>Today</Text>
          </Pressable>
        ) : null}
      </View>

      {status ? (
        <View style={styles.statusRow}>
          <Ionicons
            name={status.recognized ? 'checkmark-circle-outline' : 'information-circle-outline'}
            size={12}
            color={status.recognized ? t.success : t.textMuted}
          />
          <Text
            style={{
              color: status.recognized ? t.textSecondary : t.textMuted,
              fontSize: 11,
              fontWeight: '500',
            }}>
            {status.label}
          </Text>
        </View>
      ) : null}

      {pickerOpen ? (
        <View style={[styles.pickerCard, { backgroundColor: t.surface, borderColor: t.border }]}>
          {/* Precision & Approx row */}
          <View style={styles.pickerTopBar}>
            <View style={styles.precisionGroup}>
              {(
                [
                  { key: 'day', label: 'Day' },
                  { key: 'month', label: 'Month' },
                  { key: 'year', label: 'Year' },
                ] as { key: DatePrecision; label: string }[]
              ).map((opt) => {
                const active = precision === opt.key;
                return (
                  <Pressable
                    key={opt.key}
                    onPress={() => setPrecision(opt.key)}
                    style={[
                      styles.precisionPill,
                      { backgroundColor: active ? t.accent : t.surfaceMuted },
                    ]}>
                    <Text
                      style={{
                        color: active ? '#FFFFFF' : t.textSecondary,
                        fontSize: 11.5,
                        fontWeight: '600',
                      }}>
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Pressable
              onPress={() => setApprox((v) => !v)}
              style={[
                styles.precisionPill,
                {
                  backgroundColor: approx ? t.warningSoft : t.surfaceMuted,
                  borderColor: approx ? t.warning : 'transparent',
                  borderWidth: StyleSheet.hairlineWidth,
                },
              ]}>
              <Text
                style={{
                  color: approx ? t.warning : t.textSecondary,
                  fontSize: 11.5,
                  fontWeight: '600',
                }}>
                ~ Approx
              </Text>
            </Pressable>
          </View>

          {/* Year Stepper */}
          <View style={styles.yearRow}>
            <Pressable
              onPress={() => setYear((y) => Math.max(1850, y - 10))}
              style={[styles.stepBtn, { backgroundColor: t.surfaceMuted }]}>
              <Text style={[styles.stepText, TabularNums, { color: t.textSecondary }]}>-10</Text>
            </Pressable>
            <Pressable
              onPress={() => setYear((y) => Math.max(1850, y - 1))}
              style={[styles.stepBtn, { backgroundColor: t.surfaceMuted }]}>
              <Ionicons name="chevron-back" size={14} color={t.text} />
            </Pressable>
            <Text style={[styles.yearLabel, TabularNums, { color: t.text }]}>{year}</Text>
            <Pressable
              onPress={() => setYear((y) => Math.min(2100, y + 1))}
              style={[styles.stepBtn, { backgroundColor: t.surfaceMuted }]}>
              <Ionicons name="chevron-forward" size={14} color={t.text} />
            </Pressable>
            <Pressable
              onPress={() => setYear((y) => Math.min(2100, y + 10))}
              style={[styles.stepBtn, { backgroundColor: t.surfaceMuted }]}>
              <Text style={[styles.stepText, TabularNums, { color: t.textSecondary }]}>+10</Text>
            </Pressable>
          </View>

          {/* Quick Year Jump Chips */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.quickYearRow}>
            {QUICK_YEARS.map((qy) => {
              const active = year === qy;
              return (
                <Pressable
                  key={qy}
                  onPress={() => {
                    setYear(qy);
                    if (precision === 'year') {
                      formatAndEmit('year', qy, month, 1, approx);
                      setPickerOpen(false);
                    }
                  }}
                  style={[
                    styles.quickYearChip,
                    { backgroundColor: active ? t.accentSoft : t.surfaceMuted },
                  ]}>
                  <Text
                    style={[
                      { color: active ? t.accentText : t.textSecondary, fontSize: 11, fontWeight: '600' },
                      TabularNums,
                    ]}>
                    {qy}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {/* Month Grid (shown for Day & Month precision) */}
          {precision !== 'year' ? (
            <View style={styles.monthGrid}>
              {MONTH_LABELS.map((label, idx) => {
                const mNum = idx + 1;
                const active = month === mNum;
                return (
                  <Pressable
                    key={label}
                    onPress={() => {
                      setMonth(mNum);
                      if (precision === 'month') {
                        formatAndEmit('month', year, mNum, 1, approx);
                        setPickerOpen(false);
                      }
                    }}
                    style={[
                      styles.monthCell,
                      { backgroundColor: active ? t.accent : t.surfaceMuted },
                    ]}>
                    <Text
                      style={{
                        color: active ? '#FFFFFF' : t.text,
                        fontSize: 12,
                        fontWeight: '600',
                      }}>
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          {/* Day Calendar Grid */}
          {precision === 'day' ? (
            <View style={styles.dayBlock}>
              <View style={styles.weekRow}>
                {WEEKDAYS.map((wd, idx) => (
                  <Text key={idx} style={[styles.weekCell, { color: t.textMuted }]}>
                    {wd}
                  </Text>
                ))}
              </View>
              <View style={styles.dayGrid}>
                {dayCells.map((dayNum, idx) => {
                  if (dayNum === null) {
                    return <View key={`empty:${idx}`} style={styles.dayCell} />;
                  }
                  const active = selectedDay === dayNum;
                  return (
                    <Pressable
                      key={`d:${dayNum}`}
                      onPress={() => {
                        setSelectedDay(dayNum);
                        formatAndEmit('day', year, month, dayNum, approx);
                        setPickerOpen(false);
                      }}
                      style={[
                        styles.dayCell,
                        active && { backgroundColor: t.accent },
                      ]}>
                      <Text
                        style={[
                          {
                            color: active ? '#FFFFFF' : t.text,
                            fontSize: 12.5,
                            fontWeight: active ? '700' : '500',
                          },
                          TabularNums,
                        ]}>
                        {dayNum}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}

          {/* Picker Footer */}
          <View style={styles.pickerFooter}>
            {showTodayPresets ? (
              <View style={{ flexDirection: 'row', gap: 6 }}>
                <Pressable
                  onPress={() => {
                    onChangeText(getLocalIsoDate());
                    setPickerOpen(false);
                  }}
                  style={[styles.footerChip, { backgroundColor: t.surfaceMuted }]}>
                  <Text style={{ color: t.accentText, fontSize: 11.5, fontWeight: '600' }}>Today</Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    onChangeText(getLocalYesterdayIso());
                    setPickerOpen(false);
                  }}
                  style={[styles.footerChip, { backgroundColor: t.surfaceMuted }]}>
                  <Text style={{ color: t.textSecondary, fontSize: 11.5, fontWeight: '600' }}>
                    Yesterday
                  </Text>
                </Pressable>
              </View>
            ) : (
              <View />
            )}
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {precision === 'year' ? (
                <Pressable
                  onPress={() => {
                    formatAndEmit('year', year, month, 1, approx);
                    setPickerOpen(false);
                  }}
                  style={[styles.footerChip, { backgroundColor: t.accent }]}>
                  <Text style={{ color: '#FFFFFF', fontSize: 11.5, fontWeight: '700' }}>
                    Use {approx ? `~${year}` : year}
                  </Text>
                </Pressable>
              ) : null}
              <Pressable
                onPress={() => setPickerOpen(false)}
                style={[styles.footerChip, { backgroundColor: t.surfaceMuted }]}>
                <Text style={{ color: t.textSecondary, fontSize: 11.5, fontWeight: '600' }}>Close</Text>
              </Pressable>
            </View>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { gap: 4 },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  inputBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
    paddingLeft: 11,
    paddingRight: 5,
    minHeight: 40,
    gap: 6,
  },
  input: { flex: 1, fontSize: 14, paddingVertical: 8 },
  calBtn: {
    width: 30,
    height: 30,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  todayBtn: {
    borderRadius: 9,
    paddingHorizontal: 11,
    height: 40,
    justifyContent: 'center',
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 4,
  },
  pickerCard: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 10,
    gap: 8,
    marginTop: 2,
  },
  pickerTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  precisionGroup: { flexDirection: 'row', gap: 5 },
  precisionPill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  yearRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  stepBtn: {
    height: 30,
    minWidth: 34,
    paddingHorizontal: 8,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepText: { fontSize: 11.5, fontWeight: '700' },
  yearLabel: { fontSize: 15, fontWeight: '700' },
  quickYearRow: { gap: 5 },
  quickYearChip: { borderRadius: 7, paddingHorizontal: 9, paddingVertical: 4 },
  monthGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
  },
  monthCell: {
    width: '23.5%',
    paddingVertical: 6,
    borderRadius: 8,
    alignItems: 'center',
  },
  dayBlock: { gap: 3 },
  weekRow: { flexDirection: 'row' },
  weekCell: { flex: 1, textAlign: 'center', fontSize: 10.5, fontWeight: '700' },
  dayGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  dayCell: {
    width: '14.2857%',
    height: 30,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickerFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 2,
  },
  footerChip: { borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 },
});

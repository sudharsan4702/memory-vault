import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, useColorScheme, View } from 'react-native';

import { Palette } from '@/constants/theme';
import { goBackSafely } from '@/utils/navigation';

export function LoadingState({ label = 'Loading…' }: { label?: string }) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const t = Palette[scheme];
  const [showIndicator, setShowIndicator] = useState(false);

  // Delay spinner briefly so fast local SQLite loads render without a spinner flash
  useEffect(() => {
    const timer = setTimeout(() => setShowIndicator(true), 150);
    return () => clearTimeout(timer);
  }, []);

  return (
    <View style={[styles.centered, { backgroundColor: t.background }]}>
      {showIndicator ? (
        <>
          <ActivityIndicator size="small" color={t.accent} />
          <Text style={[styles.label, { color: t.textSecondary }]}>{label}</Text>
        </>
      ) : null}
    </View>
  );
}

export function NotFoundState({ label = 'Record not found.' }: { label?: string }) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const t = Palette[scheme];

  return (
    <View style={[styles.centered, { backgroundColor: t.background }]}>
      <Text style={[styles.label, { color: t.textSecondary }]}>{label}</Text>
      <Pressable
        onPress={goBackSafely}
        style={[styles.backBtn, { backgroundColor: t.surface, borderColor: t.border }]}>
        <Text style={{ color: t.accentText, fontSize: 13, fontWeight: '600' }}>Go Back</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  label: {
    fontSize: 13,
    fontWeight: '500',
  },
  backBtn: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 9,
  },
});

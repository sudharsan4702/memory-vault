import Ionicons from '@expo/vector-icons/Ionicons';
import { BlurView } from 'expo-blur';
import * as Notifications from 'expo-notifications';
import { DarkTheme, DefaultTheme, router, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef } from 'react';
import { StyleSheet, Text, useColorScheme, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { Palette } from '@/constants/theme';
import {
  configureNotificationForegroundBehavior,
  syncDateReminderNotifications,
} from '@/services/notificationService';
import { ToastProvider } from '@/state/ToastContext';
import { useVault, VaultProvider } from '@/state/VaultContext';

configureNotificationForegroundBehavior();

function RootNavigator() {
  const { status, session, pendingRecoveryKey, isPrivacyCurtainActive, revisions } = useVault();
  const isVaultAccessible = status === 'unlocked' && Boolean(session) && !pendingRecoveryKey;
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const t = Palette[scheme];

  const lastNotificationResponse = Notifications.useLastNotificationResponse();
  const handledResponseKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isVaultAccessible || !session) return;
    void syncDateReminderNotifications(session.db);
  }, [isVaultAccessible, session, revisions.people]);

  useEffect(() => {
    if (!isVaultAccessible || !lastNotificationResponse) return;
    if (lastNotificationResponse.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) {
      return;
    }
    const req = lastNotificationResponse.notification.request;
    const responseKey = `${req.identifier}:${lastNotificationResponse.notification.date}`;
    if (handledResponseKeyRef.current === responseKey) return;

    const data = req.content.data as Record<string, unknown> | undefined;
    if (data?.kind === 'date_reminder' && typeof data.personId === 'string' && data.personId) {
      handledResponseKeyRef.current = responseKey;
      const targetPersonId = data.personId;
      const timer = setTimeout(() => {
        router.push(`/person/${targetPersonId}`);
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [isVaultAccessible, lastNotificationResponse]);

  return (
    <View style={{ flex: 1 }}>
      <Stack
        screenOptions={{
          headerShown: false,
          animation: 'slide_from_right',
          headerStyle: { backgroundColor: t.background },
          headerTintColor: t.text,
          headerShadowVisible: false,
          contentStyle: { backgroundColor: t.background },
        }}>
        <Stack.Protected guard={!isVaultAccessible}>
          <Stack.Screen name="index" options={{ animation: 'fade' }} />
        </Stack.Protected>

        <Stack.Protected guard={isVaultAccessible}>
          <Stack.Screen name="(tabs)" options={{ animation: 'fade' }} />
          <Stack.Screen
            name="person/[id]"
            options={{ headerShown: true, title: '' }}
          />
          <Stack.Screen
            name="document/[id]"
            options={{ headerShown: true, title: 'Document' }}
          />
          <Stack.Screen
            name="collection/[id]"
            options={{ headerShown: true, title: 'Collection' }}
          />
          <Stack.Screen
            name="event/[id]"
            options={{ headerShown: true, title: 'Event & Memory' }}
          />
          <Stack.Screen
            name="vault/settings"
            options={{ headerShown: true, title: 'Vault Security & Backup' }}
          />
          <Stack.Screen
            name="explore/orgs-places"
            options={{ headerShown: true, title: 'Organizations & Places' }}
          />
          <Stack.Screen
            name="explore/saved"
            options={{ headerShown: true, title: 'Favorites & Links' }}
          />
        </Stack.Protected>
      </Stack>

      {status === 'unlocked' && isPrivacyCurtainActive ? (
        <BlurView
          intensity={95}
          tint={scheme}
          style={[StyleSheet.absoluteFill, styles.curtain]}>
          <View style={[styles.curtainBadge, { backgroundColor: t.surface, borderColor: t.border }]}>
            <Ionicons name="shield-checkmark" size={34} color={t.accent} />
            <Text style={[styles.curtainTitle, { color: t.text }]}>Memory Vault Protected</Text>
          </View>
        </BlurView>
      ) : null}
    </View>
  );
}

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const scheme = colorScheme === 'dark' ? 'dark' : 'light';
  const t = Palette[scheme];
  const baseNavTheme = scheme === 'dark' ? DarkTheme : DefaultTheme;
  const navTheme = {
    ...baseNavTheme,
    colors: {
      ...baseNavTheme.colors,
      background: t.background,
      card: t.background,
      text: t.text,
      border: t.border,
      primary: t.accent,
    },
  };

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: t.background }}>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <ThemeProvider value={navTheme}>
        <ToastProvider>
          <VaultProvider>
            <RootNavigator />
          </VaultProvider>
        </ToastProvider>
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  curtain: {
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1000,
  },
  curtainBadge: {
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 28,
    paddingVertical: 22,
    borderRadius: 20,
    borderWidth: 1,
  },
  curtainTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
});

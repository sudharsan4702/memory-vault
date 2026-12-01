import Ionicons from '@expo/vector-icons/Ionicons';
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, useColorScheme, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Palette } from '@/constants/theme';
import { triggerLightHaptic, triggerSuccessHaptic } from '@/utils/haptics';

export type ToastTone = 'default' | 'success' | 'warning';

interface ToastState {
  message: string;
  tone: ToastTone;
}

interface ToastContextValue {
  showToast: (message: string, tone?: ToastTone) => void;
}

interface ToastDisplayValue {
  toast: ToastState | null;
  opacity: Animated.Value;
}

const ToastContext = createContext<ToastContextValue | null>(null);
const ToastDisplayContext = createContext<ToastDisplayValue | null>(null);

export function ToastOverlay({ inModal = false }: { inModal?: boolean }) {
  const display = useContext(ToastDisplayContext);
  const insets = useSafeAreaInsets();
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const t = Palette[scheme];

  if (!display?.toast) return null;

  const { toast, opacity } = display;
  const iconName =
    toast.tone === 'success'
      ? 'checkmark-circle'
      : toast.tone === 'warning'
        ? 'alert-circle'
        : 'information-circle';
  const iconColor =
    toast.tone === 'success'
      ? t.success
      : toast.tone === 'warning'
        ? t.warning
        : t.accent;

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.toastWrap,
        {
          bottom: inModal ? Math.max(insets.bottom + 24, 36) : Math.max(insets.bottom + 72, 86),
          opacity,
        },
      ]}>
      <View
        style={[
          styles.toastPill,
          {
            backgroundColor: t.surface,
            borderColor: t.border,
          },
        ]}>
        <Ionicons name={iconName} size={18} color={iconColor} />
        <Text style={[styles.toastText, { color: t.text }]}>{toast.message}</Text>
      </View>
    </Animated.View>
  );
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toast, setToast] = useState<ToastState | null>(null);
  const [opacity] = useState(() => new Animated.Value(0));
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seqRef = useRef(0);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      opacity.stopAnimation();
    };
  }, [opacity]);

  const showToast = useCallback(
    (message: string, tone: ToastTone = 'default') => {
      const seq = ++seqRef.current;
      if (timerRef.current) clearTimeout(timerRef.current);
      opacity.stopAnimation();

      if (tone === 'success') triggerSuccessHaptic();
      else triggerLightHaptic();

      setToast({ message, tone });
      opacity.setValue(0);
      Animated.timing(opacity, {
        toValue: 1,
        duration: 180,
        useNativeDriver: true,
      }).start();

      timerRef.current = setTimeout(() => {
        if (seqRef.current !== seq) return;
        Animated.timing(opacity, {
          toValue: 0,
          duration: 200,
          useNativeDriver: true,
        }).start(({ finished }) => {
          if (finished && seqRef.current === seq) {
            setToast(null);
          }
        });
      }, 2100);
    },
    [opacity]
  );

  return (
    <ToastContext.Provider value={{ showToast }}>
      <ToastDisplayContext.Provider value={{ toast, opacity }}>
        {children}
        <ToastOverlay />
      </ToastDisplayContext.Provider>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}

const styles = StyleSheet.create({
  toastWrap: {
    position: 'absolute',
    left: 20,
    right: 20,
    alignItems: 'center',
    zIndex: 999,
  },
  toastPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 999,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.14,
    shadowRadius: 12,
    elevation: 8,
  },
  toastText: {
    fontSize: 13,
    fontWeight: '600',
    flexShrink: 1,
  },
});

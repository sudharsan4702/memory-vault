import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import React, { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ModalSecurityOverlay } from '@/components/ui/ModalSecurityOverlay';

interface ImagePreviewModalProps {
  uri: string;
  title: string;
  onShare: () => void;
  onClose: () => void;
}

export function ImagePreviewModal({
  uri,
  title,
  onShare,
  onClose,
}: ImagePreviewModalProps) {
  const [stageSize, setStageSize] = useState({ width: 390, height: 640 });

  const scale = useSharedValue(1);
  const savedScale = useSharedValue(1);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const savedTx = useSharedValue(0);
  const savedTy = useSharedValue(0);

  const stageW = useSharedValue(390);
  const stageH = useSharedValue(640);

  const pinch = Gesture.Pinch()
    .onStart(() => {
      savedScale.set(scale.get());
      savedTx.set(tx.get());
      savedTy.set(ty.get());
    })
    .onUpdate((e) => {
      const base = savedScale.get();
      const next = Math.min(4, Math.max(1, base * e.scale));
      const ratio = next / Math.max(1, base);
      const cx = stageW.get() / 2;
      const cy = stageH.get() / 2;
      const fx = e.focalX - cx;
      const fy = e.focalY - cy;
      const maxX = Math.max(0, ((next - 1) * stageW.get()) / 2);
      const maxY = Math.max(0, ((next - 1) * stageH.get()) / 2);
      const rawTx = fx - (fx - savedTx.get()) * ratio;
      const rawTy = fy - (fy - savedTy.get()) * ratio;
      scale.set(next);
      tx.set(Math.max(-maxX, Math.min(maxX, rawTx)));
      ty.set(Math.max(-maxY, Math.min(maxY, rawTy)));
    })
    .onEnd(() => {
      if (scale.get() <= 1.05) {
        scale.set(withTiming(1));
        tx.set(withTiming(0));
        ty.set(withTiming(0));
      }
    });

  const pan = Gesture.Pan()
    .maxPointers(1)
    .onStart(() => {
      savedTx.set(tx.get());
      savedTy.set(ty.get());
    })
    .onUpdate((e) => {
      const s = scale.get();
      if (s <= 1.05) return;
      const maxX = Math.max(0, ((s - 1) * stageW.get()) / 2);
      const maxY = Math.max(0, ((s - 1) * stageH.get()) / 2);
      tx.set(Math.max(-maxX, Math.min(maxX, savedTx.get() + e.translationX)));
      ty.set(Math.max(-maxY, Math.min(maxY, savedTy.get() + e.translationY)));
    });

  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd(() => {
      if (scale.get() > 1.2) {
        scale.set(withTiming(1));
        tx.set(withTiming(0));
        ty.set(withTiming(0));
      } else {
        scale.set(withTiming(2.2));
        tx.set(withTiming(0));
        ty.set(withTiming(0));
      }
    });

  const composed = Gesture.Simultaneous(pinch, pan, doubleTap);

  const imgStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: tx.get() },
      { translateY: ty.get() },
      { scale: scale.get() },
    ],
  }));

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <GestureHandlerRootView style={styles.backdrop}>
        <SafeAreaView style={styles.safe}>
          <View style={styles.topBar}>
            <Pressable
              onPress={onClose}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Close preview"
              style={styles.iconBtn}>
              <Ionicons name="close" size={24} color="#FFFFFF" />
            </Pressable>
            <Text numberOfLines={1} style={styles.title}>
              {title}
            </Text>
            <Pressable
              onPress={onShare}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Share image"
              style={styles.iconBtn}>
              <Ionicons name="share-outline" size={22} color="#FFFFFF" />
            </Pressable>
          </View>

          <View
            style={styles.stageWrap}
            onLayout={(e) => {
              const { width, height } = e.nativeEvent.layout;
              if (width > 0 && height > 0 && (width !== stageSize.width || height !== stageSize.height)) {
                setStageSize({ width, height });
                stageW.set(width);
                stageH.set(height);
              }
            }}>
            <GestureDetector gesture={composed}>
              <View style={styles.stageWrap}>
                <Animated.View style={[styles.imageStage, imgStyle]}>
                  <Image
                    source={{ uri }}
                    cachePolicy="none"
                    style={styles.image}
                    contentFit="contain"
                  />
                </Animated.View>
              </View>
            </GestureDetector>
          </View>

          <Text style={styles.hint}>Pinch or double-tap to zoom</Text>
        </SafeAreaView>
        <ModalSecurityOverlay />
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(6, 8, 12, 0.96)',
  },
  safe: {
    flex: 1,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 10,
  },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
    textAlign: 'center',
  },
  stageWrap: {
    flex: 1,
    overflow: 'hidden',
  },
  imageStage: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  hint: {
    color: 'rgba(255,255,255,0.55)',
    fontSize: 12,
    textAlign: 'center',
    paddingBottom: 12,
  },
});

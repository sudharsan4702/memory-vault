import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, useColorScheme, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, Pattern, Rect } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { PersonAvatar } from '@/components/PersonAvatar';
import { Palette } from '@/constants/theme';
import type { Person, WorkspaceCanvasEdge, WorkspaceNode } from '@/domain/types';
import { triggerLightHaptic } from '@/utils/haptics';

export type CanvasMode = 'explore' | 'edit' | 'connect';

interface PeopleCanvasProps {
  workspaceId?: string | null;
  selfPersonId?: string | null;
  nodes: WorkspaceNode[];
  peopleById: Map<string, Person>;
  edges: WorkspaceCanvasEdge[];
  mode: CanvasMode;
  connectSourcePersonId: string | null;
  selectedEdgePairKey?: string | null;
  initialViewport: { x: number; y: number; zoom: number };
  focusTarget: { x: number; y: number; nonce: number } | null;
  fitAllNonce?: number;
  resetZoomNonce?: number;
  zoomStepRequest?: { nonce: number; factor: number } | null;
  onViewportChange: (viewport: { x: number; y: number; zoom: number }) => void;
  onNodeMove: (nodeId: string, x: number, y: number) => void;
  onPressNode: (person: Person, node: WorkspaceNode) => void;
  onPressEdge: (edge: WorkspaceCanvasEdge) => void;
  onTapEmptyWorld?: (wx: number, wy: number) => void;
}

const NODE_RADIUS = 30;
const GRID_STEP = 36;

function distancePointToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function CanvasDotGrid({
  width,
  height,
  tx,
  ty,
  dotColor,
}: {
  width: number;
  height: number;
  tx: SharedValue<number>;
  ty: SharedValue<number>;
  dotColor: string;
}) {
  const svgW = Math.ceil(width) + GRID_STEP * 2;
  const svgH = Math.ceil(height) + GRID_STEP * 2;

  const gridStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: (((tx.get() % GRID_STEP) + GRID_STEP) % GRID_STEP) - GRID_STEP },
      { translateY: (((ty.get() % GRID_STEP) + GRID_STEP) % GRID_STEP) - GRID_STEP },
    ],
  }));

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        {
          position: 'absolute',
          left: 0,
          top: 0,
          width: svgW,
          height: svgH,
        },
        gridStyle,
      ]}>
      <Svg width={svgW} height={svgH}>
        <Defs>
          <Pattern
            id="canvas-dots"
            width={GRID_STEP}
            height={GRID_STEP}
            patternUnits="userSpaceOnUse">
            <Circle cx={1} cy={1} r={1.1} fill={dotColor} />
          </Pattern>
        </Defs>
        <Rect width={svgW} height={svgH} fill="url(#canvas-dots)" />
      </Svg>
    </Animated.View>
  );
}

function CanvasEdgeLine({
  ax,
  ay,
  bx,
  by,
  color,
  thickness,
  dashed,
  arrowDir,
  label,
  labelBg,
  labelBorder,
  labelText,
}: {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  color: string;
  thickness: number;
  dashed: boolean;
  /** 1 means directed A -> B, -1 means directed B -> A, 0 means undirected. */
  arrowDir: 1 | -1 | 0;
  label?: string | null;
  labelBg: string;
  labelBorder: string;
  labelText: string;
}) {
  const dx = bx - ax;
  const dy = by - ay;
  const length = Math.hypot(dx, dy);
  if (length < 1) return null;
  const angleRad = Math.atan2(dy, dx);
  const cx = (ax + bx) / 2;
  const cy = (ay + by) / 2;
  const arrowAngleRad = arrowDir === -1 ? angleRad + Math.PI : angleRad;

  return (
    <>
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: cx - length / 2,
          top: cy - thickness / 2,
          width: length,
          height: thickness,
          borderColor: color,
          borderTopWidth: thickness,
          borderStyle: dashed ? 'dashed' : 'solid',
          transform: [{ rotate: `${angleRad}rad` }],
        }}
      />
      {label && length >= 115 ? (
        <View
          pointerEvents="none"
          style={[
            styles.edgePill,
            {
              left: cx - 44,
              top: cy - 10,
              backgroundColor: labelBg,
              borderColor: labelBorder,
            },
          ]}>
          <Text numberOfLines={1} style={[styles.edgePillText, { color: labelText }]}>
            {label}
          </Text>
        </View>
      ) : null}
      {arrowDir !== 0 && length > 86 ? (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left:
              (label && length >= 150
                ? arrowDir === 1
                  ? bx - (38 / length) * dx
                  : ax + (38 / length) * dx
                : cx) - 4,
            top:
              (label && length >= 150
                ? arrowDir === 1
                  ? by - (38 / length) * dy
                  : ay + (38 / length) * dy
                : cy) - 4,
            width: 8,
            height: 8,
            borderTopWidth: 2,
            borderRightWidth: 2,
            borderColor: color,
            transform: [{ rotate: `${arrowAngleRad + Math.PI / 4}rad` }],
          }}
        />
      ) : null}
    </>
  );
}

function CanvasNodeItem({
  node,
  person,
  mode,
  isSelf,
  isConnectSource,
  scaleShared,
  onPress,
  onMoveCommit,
  onDragPreview,
}: {
  node: WorkspaceNode;
  person: Person;
  mode: CanvasMode;
  isSelf: boolean;
  isConnectSource: boolean;
  scaleShared: SharedValue<number>;
  onPress: () => void;
  onMoveCommit: (nodeId: string, x: number, y: number) => void;
  onDragPreview: (nodeId: string, x: number, y: number) => void;
}) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const t = Palette[scheme];

  const posX = useSharedValue(node.x);
  const posY = useSharedValue(node.y);
  const startX = useSharedValue(node.x);
  const startY = useSharedValue(node.y);

  useEffect(() => {
    posX.set(node.x);
    posY.set(node.y);
  }, [node.x, node.y, posX, posY]);

  const dragGesture = Gesture.Pan()
    .enabled(mode === 'edit')
    .onStart(() => {
      startX.set(posX.get());
      startY.set(posY.get());
      scheduleOnRN(triggerLightHaptic);
    })
    .onUpdate((e) => {
      const z = Math.max(0.25, scaleShared.get());
      const nx = startX.get() + e.translationX / z;
      const ny = startY.get() + e.translationY / z;
      posX.set(nx);
      posY.set(ny);
      scheduleOnRN(onDragPreview, node.id, nx, ny);
    })
    .onEnd(() => {
      scheduleOnRN(onMoveCommit, node.id, Math.round(posX.get()), Math.round(posY.get()));
    });

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: posX.get() - 56 },
      { translateY: posY.get() - NODE_RADIUS },
    ],
  }));

  return (
    <GestureDetector gesture={dragGesture}>
      <Animated.View style={[styles.nodeWrapper, animatedStyle]}>
        <Pressable onPress={onPress} style={styles.nodePressable}>
          <View
            style={[
              styles.avatarRing,
              {
                borderColor: isConnectSource
                  ? t.accent
                  : mode === 'edit'
                    ? t.warning
                    : isSelf
                      ? t.accent
                      : t.edgeActive,
                backgroundColor: t.surface,
              },
            ]}>
            <PersonAvatar
              name={person.displayName}
              avatarAssetId={person.avatarAssetId}
              size={NODE_RADIUS * 2 - 4}
            />
          </View>
          <Text
            numberOfLines={2}
            style={[
              styles.nodeName,
              {
                color: isSelf ? t.accentText : t.text,
                backgroundColor:
                  scheme === 'dark' ? 'rgba(10,11,20,0.85)' : 'rgba(245,246,250,0.9)',
              },
            ]}>
            {person.displayName}
          </Text>
          {node.groupLabel ? (
            <View style={[styles.clusterBadge, { backgroundColor: t.accentSoft }]}>
              <Text numberOfLines={1} style={[styles.clusterBadgeText, { color: t.accentText }]}>
                {node.groupLabel}
              </Text>
            </View>
          ) : null}
        </Pressable>
      </Animated.View>
    </GestureDetector>
  );
}

export function PeopleCanvas({
  workspaceId = null,
  selfPersonId = null,
  nodes,
  peopleById,
  edges,
  mode,
  connectSourcePersonId,
  selectedEdgePairKey,
  initialViewport,
  focusTarget,
  fitAllNonce = 0,
  resetZoomNonce = 0,
  zoomStepRequest = null,
  onViewportChange,
  onNodeMove,
  onPressNode,
  onPressEdge,
  onTapEmptyWorld,
}: PeopleCanvasProps) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const t = Palette[scheme];

  const [viewportSize, setViewportSize] = useState({ width: 390, height: 640 });
  const viewportMeasuredRef = useRef(false);
  const [dragOverride, setDragOverride] = useState<{
    nodeId: string;
    x: number;
    y: number;
  } | null>(null);

  const tx = useSharedValue(initialViewport.x);
  const ty = useSharedValue(initialViewport.y);
  const scale = useSharedValue(initialViewport.zoom || 1);

  const savedTx = useSharedValue(initialViewport.x);
  const savedTy = useSharedValue(initialViewport.y);
  const savedScale = useSharedValue(initialViewport.zoom || 1);

  const appliedWorkspaceIdRef = useRef<string | null>(null);
  const handledFocusNonceRef = useRef<number>(0);
  const handledFitAllNonceRef = useRef<number>(0);
  const handledResetZoomNonceRef = useRef<number>(0);
  const handledZoomStepNonceRef = useRef<number>(0);
  const latestNodesRef = useRef(nodes);
  const latestOnViewportChangeRef = useRef(onViewportChange);

  useEffect(() => {
    latestNodesRef.current = nodes;
    latestOnViewportChangeRef.current = onViewportChange;
  }, [nodes, onViewportChange]);

  useEffect(() => {
    if (appliedWorkspaceIdRef.current === workspaceId) return;
    appliedWorkspaceIdRef.current = workspaceId;
    const z = initialViewport.zoom || 1;
    tx.set(initialViewport.x);
    ty.set(initialViewport.y);
    scale.set(z);
    savedTx.set(initialViewport.x);
    savedTy.set(initialViewport.y);
    savedScale.set(z);
  }, [workspaceId, initialViewport.x, initialViewport.y, initialViewport.zoom, tx, ty, scale, savedTx, savedTy, savedScale]);

  useEffect(() => {
    if (!focusTarget || focusTarget.nonce === handledFocusNonceRef.current) return;
    handledFocusNonceRef.current = focusTarget.nonce;
    const targetScale = Math.max(scale.get(), 1);
    const nextTx = viewportSize.width / 2 - focusTarget.x * targetScale;
    const nextTy = viewportSize.height / 2 - focusTarget.y * targetScale;
    tx.set(withTiming(nextTx, { duration: 300 }));
    ty.set(withTiming(nextTy, { duration: 300 }));
    scale.set(withTiming(targetScale, { duration: 300 }));
    latestOnViewportChangeRef.current({ x: nextTx, y: nextTy, zoom: targetScale });
  }, [focusTarget, viewportSize.width, viewportSize.height, tx, ty, scale]);

  useEffect(() => {
    if (
      fitAllNonce === 0 ||
      fitAllNonce === handledFitAllNonceRef.current ||
      !viewportMeasuredRef.current
    ) {
      return;
    }
    const currentNodes = latestNodesRef.current;
    if (currentNodes.length === 0) return;
    handledFitAllNonceRef.current = fitAllNonce;

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const n of currentNodes) {
      if (n.x < minX) minX = n.x;
      if (n.x > maxX) maxX = n.x;
      if (n.y < minY) minY = n.y;
      if (n.y > maxY) maxY = n.y;
    }
    const pad = 160;
    const spanX = Math.max(160, maxX - minX + pad);
    const spanY = Math.max(180, maxY - minY + pad);
    const targetScale = Math.max(
      0.35,
      Math.min(1.3, Math.min(viewportSize.width / spanX, viewportSize.height / spanY))
    );
    const midX = (minX + maxX) / 2;
    const midY = (minY + maxY) / 2;
    const nextTx = viewportSize.width / 2 - midX * targetScale;
    const nextTy = viewportSize.height / 2 - midY * targetScale;
    tx.set(withTiming(nextTx, { duration: 320 }));
    ty.set(withTiming(nextTy, { duration: 320 }));
    scale.set(withTiming(targetScale, { duration: 320 }));
    latestOnViewportChangeRef.current({ x: nextTx, y: nextTy, zoom: targetScale });
  }, [fitAllNonce, viewportSize.width, viewportSize.height, tx, ty, scale]);

  useEffect(() => {
    if (
      resetZoomNonce === 0 ||
      resetZoomNonce === handledResetZoomNonceRef.current ||
      !viewportMeasuredRef.current
    ) {
      return;
    }
    handledResetZoomNonceRef.current = resetZoomNonce;

    const currentScale = scale.get();
    const cx = viewportSize.width / 2;
    const cy = viewportSize.height / 2;
    const ratio = 1 / Math.max(0.25, currentScale);
    const nextTx = cx - (cx - tx.get()) * ratio;
    const nextTy = cy - (cy - ty.get()) * ratio;
    tx.set(withTiming(nextTx, { duration: 240 }));
    ty.set(withTiming(nextTy, { duration: 240 }));
    scale.set(withTiming(1, { duration: 240 }));
    latestOnViewportChangeRef.current({ x: nextTx, y: nextTy, zoom: 1 });
  }, [resetZoomNonce, viewportSize.width, viewportSize.height, tx, ty, scale]);

  useEffect(() => {
    if (
      !zoomStepRequest ||
      zoomStepRequest.nonce === 0 ||
      zoomStepRequest.nonce === handledZoomStepNonceRef.current ||
      !viewportMeasuredRef.current
    ) {
      return;
    }
    handledZoomStepNonceRef.current = zoomStepRequest.nonce;
    const currentScale = scale.get();
    const nextScale = Math.min(2.4, Math.max(0.28, currentScale * zoomStepRequest.factor));
    const ratio = nextScale / Math.max(0.25, currentScale);
    const cx = viewportSize.width / 2;
    const cy = viewportSize.height / 2;
    const nextTx = cx - (cx - tx.get()) * ratio;
    const nextTy = cy - (cy - ty.get()) * ratio;
    tx.set(withTiming(nextTx, { duration: 180 }));
    ty.set(withTiming(nextTy, { duration: 180 }));
    scale.set(withTiming(nextScale, { duration: 180 }));
    latestOnViewportChangeRef.current({ x: nextTx, y: nextTy, zoom: nextScale });
  }, [zoomStepRequest, viewportSize.width, viewportSize.height, tx, ty, scale]);

  const nodePosByPersonId = useMemo(() => {
    const map = new Map<string, { x: number; y: number }>();
    for (const n of nodes) {
      if (dragOverride && dragOverride.nodeId === n.id) {
        map.set(n.personId, { x: dragOverride.x, y: dragOverride.y });
      } else {
        map.set(n.personId, { x: n.x, y: n.y });
      }
    }
    return map;
  }, [nodes, dragOverride]);

  const handleWorldTap = (wx: number, wy: number) => {
    // Ignore background edge/canvas taps that land on a node avatar or label
    for (const n of nodes) {
      const pos = nodePosByPersonId.get(n.personId);
      if (!pos) continue;
      if (
        wx >= pos.x - 56 &&
        wx <= pos.x + 56 &&
        wy >= pos.y - NODE_RADIUS &&
        wy <= pos.y + NODE_RADIUS + 42
      ) {
        return;
      }
    }

    let bestEdge: WorkspaceCanvasEdge | null = null;
    let bestDist = 26 / Math.max(0.3, scale.get());

    for (const edge of edges) {
      const a = nodePosByPersonId.get(edge.personAId);
      const b = nodePosByPersonId.get(edge.personBId);
      if (!a || !b) continue;
      const dist = distancePointToSegment(wx, wy, a.x, a.y, b.x, b.y);
      if (dist < bestDist) {
        bestDist = dist;
        bestEdge = edge;
      }
    }
    if (bestEdge) {
      triggerLightHaptic();
      onPressEdge(bestEdge);
      return;
    }
    if (mode === 'edit' && onTapEmptyWorld) {
      onTapEmptyWorld(Math.round(wx), Math.round(wy));
    }
  };

  const panGesture = Gesture.Pan()
    .minPointers(1)
    .maxPointers(2)
    .onStart(() => {
      savedTx.set(tx.get());
      savedTy.set(ty.get());
    })
    .onUpdate((e) => {
      tx.set(savedTx.get() + e.translationX);
      ty.set(savedTy.get() + e.translationY);
    })
    .onEnd(() => {
      scheduleOnRN(onViewportChange, { x: tx.get(), y: ty.get(), zoom: scale.get() });
    });

  const pinchGesture = Gesture.Pinch()
    .onStart(() => {
      savedScale.set(scale.get());
      savedTx.set(tx.get());
      savedTy.set(ty.get());
    })
    .onUpdate((e) => {
      const baseScale = savedScale.get();
      const nextScale = Math.min(2.4, Math.max(0.28, baseScale * e.scale));
      const ratio = nextScale / baseScale;
      tx.set(e.focalX - (e.focalX - savedTx.get()) * ratio);
      ty.set(e.focalY - (e.focalY - savedTy.get()) * ratio);
      scale.set(nextScale);
    })
    .onEnd(() => {
      scheduleOnRN(onViewportChange, { x: tx.get(), y: ty.get(), zoom: scale.get() });
    });

  const tapBackgroundGesture = Gesture.Tap().onEnd((e, success) => {
    if (!success) return;
    const z = scale.get();
    const wx = (e.x - tx.get()) / z;
    const wy = (e.y - ty.get()) / z;
    scheduleOnRN(handleWorldTap, wx, wy);
  });

  const composed = Gesture.Simultaneous(panGesture, pinchGesture, tapBackgroundGesture);

  const worldStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: tx.get() },
      { translateY: ty.get() },
      { scale: scale.get() },
    ],
  }));

  const handleDragPreview = (nodeId: string, x: number, y: number) => {
    setDragOverride({ nodeId, x, y });
  };

  const handleMoveCommit = (nodeId: string, x: number, y: number) => {
    setDragOverride(null);
    onNodeMove(nodeId, x, y);
  };

  return (
    <View
      style={[styles.viewport, { backgroundColor: t.canvasBg }]}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        if (width > 0 && height > 0) {
          viewportMeasuredRef.current = true;
          setViewportSize({ width, height });
        }
      }}>
      <CanvasDotGrid
        width={viewportSize.width}
        height={viewportSize.height}
        tx={tx}
        ty={ty}
        dotColor={t.canvasGrid}
      />
      <GestureDetector gesture={composed}>
        <View style={styles.gestureArea}>
          <Animated.View style={[styles.worldOrigin, worldStyle]}>
            {edges.map((edge) => {
              const a = nodePosByPersonId.get(edge.personAId);
              const b = nodePosByPersonId.get(edge.personBId);
              if (!a || !b) return null;
              const isSelected = selectedEdgePairKey === edge.pairKey;
              const directedRel = edge.relationships.find((r) => r.isDirected);
              const arrowDir: 1 | -1 | 0 = directedRel
                ? directedRel.sourcePersonId === edge.personAId
                  ? 1
                  : -1
                : 0;
              const firstRel = edge.relationships[0];
              const rawLabel = firstRel
                ? firstRel.isDirected
                  ? firstRel.targetRole || firstRel.relationshipType.replace(/_/g, ' ')
                  : firstRel.sourceRole || firstRel.relationshipType.replace(/_/g, ' ')
                : null;
              const formattedLabel = rawLabel
                ? `${rawLabel.charAt(0).toUpperCase()}${rawLabel.slice(1)}${edge.relationships.length > 1 ? ` +${edge.relationships.length - 1}` : ''}`
                : null;
              return (
                <CanvasEdgeLine
                  key={edge.pairKey}
                  ax={a.x}
                  ay={a.y}
                  bx={b.x}
                  by={b.y}
                  color={isSelected ? t.accent : edge.hasActive ? t.edgeActive : t.edgeHistorical}
                  thickness={isSelected ? 3 : edge.relationships.length > 1 ? 2.5 : 1.75}
                  dashed={!edge.hasActive}
                  arrowDir={arrowDir}
                  label={formattedLabel}
                  labelBg={isSelected ? t.accentSoft : t.surface}
                  labelBorder={isSelected ? t.accent : t.border}
                  labelText={isSelected ? t.accentText : t.textSecondary}
                />
              );
            })}

            {nodes.map((node) => {
              const person = peopleById.get(node.personId);
              if (!person) return null;
              return (
                <CanvasNodeItem
                  key={node.id}
                  node={node}
                  person={person}
                  mode={mode}
                  isSelf={selfPersonId === person.id}
                  isConnectSource={connectSourcePersonId === person.id}
                  scaleShared={scale}
                  onPress={() => onPressNode(person, node)}
                  onDragPreview={handleDragPreview}
                  onMoveCommit={handleMoveCommit}
                />
              );
            })}
          </Animated.View>
        </View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  viewport: {
    flex: 1,
    overflow: 'hidden',
  },
  gestureArea: {
    flex: 1,
  },
  worldOrigin: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: 1,
    height: 1,
  },
  nodeWrapper: {
    position: 'absolute',
    width: 112,
    alignItems: 'center',
  },
  nodePressable: {
    alignItems: 'center',
    width: '100%',
  },
  avatarRing: {
    padding: 2.5,
    borderRadius: 999,
    borderWidth: 2,
  },
  edgePill: {
    position: 'absolute',
    width: 88,
    height: 20,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  edgePillText: {
    fontSize: 9.5,
    fontWeight: '600',
  },
  nodeName: {
    marginTop: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  clusterBadge: {
    marginTop: 2,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 999,
    maxWidth: 100,
  },
  clusterBadgeText: {
    fontSize: 10,
    fontWeight: '700',
  },
});

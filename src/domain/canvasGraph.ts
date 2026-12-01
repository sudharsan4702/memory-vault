import type {
  Relationship,
  RelationshipType,
  WorkspaceCanvasEdge,
  WorkspaceNode,
} from './types';

/**
 * Computes bundled visual edges for a workspace canvas from canonical Relationship rows.
 * - Only connects people currently placed on the workspace.
 * - Respects optional workspace relationship type filters and per-workspace hidden overrides.
 * - Bundles multiple concurrent/historical relationships between the same pair into one line.
 */
export function buildWorkspaceCanvasEdges(params: {
  nodes: readonly WorkspaceNode[];
  relationships: readonly Relationship[];
  relationshipFilter?: readonly RelationshipType[] | null;
  hiddenRelationshipIds?: ReadonlySet<string>;
}): WorkspaceCanvasEdge[] {
  const { nodes, relationships, relationshipFilter, hiddenRelationshipIds } = params;
  const visiblePersonIds = new Set(nodes.map((n) => n.personId));
  const filterSet =
    relationshipFilter && relationshipFilter.length > 0
      ? new Set(relationshipFilter)
      : null;

  const bundled = new Map<string, WorkspaceCanvasEdge>();

  for (const rel of relationships) {
    if (rel.sourcePersonId === rel.targetPersonId) continue;
    if (!visiblePersonIds.has(rel.sourcePersonId) || !visiblePersonIds.has(rel.targetPersonId)) {
      continue;
    }
    if (hiddenRelationshipIds?.has(rel.id)) continue;
    if (filterSet && !filterSet.has(rel.relationshipType)) continue;

    const [personAId, personBId] =
      rel.sourcePersonId < rel.targetPersonId
        ? [rel.sourcePersonId, rel.targetPersonId]
        : [rel.targetPersonId, rel.sourcePersonId];
    const pairKey = `${personAId}::${personBId}`;

    const existing = bundled.get(pairKey);
    if (existing) {
      existing.relationships.push(rel);
      if (rel.isCurrent) existing.hasActive = true;
    } else {
      bundled.set(pairKey, {
        pairKey,
        personAId,
        personBId,
        relationships: [rel],
        hasActive: rel.isCurrent,
      });
    }
  }

  return Array.from(bundled.values());
}

/**
 * Formats a human-readable summary for a bundled pair of relationships on the canvas inspector.
 */
export function describeRelationshipBetween(
  rel: Relationship,
  viewerPersonId: string
): string {
  const isSource = rel.sourcePersonId === viewerPersonId;
  if (rel.isDirected) {
    const role = isSource ? rel.sourceRole : rel.targetRole;
    if (role) return role;
  }
  const role = isSource ? rel.sourceRole : rel.targetRole;
  return role ?? rel.relationshipType.replace(/_/g, ' ');
}

/**
 * Returns what the OTHER person is to `selfPersonId` (for display under the other person's name
 * on `selfPersonId`'s profile).
 */
export function describeOtherPersonsRole(
  rel: Relationship,
  selfPersonId: string
): string {
  const selfIsSource = rel.sourcePersonId === selfPersonId;
  const otherRole = selfIsSource ? rel.targetRole : rel.sourceRole;
  return otherRole ?? rel.relationshipType.replace(/_/g, ' ');
}

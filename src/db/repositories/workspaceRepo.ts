import { createId } from '../../domain/ids';
import type { RelationshipType, Workspace, WorkspaceNode } from '../../domain/types';
import type { SqlExecutor } from '../driver';

interface WorkspaceRow {
  id: string;
  name: string;
  description: string | null;
  viewport_x: number;
  viewport_y: number;
  viewport_zoom: number;
  relationship_filter_json: string | null;
  sort_order: number;
  created_at: number;
  updated_at: number;
}

interface WorkspaceNodeRow {
  id: string;
  workspace_id: string;
  person_id: string;
  x: number;
  y: number;
  group_label: string | null;
  created_at: number;
  updated_at: number;
}

function mapWorkspace(row: WorkspaceRow): Workspace {
  let relationshipFilter: RelationshipType[] | null = null;
  if (row.relationship_filter_json) {
    try {
      relationshipFilter = JSON.parse(row.relationship_filter_json) as RelationshipType[];
    } catch {
      relationshipFilter = null;
    }
  }
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    viewportX: row.viewport_x,
    viewportY: row.viewport_y,
    viewportZoom: row.viewport_zoom,
    relationshipFilter,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapWorkspaceNode(row: WorkspaceNodeRow): WorkspaceNode {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    personId: row.person_id,
    x: row.x,
    y: row.y,
    groupLabel: row.group_label,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listWorkspaces(db: SqlExecutor): Promise<Workspace[]> {
  const rows = await db.getAllAsync<WorkspaceRow>(
    `SELECT * FROM workspaces ORDER BY sort_order ASC, created_at ASC`
  );
  return rows.map(mapWorkspace);
}

export async function createWorkspace(
  db: SqlExecutor,
  input: {
    name: string;
    description?: string | null;
    relationshipFilter?: RelationshipType[] | null;
  }
): Promise<Workspace> {
  const name = input.name.trim();
  if (!name) throw new Error('Workspace name cannot be empty');

  const countRow = await db.getFirstAsync<{ max_order: number | null }>(
    `SELECT MAX(sort_order) AS max_order FROM workspaces`
  );
  const sortOrder = (countRow?.max_order ?? -1) + 1;
  const now = Date.now();
  const id = createId();

  await db.runAsync(
    `INSERT INTO workspaces (id, name, description, relationship_filter_json, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    id,
    name,
    input.description ?? null,
    input.relationshipFilter ? JSON.stringify(input.relationshipFilter) : null,
    sortOrder,
    now,
    now
  );

  const row = await db.getFirstAsync<WorkspaceRow>(`SELECT * FROM workspaces WHERE id = ?`, id);
  if (!row) throw new Error('Failed to load created workspace');
  return mapWorkspace(row);
}

export async function updateWorkspace(
  db: SqlExecutor,
  id: string,
  patch: {
    name?: string;
    description?: string | null;
    relationshipFilter?: RelationshipType[] | null;
  }
): Promise<Workspace | null> {
  const existingRow = await db.getFirstAsync<WorkspaceRow>(
    `SELECT * FROM workspaces WHERE id = ?`,
    id
  );
  if (!existingRow) return null;
  const existing = mapWorkspace(existingRow);

  const nextName = patch.name !== undefined ? patch.name.trim() : existing.name;
  if (!nextName) throw new Error('Workspace name cannot be empty');

  const now = Date.now();
  await db.runAsync(
    `UPDATE workspaces
     SET name = ?, description = ?, relationship_filter_json = ?, updated_at = ?
     WHERE id = ?`,
    nextName,
    patch.description !== undefined ? patch.description : existing.description,
    patch.relationshipFilter !== undefined
      ? patch.relationshipFilter
        ? JSON.stringify(patch.relationshipFilter)
        : null
      : existingRow.relationship_filter_json,
    now,
    id
  );

  const updated = await db.getFirstAsync<WorkspaceRow>(`SELECT * FROM workspaces WHERE id = ?`, id);
  return updated ? mapWorkspace(updated) : null;
}

export async function updateWorkspaceViewport(
  db: SqlExecutor,
  workspaceId: string,
  viewport: { x: number; y: number; zoom: number }
): Promise<void> {
  if (
    !Number.isFinite(viewport.x) ||
    !Number.isFinite(viewport.y) ||
    !Number.isFinite(viewport.zoom)
  ) {
    return;
  }
  await db.runAsync(
    `UPDATE workspaces SET viewport_x = ?, viewport_y = ?, viewport_zoom = ?, updated_at = ? WHERE id = ?`,
    viewport.x,
    viewport.y,
    Math.max(0.2, Math.min(3, viewport.zoom)),
    Date.now(),
    workspaceId
  );
}

/**
 * Deleting a workspace removes only its visual layout and node placements,
 * never the canonical Person records.
 */
export async function deleteWorkspace(db: SqlExecutor, workspaceId: string): Promise<void> {
  await db.runAsync(`DELETE FROM workspaces WHERE id = ?`, workspaceId);
}

export async function listWorkspaceNodes(
  db: SqlExecutor,
  workspaceId: string
): Promise<WorkspaceNode[]> {
  const rows = await db.getAllAsync<WorkspaceNodeRow>(
    `SELECT * FROM workspace_nodes WHERE workspace_id = ? ORDER BY created_at ASC`,
    workspaceId
  );
  return rows.map(mapWorkspaceNode);
}

export async function listWorkspacesForPerson(
  db: SqlExecutor,
  personId: string
): Promise<Workspace[]> {
  const rows = await db.getAllAsync<WorkspaceRow>(
    `SELECT w.* FROM workspaces w
     JOIN workspace_nodes wn ON wn.workspace_id = w.id
     WHERE wn.person_id = ?
     ORDER BY w.sort_order ASC`,
    personId
  );
  return rows.map(mapWorkspace);
}

export async function placePersonOnWorkspace(
  db: SqlExecutor,
  input: {
    workspaceId: string;
    personId: string;
    x: number;
    y: number;
    groupLabel?: string | null;
  }
): Promise<WorkspaceNode> {
  const safeX = Number.isFinite(input.x) ? input.x : 180;
  const safeY = Number.isFinite(input.y) ? input.y : 240;
  const now = Date.now();
  const id = createId();

  await db.runAsync(
    `INSERT INTO workspace_nodes (id, workspace_id, person_id, x, y, group_label, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(workspace_id, person_id) DO NOTHING`,
    id,
    input.workspaceId,
    input.personId,
    safeX,
    safeY,
    input.groupLabel?.trim() || null,
    now,
    now
  );

  const row = await db.getFirstAsync<WorkspaceNodeRow>(
    `SELECT * FROM workspace_nodes WHERE workspace_id = ? AND person_id = ?`,
    input.workspaceId,
    input.personId
  );
  if (!row) throw new Error('Failed to load workspace node');
  return mapWorkspaceNode(row);
}

export async function moveWorkspaceNode(
  db: SqlExecutor,
  nodeId: string,
  x: number,
  y: number
): Promise<void> {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  await db.runAsync(
    `UPDATE workspace_nodes SET x = ?, y = ?, updated_at = ? WHERE id = ?`,
    x,
    y,
    Date.now(),
    nodeId
  );
}

export async function updateWorkspaceNodeGroup(
  db: SqlExecutor,
  nodeId: string,
  groupLabel: string | null
): Promise<void> {
  await db.runAsync(
    `UPDATE workspace_nodes SET group_label = ?, updated_at = ? WHERE id = ?`,
    groupLabel?.trim() || null,
    Date.now(),
    nodeId
  );
}

/**
 * Non-destructive removal: removes person from this workspace only.
 * Canonical Person profile and other workspaces remain intact.
 */
export async function removePersonFromWorkspace(
  db: SqlExecutor,
  workspaceId: string,
  personId: string
): Promise<void> {
  await db.runAsync(
    `DELETE FROM workspace_nodes WHERE workspace_id = ? AND person_id = ?`,
    workspaceId,
    personId
  );
}

export async function hideRelationshipInWorkspace(
  db: SqlExecutor,
  workspaceId: string,
  relationshipId: string
): Promise<void> {
  await db.runAsync(
    `INSERT OR IGNORE INTO workspace_hidden_relationships (workspace_id, relationship_id) VALUES (?, ?)`,
    workspaceId,
    relationshipId
  );
}

export async function unhideRelationshipInWorkspace(
  db: SqlExecutor,
  workspaceId: string,
  relationshipId: string
): Promise<void> {
  await db.runAsync(
    `DELETE FROM workspace_hidden_relationships WHERE workspace_id = ? AND relationship_id = ?`,
    workspaceId,
    relationshipId
  );
}

export async function listHiddenRelationshipIds(
  db: SqlExecutor,
  workspaceId: string
): Promise<Set<string>> {
  const rows = await db.getAllAsync<{ relationship_id: string }>(
    `SELECT relationship_id FROM workspace_hidden_relationships WHERE workspace_id = ?`,
    workspaceId
  );
  return new Set(rows.map((r) => r.relationship_id));
}

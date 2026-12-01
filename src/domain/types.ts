/**
 * Canonical domain types for Memory Vault.
 * Pure TypeScript definitions shared across persistence, services, canvas, and UI.
 */

export type Sensitivity = 'standard' | 'restricted';

export type ConfidenceLevel = 'verified' | 'likely' | 'uncertain' | 'disputed';

export type FactType =
  | 'alt_name'
  | 'phone'
  | 'email'
  | 'address'
  | 'dob'
  | 'birthplace'
  | 'gender'
  | 'language'
  | 'occupation'
  | 'education'
  | 'employment'
  | 'important_date'
  | 'id_record'
  | 'bank_account'
  | 'custom';

export interface StructuredField {
  key: string;
  value: string;
}

export interface StructuredFactPayload {
  group?: string;
  presetKey?: string;
  masked?: boolean;
  linkedDocumentId?: string | null;
  fields?: StructuredField[];
}

export type OrganizationType =
  | 'school'
  | 'college'
  | 'company'
  | 'government'
  | 'other';

export type EventType =
  | 'birthday'
  | 'wedding'
  | 'graduation'
  | 'trip'
  | 'gathering'
  | 'career'
  | 'memory'
  | 'other';

export type RelationshipType =
  | 'parent_child'
  | 'sibling'
  | 'spouse'
  | 'friend'
  | 'classmate'
  | 'colleague'
  | 'mentor'
  | 'manager'
  | 'neighbour'
  | 'acquaintance'
  | 'custom';

export type DocumentFileRole =
  | 'original'
  | 'compact_copy'
  | 'revision'
  | 'supplement';

export type CollectionPurposeType =
  | 'application'
  | 'archive'
  | 'admission'
  | 'custom';

export type AssociationSourceType = 'person' | 'document' | 'note' | 'event' | 'saved_item';
export type AssociationTargetType = 'person' | 'event' | 'organization' | 'place';

export type SavedItemKind = 'favorite' | 'link';

export type SearchEntityType =
  | 'person'
  | 'document'
  | 'event'
  | 'organization'
  | 'place'
  | 'collection'
  | 'note'
  | 'saved_item';

export interface Person {
  id: string;
  displayName: string;
  avatarAssetId: string | null;
  summaryNote: string | null;
  sensitivity: Sensitivity;
  createdAt: number;
  updatedAt: number;
}

export interface PersonFact {
  id: string;
  personId: string;
  factType: FactType;
  label: string | null;
  valueText: string;
  valueJson: Record<string, unknown> | null;
  fuzzyDateDisplay: string | null;
  dateMin: number | null;
  dateMax: number | null;
  validFrom: string | null;
  validTo: string | null;
  isCurrent: boolean;
  confidence: ConfidenceLevel;
  sourceNote: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface Organization {
  id: string;
  name: string;
  orgType: OrganizationType | null;
  notes: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface Place {
  id: string;
  name: string;
  addressText: string | null;
  notes: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface EventRecord {
  id: string;
  title: string;
  eventType: EventType | null;
  dateDisplay: string | null;
  dateMin: number | null;
  dateMax: number | null;
  placeId: string | null;
  notes: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface Relationship {
  id: string;
  sourcePersonId: string;
  targetPersonId: string;
  relationshipType: RelationshipType;
  sourceRole: string | null;
  targetRole: string | null;
  isDirected: boolean;
  validFrom: string | null;
  validTo: string | null;
  isCurrent: boolean;
  confidence: ConfidenceLevel;
  sourceNote: string | null;
  notes: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface Workspace {
  id: string;
  name: string;
  description: string | null;
  viewportX: number;
  viewportY: number;
  viewportZoom: number;
  relationshipFilter: RelationshipType[] | null;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
}

export interface WorkspaceNode {
  id: string;
  workspaceId: string;
  personId: string;
  x: number;
  y: number;
  groupLabel: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface PhysicalAsset {
  id: string;
  sha256: string;
  byteSize: number;
  mimeType: string;
  storageRelPath: string;
  createdAt: number;
}

export interface DocumentRecord {
  id: string;
  title: string;
  description: string | null;
  documentDateDisplay: string | null;
  documentDateMin: number | null;
  sensitivity: Sensitivity;
  createdAt: number;
  updatedAt: number;
}

export interface DocumentFile {
  id: string;
  documentId: string;
  assetId: string;
  role: DocumentFileRole;
  label: string | null;
  originalFilename: string;
  sourceNote: string | null;
  isPrimary: boolean;
  addedAt: number;
}

export interface NoteRecord {
  id: string;
  title: string | null;
  body: string;
  createdAt: number;
  updatedAt: number;
}

export interface Category {
  id: string;
  name: string;
  parentId: string | null;
  colorToken: string | null;
}

export interface Tag {
  id: string;
  name: string;
}

export interface Collection {
  id: string;
  name: string;
  description: string | null;
  purposeType: CollectionPurposeType | null;
  createdAt: number;
  updatedAt: number;
}

export interface CollectionItem {
  id: string;
  collectionId: string;
  documentId: string;
  pinnedDocumentFileId: string | null;
  sortOrder: number;
  notes: string | null;
  addedAt: number;
}

export interface Association {
  id: string;
  sourceType: AssociationSourceType;
  sourceId: string;
  targetType: AssociationTargetType;
  targetId: string;
  roleLabel: string | null;
  notes: string | null;
  createdAt: number;
}

export interface TransitiveDocumentLink {
  document: DocumentRecord;
  viaEventId: string;
  viaEventTitle: string;
  viaEventDateDisplay: string | null;
}

export interface SearchResult {
  entityType: SearchEntityType;
  entityId: string;
  title: string;
  subtitle: string | null;
  snippet: string | null;
  rank: number;
}

export interface WorkspaceCanvasEdge {
  /** Stable pair key (minPersonId::maxPersonId) for bundled line rendering. */
  pairKey: string;
  personAId: string;
  personBId: string;
  relationships: Relationship[];
  hasActive: boolean;
}

export interface SavedItem {
  id: string;
  kind: SavedItemKind;
  category: string;
  title: string;
  subtitle: string | null;
  contentText: string | null;
  url: string | null;
  isPinned: boolean;
  createdAt: number;
  updatedAt: number;
}

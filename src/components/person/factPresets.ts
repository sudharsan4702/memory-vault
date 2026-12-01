import type Ionicons from '@expo/vector-icons/Ionicons';
import type { KeyboardTypeOptions } from 'react-native';

import type {
  ConfidenceLevel,
  FactType,
  RelationshipType,
  StructuredFactPayload,
  StructuredField,
} from '@/domain/types';

export type IoniconName = React.ComponentProps<typeof Ionicons>['name'];

export interface FactPreset {
  factType: FactType;
  title: string;
  icon: IoniconName;
  primaryPlaceholder: string;
  keyboardType?: KeyboardTypeOptions;
  multiline?: boolean;
  labelChips?: string[];
  secondaryLabelTitle?: string;
  secondaryLabelPlaceholder?: string;
  showDateField?: boolean;
  datePlaceholder?: string;
  supportsCurrentToggle?: boolean;
}

export const FACT_PRESETS: FactPreset[] = [
  {
    factType: 'phone',
    title: 'Phone',
    icon: 'call-outline',
    primaryPlaceholder: 'Phone number (e.g. +91 98765 43210)',
    keyboardType: 'phone-pad',
    labelChips: ['Mobile', 'Home', 'Work', 'WhatsApp'],
    supportsCurrentToggle: true,
  },
  {
    factType: 'email',
    title: 'Email',
    icon: 'mail-outline',
    primaryPlaceholder: 'Email address',
    keyboardType: 'email-address',
    labelChips: ['Personal', 'Work'],
    supportsCurrentToggle: true,
  },
  {
    factType: 'address',
    title: 'Address',
    icon: 'location-outline',
    primaryPlaceholder: 'Street, city, or area',
    multiline: true,
    labelChips: ['Home', 'Hometown', 'Work'],
    supportsCurrentToggle: true,
  },
  {
    factType: 'dob',
    title: 'Birthday',
    icon: 'gift-outline',
    primaryPlaceholder: 'e.g. 1994-05-14, May 1994, or ~1962',
    showDateField: false,
    supportsCurrentToggle: false,
  },
  {
    factType: 'employment',
    title: 'Work / Job',
    icon: 'briefcase-outline',
    primaryPlaceholder: 'Role or title (e.g. Software Engineer)',
    secondaryLabelTitle: 'Company / Organization',
    secondaryLabelPlaceholder: 'e.g. Acme Corp',
    showDateField: true,
    datePlaceholder: 'Years (e.g. 2021–Present or 2019)',
    supportsCurrentToggle: true,
  },
  {
    factType: 'education',
    title: 'Education',
    icon: 'school-outline',
    primaryPlaceholder: 'Degree or class (e.g. B.E. Computer Science)',
    secondaryLabelTitle: 'School / College',
    secondaryLabelPlaceholder: 'e.g. Anna University',
    showDateField: true,
    datePlaceholder: 'Years (e.g. 2014–2018)',
    supportsCurrentToggle: true,
  },
  {
    factType: 'alt_name',
    title: 'Nickname / AKA',
    icon: 'person-outline',
    primaryPlaceholder: 'Nickname, maiden name, or local name',
    labelChips: ['Nickname', 'Maiden Name', 'Full Name'],
    supportsCurrentToggle: true,
  },
  {
    factType: 'birthplace',
    title: 'Birthplace',
    icon: 'compass-outline',
    primaryPlaceholder: 'City, town, or village',
    supportsCurrentToggle: false,
  },
  {
    factType: 'language',
    title: 'Language',
    icon: 'chatbubble-ellipses-outline',
    primaryPlaceholder: 'e.g. Tamil, English, Hindi',
    supportsCurrentToggle: false,
  },
  {
    factType: 'important_date',
    title: 'Important Date',
    icon: 'calendar-outline',
    primaryPlaceholder: 'Date (e.g. 2020-11-18 or Nov 2020)',
    secondaryLabelTitle: 'What happened?',
    secondaryLabelPlaceholder: 'e.g. Wedding Anniversary, Retirement',
    supportsCurrentToggle: false,
  },
  {
    factType: 'custom',
    title: 'Note / Other',
    icon: 'document-text-outline',
    primaryPlaceholder: 'Write anything you want to remember…',
    multiline: true,
    secondaryLabelTitle: 'Topic (optional)',
    secondaryLabelPlaceholder: 'e.g. Blood Group, Hobbies, Allergy',
    supportsCurrentToggle: true,
  },
];

const EXTRA_PRESETS: FactPreset[] = [
  {
    factType: 'occupation',
    title: 'Profession',
    icon: 'ribbon-outline',
    primaryPlaceholder: 'e.g. Doctor, Teacher, Architect',
    supportsCurrentToggle: true,
  },
  {
    factType: 'id_record',
    title: 'ID / Account',
    icon: 'card-outline',
    primaryPlaceholder: 'Number or ID',
    supportsCurrentToggle: true,
  },
];

export interface StructuredRecordPreset {
  key: string;
  title: string;
  factType: FactType;
  defaultGroup: string;
  icon: IoniconName;
  maskedByDefault: boolean;
  defaultFields: { key: string; placeholder: string; autoCaps?: boolean }[];
}

export const ID_ACCOUNT_PRESETS: StructuredRecordPreset[] = [
  {
    key: 'aadhaar',
    title: 'Aadhaar',
    factType: 'id_record',
    defaultGroup: 'IDs & Accounts',
    icon: 'finger-print-outline',
    maskedByDefault: true,
    defaultFields: [{ key: 'Aadhaar Number', placeholder: 'e.g. 1234 5678 9012' }],
  },
  {
    key: 'pan',
    title: 'PAN Card',
    factType: 'id_record',
    defaultGroup: 'IDs & Accounts',
    icon: 'card-outline',
    maskedByDefault: false,
    defaultFields: [{ key: 'PAN Number', placeholder: 'e.g. ABCDE1234F', autoCaps: true }],
  },
  {
    key: 'bank_account',
    title: 'Bank Account',
    factType: 'bank_account',
    defaultGroup: 'IDs & Accounts',
    icon: 'business-outline',
    maskedByDefault: true,
    defaultFields: [
      { key: 'Account Number', placeholder: 'Account number' },
      { key: 'IFSC Code', placeholder: 'e.g. SBIN0001234', autoCaps: true },
      { key: 'Bank Name', placeholder: 'e.g. SBI, HDFC' },
      { key: 'Branch', placeholder: 'Optional branch' },
    ],
  },
  {
    key: 'upi',
    title: 'UPI ID',
    factType: 'bank_account',
    defaultGroup: 'IDs & Accounts',
    icon: 'flash-outline',
    maskedByDefault: false,
    defaultFields: [{ key: 'UPI ID', placeholder: 'e.g. name@okicici' }],
  },
  {
    key: 'passport',
    title: 'Passport',
    factType: 'id_record',
    defaultGroup: 'IDs & Accounts',
    icon: 'airplane-outline',
    maskedByDefault: true,
    defaultFields: [
      { key: 'Passport Number', placeholder: 'Passport no.', autoCaps: true },
      { key: 'Expiry Date', placeholder: 'e.g. 2032-08-14' },
    ],
  },
  {
    key: 'dl',
    title: 'Driving License',
    factType: 'id_record',
    defaultGroup: 'IDs & Accounts',
    icon: 'car-outline',
    maskedByDefault: false,
    defaultFields: [
      { key: 'License Number', placeholder: 'DL number', autoCaps: true },
      { key: 'Valid Till', placeholder: 'Optional expiry' },
    ],
  },
  {
    key: 'voter_id',
    title: 'Voter ID',
    factType: 'id_record',
    defaultGroup: 'IDs & Accounts',
    icon: 'checkbox-outline',
    maskedByDefault: false,
    defaultFields: [{ key: 'EPIC Number', placeholder: 'Voter ID number', autoCaps: true }],
  },
  {
    key: 'custom_group',
    title: 'Custom Card',
    factType: 'custom',
    defaultGroup: 'IDs & Accounts',
    icon: 'layers-outline',
    maskedByDefault: false,
    defaultFields: [
      { key: 'Field Name', placeholder: 'Value' },
    ],
  },
];

export const SUGGESTED_GROUPS = [
  'IDs & Accounts',
  'Banking',
  'Government IDs',
  'Medical',
  'Vehicle',
  'Education / Roll No',
];

export function parseStructuredPayload(
  valueJson: Record<string, unknown> | null | undefined
): StructuredFactPayload | null {
  if (!valueJson) return null;
  const rawFields = valueJson.fields;
  const fields: StructuredField[] | undefined = Array.isArray(rawFields)
    ? rawFields
        .filter(
          (item): item is { key: string; value: string } =>
            Boolean(item) &&
            typeof item === 'object' &&
            typeof (item as { key?: unknown }).key === 'string' &&
            typeof (item as { value?: unknown }).value === 'string'
        )
        .map((item) => ({ key: item.key, value: item.value }))
    : undefined;

  return {
    group: typeof valueJson.group === 'string' ? valueJson.group : undefined,
    presetKey: typeof valueJson.presetKey === 'string' ? valueJson.presetKey : undefined,
    masked: typeof valueJson.masked === 'boolean' ? valueJson.masked : undefined,
    linkedDocumentId:
      typeof valueJson.linkedDocumentId === 'string' ? valueJson.linkedDocumentId : null,
    fields,
  };
}

export function buildStructuredValueText(fields: StructuredField[]): string {
  const nonEmpty = fields.filter((f) => f.value.trim().length > 0);
  if (nonEmpty.length === 1) {
    return nonEmpty[0].value.trim();
  }
  return nonEmpty.map((f) => `${f.key.trim()}: ${f.value.trim()}`).join(' · ');
}

const PRESET_BY_TYPE = new Map<FactType, FactPreset>(
  [...FACT_PRESETS, ...EXTRA_PRESETS].map((p) => [p.factType, p])
);

export function getFactPreset(factType: FactType): FactPreset {
  return (
    PRESET_BY_TYPE.get(factType) ??
    PRESET_BY_TYPE.get('custom')!
  );
}

export const CONFIDENCE_OPTIONS: {
  value: ConfidenceLevel;
  label: string;
}[] = [
  { value: 'verified', label: 'Sure' },
  { value: 'likely', label: 'Likely' },
  { value: 'uncertain', label: 'Unsure' },
  { value: 'disputed', label: 'Conflicting' },
];

export function formatConfidenceLabel(level: ConfidenceLevel): string {
  return CONFIDENCE_OPTIONS.find((o) => o.value === level)?.label ?? level;
}

export interface RelationshipPreset {
  key: string;
  label: string;
  relationshipType: RelationshipType;
  sourceRole: string;
  targetRole: string;
  isDirected: boolean;
}

/**
 * Plain-English relationship choices.
 * When creating from Person A's profile toward Person B:
 * "Person B is Person A's <label>": e.g. selecting "Parent" means Person B is Parent of Person A.
 */
export const RELATIONSHIP_PRESETS: RelationshipPreset[] = [
  {
    key: 'friend',
    label: 'Friend',
    relationshipType: 'friend',
    sourceRole: 'Friend',
    targetRole: 'Friend',
    isDirected: false,
  },
  {
    key: 'parent',
    label: 'Parent',
    relationshipType: 'parent_child',
    sourceRole: 'Child',
    targetRole: 'Parent',
    isDirected: true,
  },
  {
    key: 'child',
    label: 'Child',
    relationshipType: 'parent_child',
    sourceRole: 'Parent',
    targetRole: 'Child',
    isDirected: true,
  },
  {
    key: 'sibling',
    label: 'Sibling',
    relationshipType: 'sibling',
    sourceRole: 'Sibling',
    targetRole: 'Sibling',
    isDirected: false,
  },
  {
    key: 'spouse',
    label: 'Spouse / Partner',
    relationshipType: 'spouse',
    sourceRole: 'Spouse',
    targetRole: 'Spouse',
    isDirected: false,
  },
  {
    key: 'classmate',
    label: 'Classmate',
    relationshipType: 'classmate',
    sourceRole: 'Classmate',
    targetRole: 'Classmate',
    isDirected: false,
  },
  {
    key: 'colleague',
    label: 'Colleague',
    relationshipType: 'colleague',
    sourceRole: 'Colleague',
    targetRole: 'Colleague',
    isDirected: false,
  },
  {
    key: 'mentor',
    label: 'Mentor / Teacher',
    relationshipType: 'mentor',
    sourceRole: 'Mentee',
    targetRole: 'Mentor',
    isDirected: true,
  },
  {
    key: 'mentee',
    label: 'Student / Mentee',
    relationshipType: 'mentor',
    sourceRole: 'Mentor',
    targetRole: 'Mentee',
    isDirected: true,
  },
  {
    key: 'manager',
    label: 'Manager / Boss',
    relationshipType: 'manager',
    sourceRole: 'Report',
    targetRole: 'Manager',
    isDirected: true,
  },
  {
    key: 'neighbour',
    label: 'Neighbour',
    relationshipType: 'neighbour',
    sourceRole: 'Neighbour',
    targetRole: 'Neighbour',
    isDirected: false,
  },
  {
    key: 'acquaintance',
    label: 'Acquaintance',
    relationshipType: 'acquaintance',
    sourceRole: 'Acquaintance',
    targetRole: 'Acquaintance',
    isDirected: false,
  },
];

export function findPresetForRelationship(
  relationshipType: RelationshipType,
  sourceRole?: string | null,
  targetRole?: string | null,
  flipDirection = false
): RelationshipPreset {
  const sRole = flipDirection ? targetRole : sourceRole;
  const tRole = flipDirection ? sourceRole : targetRole;
  return (
    RELATIONSHIP_PRESETS.find(
      (p) =>
        p.relationshipType === relationshipType &&
        (!p.isDirected ||
          (p.sourceRole.toLowerCase() === (sRole ?? '').toLowerCase() &&
            p.targetRole.toLowerCase() === (tRole ?? '').toLowerCase()))
    ) ??
    RELATIONSHIP_PRESETS.find((p) => p.relationshipType === relationshipType) ??
    RELATIONSHIP_PRESETS[0]
  );
}

import type Ionicons from '@expo/vector-icons/Ionicons';

import type { DocumentFileRole } from '@/domain/types';

export type IoniconName = React.ComponentProps<typeof Ionicons>['name'];

export const FILE_ROLE_OPTIONS: {
  value: DocumentFileRole;
  label: string;
  hint: string;
}[] = [
  { value: 'original', label: 'Original', hint: 'Main full-quality file' },
  { value: 'compact_copy', label: 'Smaller Copy', hint: 'Upload / portal copy' },
  { value: 'revision', label: 'Updated Version', hint: 'Renewed or edited document' },
  { value: 'supplement', label: 'Extra Page / Back', hint: 'Back side or supporting page' },
];

export function formatFileRoleLabel(role: DocumentFileRole): string {
  return FILE_ROLE_OPTIONS.find((r) => r.value === role)?.label ?? role.replace(/_/g, ' ');
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function getMimePresentation(mimeType: string | null): {
  icon: IoniconName;
  typeLabel: string;
} {
  const mime = (mimeType ?? '').toLowerCase();
  if (mime.startsWith('image/')) return { icon: 'image-outline', typeLabel: 'Photo' };
  if (mime === 'application/pdf') return { icon: 'document-text-outline', typeLabel: 'PDF' };
  if (mime.startsWith('video/')) return { icon: 'videocam-outline', typeLabel: 'Video' };
  if (mime.startsWith('audio/')) return { icon: 'musical-notes-outline', typeLabel: 'Audio' };
  if (mime.includes('spreadsheet') || mime.includes('excel') || mime.includes('csv')) {
    return { icon: 'grid-outline', typeLabel: 'Sheet' };
  }
  if (mime.includes('word') || mime.includes('document')) {
    return { icon: 'reader-outline', typeLabel: 'Doc' };
  }
  return { icon: 'document-outline', typeLabel: 'File' };
}

import { Platform, type TextStyle, type ViewStyle } from 'react-native';

export const Palette = {
  light: {
    background: '#F5F6FA',
    surface: '#FFFFFF',
    surfaceMuted: '#ECEEF6',
    border: '#E1E4F0',
    text: '#11121A',
    textSecondary: '#5E637A',
    textMuted: '#9296AD',
    accent: '#635BFF',
    accentSoft: '#EEECFF',
    accentText: '#5046E5',
    onAccent: '#FFFFFF',
    success: '#0D9488',
    successSoft: '#E6F7F5',
    onSuccess: '#FFFFFF',
    warning: '#D97706',
    warningSoft: '#FEF3C7',
    onWarning: '#FFFFFF',
    danger: '#E11D48',
    dangerSoft: '#FFE4E6',
    canvasBg: '#F4F5FA',
    canvasGrid: '#DCDEEC',
    edgeActive: '#7B74D6',
    edgeHistorical: '#C9CDE0',
  },
  dark: {
    background: '#0A0B14',
    surface: '#141625',
    surfaceMuted: '#1D2034',
    border: '#262A42',
    text: '#F5F6FA',
    textSecondary: '#9CA0BA',
    textMuted: '#636884',
    accent: '#7C5CFF',
    accentSoft: '#221E42',
    accentText: '#A78BFA',
    onAccent: '#FFFFFF',
    success: '#34D399',
    successSoft: '#0E332C',
    onSuccess: '#081B15',
    warning: '#FBBF24',
    warningSoft: '#35260C',
    onWarning: '#1F1502',
    danger: '#FB7185',
    dangerSoft: '#3A1421',
    canvasBg: '#090A12',
    canvasGrid: '#1C1F34',
    edgeActive: '#5C54B8',
    edgeHistorical: '#2D314B',
  },
} as const;

export type ThemeTokens = typeof Palette.light | typeof Palette.dark;

export const Colors = {
  light: {
    text: Palette.light.text,
    background: Palette.light.background,
    backgroundElement: Palette.light.surfaceMuted,
    backgroundSelected: Palette.light.accentSoft,
    textSecondary: Palette.light.textSecondary,
  },
  dark: {
    text: Palette.dark.text,
    background: Palette.dark.background,
    backgroundElement: Palette.dark.surfaceMuted,
    backgroundSelected: Palette.dark.accentSoft,
    textSecondary: Palette.dark.textSecondary,
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export const Fonts = Platform.select({
  ios: {
    sans: 'system-ui',
    serif: 'ui-serif',
    rounded: 'ui-rounded',
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
});

export const TabularNums: TextStyle = {
  fontVariant: ['tabular-nums'],
};

export const CardShadow: ViewStyle = Platform.select({
  ios: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 3,
  },
  android: {
    elevation: 0,
  },
  default: {},
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;

const AVATAR_TONES = [
  '#2452B8',
  '#0D7A56',
  '#6D3FB8',
  '#B45309',
  '#B83260',
  '#1F7A8C',
  '#434190',
  '#9B2C2C',
];

export function getMonogramTone(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length];
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

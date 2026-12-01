import Ionicons from '@expo/vector-icons/Ionicons';

import type { SavedItemKind } from '@/domain/types';

export function getSavedCategoryIcon(
  category: string,
  kind?: SavedItemKind
): keyof typeof Ionicons.glyphMap {
  const cat = category.toLowerCase();
  if (cat.includes('movie') || cat.includes('film') || cat.includes('video')) {
    return kind === 'link' ? 'play-circle-outline' : 'film-outline';
  }
  if (cat.includes('quote')) return 'chatbox-ellipses-outline';
  if (cat.includes('book')) return 'book-outline';
  if (cat.includes('music') || cat.includes('song')) return 'musical-notes-outline';
  if (cat.includes('food') || cat.includes('place') || cat.includes('restaurant')) {
    return 'restaurant-outline';
  }
  if (cat.includes('portal') || cat.includes('tool') || cat.includes('website')) {
    return 'globe-outline';
  }
  return kind === 'link' ? 'link-outline' : 'star-outline';
}

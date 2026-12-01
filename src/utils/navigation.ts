import { router, type Href } from 'expo-router';

/** Returns to previous screen safely, falling back to tabs root when there is no back stack. */
export function goBackSafely(): void {
  if (router.canGoBack()) {
    router.back();
  } else {
    router.replace('/(tabs)');
  }
}

/**
 * Navigates to a tab route cleanly, dismissing any stacked detail screens first so
 * switching tabs from deep links never leaves orphaned screens in the back stack.
 */
export function navigateToTab(href: Href): void {
  if (router.canDismiss()) {
    router.dismissAll();
  }
  router.navigate(href);
}

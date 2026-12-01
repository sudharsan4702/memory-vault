import { useEffect, useState } from 'react';

/**
 * Returns a debounced copy of `value`. Empty strings resolve immediately so clearing search
 * resets results without waiting for the debounce timer.
 */
export function useDebouncedValue<T>(value: T, delayMs = 180): T {
  const [debounced, setDebounced] = useState(value);
  const isClearedString = typeof value === 'string' && value === '';

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebounced(value);
    }, isClearedString ? 0 : delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs, isClearedString]);

  return isClearedString ? value : debounced;
}

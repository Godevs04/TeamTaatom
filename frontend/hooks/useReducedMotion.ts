import { useEffect, useState } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    let mounted = true;
    let changed = false;

    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.matchMedia) {
      const media = window.matchMedia('(prefers-reduced-motion: reduce)');
      setReduced(media.matches);
      const onChange = (event: MediaQueryListEvent) => setReduced(event.matches);
      if (media.addEventListener) {
        media.addEventListener('change', onChange);
        return () => media.removeEventListener('change', onChange);
      }
      return;
    }

    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', (enabled) => {
      changed = true;
      if (mounted) setReduced(enabled);
    });
    Promise.resolve(AccessibilityInfo.isReduceMotionEnabled?.())
      .then((enabled) => {
        if (mounted && !changed && typeof enabled === 'boolean') setReduced(enabled);
      })
      .catch(() => undefined);

    return () => {
      mounted = false;
      subscription?.remove();
    };
  }, []);

  return reduced;
}

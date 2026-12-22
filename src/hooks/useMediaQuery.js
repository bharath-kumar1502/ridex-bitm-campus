import { useEffect, useState } from 'react';

/**
 * Subscribe to a CSS media query reactively.
 * Use strictly where structural layout differs between breakpoints (e.g., nav or sheet vs side panel).
 */
export function useMediaQuery(query) {
  const [matches, setMatches] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia(query).matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mql = window.matchMedia(query);
    const onChange = (e) => setMatches(e.matches);
    setMatches(mql.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, [query]);

  return matches;
}

/**
 * Desktop layout breakpoint (>= 1024px, matching `lg` token).
 */
export function useIsDesktop() {
  return useMediaQuery('(min-width: 1024px)');
}

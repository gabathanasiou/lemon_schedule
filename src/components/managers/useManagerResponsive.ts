import { useEffect, useState } from 'react';
import { useCurrentWindow } from '../../lib/popoutTarget';

/** At or below this viewport width the manager sidebar collapses into a drawer
 *  and secondary toolbar actions move behind More (roadmap 434). */
export const MANAGER_NARROW_QUERY = '(max-width: 640px)';

export function useMediaQuery(query: string): boolean {
  const win = useCurrentWindow();
  const [matches, setMatches] = useState(() => win.matchMedia(query).matches);
  useEffect(() => {
    const mql = win.matchMedia(query);
    const update = () => setMatches(mql.matches);
    update();
    mql.addEventListener('change', update);
    return () => mql.removeEventListener('change', update);
  }, [query, win]);
  return matches;
}

export function useNarrowManager(): boolean {
  return useMediaQuery(MANAGER_NARROW_QUERY);
}

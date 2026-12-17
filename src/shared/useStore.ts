import { useEffect, useState } from 'react';
import { onStoreChange, readStore } from './messages';
import type { Prefs, Store } from './types';

/** The live contents of storage, or null until loaded. */
export function useStore(): Store | null {
  const [store, setStore] = useState<Store | null>(null);
  useEffect(() => {
    let live = true;
    void readStore().then((s) => { if (live) setStore(s); });
    const off = onStoreChange(setStore);
    return () => { live = false; off(); };
  }, []);
  return store;
}

export function useDark(theme: Prefs['theme'] | undefined): boolean {
  const [system, setSystem] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches);
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const update = () => setSystem(mq.matches);
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  return theme === 'dark' || (theme !== 'light' && system);
}

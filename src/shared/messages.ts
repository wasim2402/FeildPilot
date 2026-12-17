import { parseStore, STORAGE_KEY } from './memory';
import type { CapturedField, FieldRecord, MergeResult, Prefs, SiteConfig, Store } from './types';

/** Every write goes through the service worker, which applies them one at a time. */
export type Request =
  | { type: 'remember'; fields: CapturedField[] }
  | { type: 'openSettings'; siteKey?: string }
  | { type: 'setPrefs'; prefs: Partial<Prefs> }
  | { type: 'isEnabled' }
  | { type: 'saveFields'; siteKey: string; fields: FieldRecord[] }
  | { type: 'deleteField'; siteKey: string; id: string }
  | { type: 'setConfig'; siteKey: string; config: SiteConfig }
  | { type: 'clearAll' }
  | { type: 'import'; data: unknown };

export interface Responses {
  remember: MergeResult; openSettings: null; setPrefs: null; isEnabled: boolean; saveFields: null;
  deleteField: null; setConfig: null; clearAll: null; import: { count: number };
}

/** Service worker → tabs: site permissions changed, so re-check whether this site is still enabled. */
export interface PermissionsChanged { type: 'permissionsChanged' }

export async function send<T extends Request>(req: T): Promise<Responses[T['type']]> {
  const res = (await chrome.runtime.sendMessage(req)) as { ok: true; data: Responses[T['type']] } | { ok: false; error: string } | undefined;
  if (!res) throw new Error('FieldPilot did not respond. Refresh the page and try again.');
  if (!res.ok) throw new Error(res.error);
  return res.data;
}

export async function readStore(): Promise<Store> {
  return parseStore((await chrome.storage.local.get(STORAGE_KEY))[STORAGE_KEY]);
}

export function onStoreChange(cb: (s: Store) => void): () => void {
  const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === 'local' && changes[STORAGE_KEY]) cb(parseStore(changes[STORAGE_KEY].newValue));
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}

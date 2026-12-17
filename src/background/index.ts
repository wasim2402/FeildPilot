import { mergeCaptured, mergeStores, parseStore, STORAGE_KEY } from '../shared/memory';
import { readStore, type Request } from '../shared/messages';
import type { SiteMemory, Store } from '../shared/types';

const SCRIPT_ID = 'fieldpilot-content';

/* ---- Site activation. Chrome's granted host permissions are the single source of truth. ---- */

async function grantedOrigins(): Promise<string[]> {
  const { origins = [] } = await chrome.permissions.getAll();
  return origins.filter((o) => /^(?:https?|\*):\/\//.test(o));
}

async function syncContentScripts(): Promise<void> {
  const matches = await grantedOrigins();
  const registered = await chrome.scripting.getRegisteredContentScripts({ ids: [SCRIPT_ID] });
  if (!matches.length) {
    if (registered.length) await chrome.scripting.unregisterContentScripts({ ids: [SCRIPT_ID] });
    return;
  }
  const script: chrome.scripting.RegisteredContentScript = { id: SCRIPT_ID, matches, js: ['content.js'], runAt: 'document_idle', persistAcrossSessions: true };
  if (registered.length) await chrome.scripting.updateContentScripts([script]);
  else await chrome.scripting.registerContentScripts([script]);
}

async function injectInto(origins: string[]): Promise<void> {
  if (!origins.length) return;
  for (const tab of await chrome.tabs.query({ url: origins })) {
    if (tab.id !== undefined) await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] }).catch(() => undefined);
  }
}

// Registration calls must not overlap, or two of them can both try to register the same id.
let syncing: Promise<unknown> = Promise.resolve();
function sync(originsToInject?: () => Promise<string[]>): void {
  syncing = syncing
    .then(syncContentScripts)
    .then(async () => { if (originsToInject) await injectInto(await originsToInject()); })
    .catch((e) => console.error('FieldPilot: site sync failed', e));
}

chrome.runtime.onInstalled.addListener(() => sync(grantedOrigins));
chrome.runtime.onStartup.addListener(() => sync());
chrome.permissions.onAdded.addListener((p) => sync(async () => p.origins ?? []));
chrome.permissions.onRemoved.addListener(() => {
  sync();
  void chrome.tabs.query({}).then((tabs) => {
    for (const t of tabs) if (t.id !== undefined) chrome.tabs.sendMessage(t.id, { type: 'permissionsChanged' }).catch(() => undefined);
  });
});

/* ---- Storage writes, serialized so two tabs cannot overwrite each other. ---- */

let queue: Promise<unknown> = Promise.resolve();
function update<T>(fn: (s: Store) => { store: Store; data: T }): Promise<T> {
  const run = queue.then(async () => {
    const { store, data } = fn(await readStore());
    await chrome.storage.local.set({ [STORAGE_KEY]: store });
    return data;
  });
  queue = run.catch(() => undefined);
  return run;
}

const updateSite = (key: string, fn: (site: SiteMemory) => SiteMemory) =>
  update((s) => ({ store: { ...s, sites: { ...s.sites, [key]: fn(s.sites[key] ?? { siteKey: key, fields: [] }) } }, data: null }));

async function handle(req: Request, sender: chrome.runtime.MessageSender): Promise<unknown> {
  // The site identity comes from Chrome, never from the message.
  const url = sender.url ? new URL(sender.url) : null;
  const origin = url?.origin ?? '';
  const fromExtensionPage = !!sender.url?.startsWith(chrome.runtime.getURL(''));

  switch (req.type) {
    case 'remember':
      return update((s) => {
        const { site, result } = mergeCaptured(s.sites[origin] ?? { siteKey: origin, fields: [] }, req.fields);
        return { store: { ...s, sites: { ...s.sites, [origin]: site } }, data: result };
      });
    case 'openSettings': {
      const site = fromExtensionPage ? req.siteKey : origin;
      await chrome.tabs.create({ url: chrome.runtime.getURL(`settings/index.html${site ? `?site=${encodeURIComponent(site)}` : ''}`) });
      return null;
    }
    case 'setPrefs':
      return update((s) => ({ store: { ...s, prefs: { ...s.prefs, ...req.prefs } }, data: null }));
    case 'isEnabled':
      return chrome.permissions.contains({ origins: [`${url?.protocol}//${url?.hostname}/*`] });
  }

  if (!fromExtensionPage) throw new Error('Not allowed from a web page.');
  switch (req.type) {
    case 'saveFields': {
      const edits = new Map(req.fields.map((f) => [f.id, f]));
      return updateSite(req.siteKey, (site) => ({
        ...site,
        fields: site.fields.map((f) => {
          const e = edits.get(f.id);
          return e ? { ...f, value: e.value, displayValue: e.displayValue, aliases: e.aliases, updatedAt: Date.now() } : f;
        }),
      }));
    }
    case 'deleteField':
      return updateSite(req.siteKey, (site) => ({ ...site, fields: site.fields.filter((f) => f.id !== req.id) }));
    case 'setConfig':
      return updateSite(req.siteKey, (site) => ({ ...site, config: req.config }));
    case 'clearAll':
      return update((s) => ({ store: { ...s, sites: {} }, data: null }));
    case 'import': {
      const incoming = parseStore(req.data);
      if (!Object.values(incoming.sites).some((s) => s.fields.length)) throw new Error('No remembered questions were found in this file.');
      return update((s) => { const { store, count } = mergeStores(s, incoming); return { store, data: { count } }; });
    }
  }
}

chrome.runtime.onMessage.addListener((req: Request, sender, respond) => {
  if (sender.id !== chrome.runtime.id) return undefined;
  handle(req, sender).then(
    (data) => respond({ ok: true, data }),
    (e: unknown) => respond({ ok: false, error: e instanceof Error ? e.message : String(e) }),
  );
  return true;
});

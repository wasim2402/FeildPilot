import { normalizeQuestion } from './normalize';
import type { CapturedField, FieldRecord, FieldType, MergeResult, Prefs, SiteConfig, SiteMemory, Store } from './types';

export const STORAGE_KEY = 'fieldpilot';
export const SCHEMA_VERSION = 2;
export const DEFAULT_PREFS: Prefs = { theme: 'system', overwrite: false };

const TYPES: FieldType[] = ['text', 'number', 'textarea', 'email', 'tel', 'url', 'date', 'datetime-local', 'time', 'month', 'week', 'select', 'multiselect', 'combobox', 'checkbox', 'radio'];
const CONFIG_KEYS = ['dropdownSelector', 'optionSelector', 'questionSelector', 'ignoreSelector'] as const;

export const emptyStore = (): Store => ({ schemaVersion: SCHEMA_VERSION, sites: {}, prefs: { ...DEFAULT_PREFS } });
// Not crypto.randomUUID: that is unavailable on plain-http pages.
export const newId = (): string => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

function parseRecord(raw: unknown, siteKey: string): FieldRecord | null {
  if (!isObject(raw)) return null;
  const question = str(raw.question)?.trim();
  const value = typeof raw.value === 'number' || typeof raw.value === 'boolean' ? String(raw.value) : str(raw.value);
  const type = raw.type as FieldType;
  if (!question || value === undefined || !TYPES.includes(type) || !normalizeQuestion(question)) return null;
  const options = Array.isArray(raw.options)
    ? raw.options.filter(isObject).map((o) => ({ value: str(o.value) ?? '', label: str(o.label) ?? '' }))
    : undefined;
  const aliases = Array.isArray(raw.aliases) ? raw.aliases.filter((a): a is string => typeof a === 'string' && !!a.trim()) : undefined;
  const section = str(raw.section);
  return {
    id: str(raw.id) || newId(), siteKey, question, normalizedQuestion: normalizeQuestion(question), type, value,
    displayValue: str(raw.displayValue) ?? value,
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : Date.now(),
    ...(section ? { section } : {}),
    ...(raw.scoped === true ? { scoped: true } : {}),
    ...(options?.length ? { options } : {}),
    ...(aliases?.length ? { aliases } : {}),
  };
}

function parseConfig(raw: unknown): SiteConfig | undefined {
  if (!isObject(raw)) return undefined;
  const out: SiteConfig = {};
  for (const k of CONFIG_KEYS) {
    const v = str(raw[k])?.trim();
    if (v) out[k] = v;
  }
  return Object.keys(out).length ? out : undefined;
}

function parseSite(raw: unknown, siteKey: string): SiteMemory | null {
  if (!isObject(raw) || !Array.isArray(raw.fields)) return null;
  const config = parseConfig(raw.config);
  const fields = raw.fields.map((f) => parseRecord(f, siteKey)).filter((f): f is FieldRecord => !!f);
  return { siteKey, fields, ...(config ? { config } : {}) };
}

/** MIGRATIONS[n] turns a version-n document into version n+1. */
const MIGRATIONS: Record<number, (d: Record<string, unknown>) => Record<string, unknown>> = {
  // v0: an unversioned single-site document, { siteKey, fields }.
  0: (d) => ({ schemaVersion: 1, sites: typeof d.siteKey === 'string' ? { [d.siteKey]: d } : d.sites, prefs: d.prefs }),
  // v1 saved overwrite=true for everyone, chosen or not. Keeping existing answers is the safer default.
  1: (d) => ({ ...d, schemaVersion: 2, prefs: isObject(d.prefs) ? { ...d.prefs, overwrite: false } : undefined }),
};

/** Turns whatever is in storage (or a backup file) into a valid current Store. Throws on newer versions. */
export function parseStore(raw: unknown): Store {
  if (raw === undefined || raw === null) return emptyStore();
  if (!isObject(raw)) throw new Error('This is not a FieldPilot backup.');
  let doc = raw;
  let version = typeof doc.schemaVersion === 'number' ? doc.schemaVersion : 0;
  if (version > SCHEMA_VERSION) throw new Error('This data was created by a newer version of FieldPilot.');
  while (version < SCHEMA_VERSION) doc = MIGRATIONS[version++](doc);
  const store = emptyStore();
  if (isObject(doc.sites)) {
    for (const [key, value] of Object.entries(doc.sites)) {
      const site = parseSite(value, key);
      if (site) store.sites[key] = site;
    }
  }
  if (isObject(doc.prefs)) {
    const p = doc.prefs;
    if (p.theme === 'light' || p.theme === 'dark') store.prefs.theme = p.theme;
    if (p.overwrite === true) store.prefs.overwrite = true;
    if (isObject(p.toolbar) && typeof p.toolbar.x === 'number' && typeof p.toolbar.y === 'number') store.prefs.toolbar = { x: p.toolbar.x, y: p.toolbar.y };
  }
  return store;
}

const sameIdentity = (r: FieldRecord, norm: string, section: string, scoped: boolean) =>
  r.normalizedQuestion === norm && !!r.scoped === scoped && (!scoped || normalizeQuestion(r.section ?? '') === section);

/** The record a captured field should update, if this question is already known. */
export function findExisting(records: FieldRecord[], c: CapturedField): FieldRecord | undefined {
  const norm = normalizeQuestion(c.question);
  const scoped = records.find((r) => sameIdentity(r, norm, normalizeQuestion(c.section ?? ''), true));
  if (scoped || c.scoped) return scoped;
  return records.find((r) => sameIdentity(r, norm, '', false))
    ?? records.find((r) => !r.scoped && r.aliases?.some((a) => normalizeQuestion(a) === norm));
}

/** Merges a page into memory. Never deletes, and never lets an untouched page default replace an answer. */
export function mergeCaptured(site: SiteMemory, captured: CapturedField[], now = Date.now()): { site: SiteMemory; result: MergeResult } {
  const fields = [...site.fields];
  const result: MergeResult = { added: [], updated: [], unchanged: [], kept: [] };
  for (const { isDefault, ...c } of captured) {
    const existing = findExisting(fields, c);
    if (!existing) {
      fields.push({ ...c, id: newId(), siteKey: site.siteKey, normalizedQuestion: normalizeQuestion(c.question), updatedAt: now });
      result.added.push(c.question);
    } else if (existing.displayValue === c.displayValue) {
      result.unchanged.push(c.question);
    } else if (isDefault) {
      result.kept.push(c.question);
    } else {
      fields[fields.indexOf(existing)] = { ...existing, type: c.type, value: c.value, displayValue: c.displayValue, options: c.options, updatedAt: now };
      result.updated.push(c.question);
    }
  }
  return { site: { ...site, fields }, result };
}

/** Imports a backup: matching questions take the backup's answer, everything else is kept. */
export function mergeStores(current: Store, incoming: Store): { store: Store; count: number } {
  const store: Store = { ...current, sites: { ...current.sites } };
  let count = 0;
  for (const [key, site] of Object.entries(incoming.sites)) {
    const fields = [...(store.sites[key]?.fields ?? [])];
    for (const r of site.fields) {
      count++;
      const i = fields.findIndex((f) => sameIdentity(f, r.normalizedQuestion, normalizeQuestion(r.section ?? ''), !!r.scoped));
      if (i >= 0) fields[i] = { ...r, id: fields[i].id };
      else fields.push(fields.some((f) => f.id === r.id) ? { ...r, id: newId() } : r);
    }
    const config = site.config ?? store.sites[key]?.config;
    store.sites[key] = { siteKey: key, fields, ...(config ? { config } : {}) };
  }
  return { store, count };
}

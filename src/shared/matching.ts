import { looseKey, normalizeQuestion } from './normalize';
import type { FieldRecord, FieldType } from './types';

export interface MatchableField {
  question: string;
  section?: string;
  type: FieldType;
  /** The section is part of the question, so answers from other sections never apply. */
  strict?: boolean;
}

export type MatchResult =
  | { status: 'match'; record: FieldRecord }
  | { status: 'ambiguous'; reason: string }
  | { status: 'incompatible'; reason: string }
  | { status: 'none' };

const CHOICE = new Set<FieldType>(['select', 'combobox', 'radio']);
const TEXTUAL = new Set<FieldType>(['text', 'number', 'textarea', 'email', 'tel', 'url']);

/** Whether an answer saved from one control type can safely go into another. */
export function isCompatible(record: FieldRecord, target: FieldType): boolean {
  const from = record.type;
  if (from === target || (CHOICE.has(from) && CHOICE.has(target))) return true;
  if ((TEXTUAL.has(from) || CHOICE.has(from)) && TEXTUAL.has(target)) {
    const text = CHOICE.has(from) ? record.displayValue : record.value;
    return target !== 'number' || /^-?\d+(?:\.\d+)?$/.test(text.trim());
  }
  return TEXTUAL.has(from) && CHOICE.has(target); // the option lookup decides at fill time
}

/**
 * Matches every field on a page against memory by question text, never by position.
 * Anything that could plausibly mean two different answers is reported as ambiguous.
 */
export function matchFields(fields: MatchableField[], records: FieldRecord[]): MatchResult[] {
  const exact = new Map<string, FieldRecord[]>();
  const alias = new Map<string, FieldRecord[]>();
  const loose = new Map<string, FieldRecord[]>();
  const add = (m: Map<string, FieldRecord[]>, k: string, r: FieldRecord) => {
    if (!k) return;
    const list = m.get(k);
    if (!list) m.set(k, [r]);
    else if (!list.includes(r)) list.push(r);
  };
  for (const r of records) {
    add(exact, r.normalizedQuestion, r);
    for (const a of r.aliases ?? []) add(alias, normalizeQuestion(a), r);
    add(loose, looseKey(r.normalizedQuestion), r);
  }

  const norms = fields.map((f) => normalizeQuestion(f.question));
  const sections = fields.map((f) => normalizeQuestion(f.section ?? ''));
  const count = <T,>(list: T[], v: T) => list.filter((x) => x === v).length;
  const scopedKeys = norms.map((n, i) => `${n}|${sections[i]}`);
  const levels: number[] = [];

  const results = fields.map((field, i): MatchResult => {
    const norm = norms[i];
    levels[i] = 0;
    if (!norm) return { status: 'none' };
    let candidates: FieldRecord[] = [];
    for (const [level, found] of [[3, exact.get(norm)], [2, alias.get(norm)], [1, loose.get(looseKey(norm))]] as const) {
      if (found?.length) { candidates = found; levels[i] = level; break; }
    }
    if (field.strict) candidates = candidates.filter((r) => r.scoped && normalizeQuestion(r.section ?? '') === sections[i]);
    if (!candidates.length) return { status: 'none' };

    const sameSection = sections[i] ? candidates.filter((r) => normalizeQuestion(r.section ?? '') === sections[i]) : [];
    let record: FieldRecord | undefined;
    if (sameSection.length === 1 && count(scopedKeys, scopedKeys[i]) === 1) record = sameSection[0];
    else if (count(norms, norm) > 1) return { status: 'ambiguous', reason: 'This question appears more than once on the page' };
    else {
      const general = candidates.filter((r) => !r.scoped);
      if (general.length && general.every((r) => r.displayValue === general[0].displayValue)) record = general[0];
    }
    if (!record) return { status: 'ambiguous', reason: candidates.some((r) => !r.scoped) ? 'Several saved answers fit this question' : 'The saved answer is for this question under a different heading' };
    if (!isCompatible(record, field.type)) return { status: 'incompatible', reason: `Saved as ${record.type}, but this field is ${field.type}` };
    return { status: 'match', record };
  });

  // One saved answer claimed by differently worded questions: trust only the closest wording.
  const best = new Map<string, number>();
  const claims = new Map<string, number>();
  results.forEach((r, i) => { if (r.status === 'match') best.set(r.record.id, Math.max(best.get(r.record.id) ?? 0, levels[i])); });
  results.forEach((r, i) => { if (r.status === 'match' && levels[i] === best.get(r.record.id)) claims.set(r.record.id, (claims.get(r.record.id) ?? 0) + 1); });
  return results.map((r, i) => {
    if (r.status !== 'match') return r;
    const outranked = levels[i] < best.get(r.record.id)!;
    const contested = levels[i] < 3 && claims.get(r.record.id)! > 1;
    return outranked || contested ? { status: 'ambiguous', reason: 'More than one question here could use the same saved answer' } : r;
  });
}

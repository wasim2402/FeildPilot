import { describe, expect, it } from 'vitest';
import { matchFields } from '../../src/shared/matching';
import { emptyStore, mergeCaptured, mergeStores, parseStore } from '../../src/shared/memory';
import { isPlaceholderText, looseKey, normalizeQuestion } from '../../src/shared/normalize';
import { isSensitive } from '../../src/shared/sensitive';
import type { CapturedField, FieldRecord, FieldType } from '../../src/shared/types';

const record = (question: string, value = 'x', extra: Partial<FieldRecord> = {}): FieldRecord => ({
  id: question + (extra.section ?? ''), siteKey: 's', question, normalizedQuestion: normalizeQuestion(question), type: 'text', value, displayValue: value, updatedAt: 0, ...extra,
});
const field = (question: string, type: FieldType = 'text', section?: string) => ({ question, type, section });
const captured = (question: string, value: string, extra: Partial<CapturedField> = {}): CapturedField => ({ question, type: 'text', value, displayValue: value, ...extra });
const statuses = (fields: ReturnType<typeof field>[], records: FieldRecord[]) => matchFields(fields, records).map((m) => (m.status === 'match' ? m.record.value : m.status));

describe('normalizeQuestion', () => {
  it.each([
    ['1. Village Name *', 'village name'], ['Q3) Village   name:', 'village name'], ['(a) Village name (required)', 'village name'],
    ['No. of households', 'number of households'], ['Mobile No.', 'mobile number'], ['% of area', 'percent of area'],
    ['गाँव का नाम *', 'गाँव का नाम'], ['5 years and above', '5 years and above'], ['Distance (2.5 km)', 'distance 2.5 km'],
  ])('%s', (raw, want) => expect(normalizeQuestion(raw)).toBe(want));

  it('keeps questions with different meanings apart', () => {
    for (const [a, b] of [['Age < 5', 'Age > 5'], ['Area (acres)', 'Area (hectares)'], ['1.5 km', '15 km'], ['Toilets available', 'Toilets not available']]) expect(normalizeQuestion(a)).not.toBe(normalizeQuestion(b));
    expect(looseKey('distance from a to b')).not.toBe(looseKey('distance from b to a'));
  });
});

describe('isPlaceholderText', () => {
  it.each(['', '-- Select --', 'Select', 'Choose…', 'Please select an option', '--Select District--', 'चुनें'])('%s is a placeholder', (s) => expect(isPlaceholderText(s)).toBe(true));
  it.each(['Yes', 'None', '0', 'Selected households only'])('%s is an answer', (s) => expect(isPlaceholderText(s)).toBe(false));
});

describe('isSensitive', () => {
  const s = (question: string, name = '') => isSensitive({ question, name, freeText: true });
  it.each(['Password', 'Enter OTP', 'PIN', 'Aadhaar Number', 'Aadhar No.', 'Bank Account Number', 'IFSC Code', 'CVV', 'Username', 'Captcha'])('%s is private', (q) => expect(s(q)).toBe(true));
  it.each(['PIN Code', 'Number of households with Aadhaar', 'Village name', 'Passengers per day', 'Spinning units', 'Total bank account number holders'])('%s is fine', (q) => expect(s(q)).toBe(false));
  it('looks at the field name, and allows yes/no answers about private topics', () => {
    expect(s('Code', 'txtUserPassword')).toBe(true);
    expect(isSensitive({ question: 'Aadhaar', freeText: false })).toBe(false);
    expect(isSensitive({ question: 'Ward', autocomplete: 'new-password', freeText: true })).toBe(false);
    expect(isSensitive({ question: 'x', inputType: 'password', freeText: true })).toBe(true);
  });
});

describe('matchFields', () => {
  it('ignores order and harmless wording, but never similar-looking questions', () => {
    const memory = [record('Village name', 'V'), record('Number of male members', 'M')];
    expect(statuses([field('Number of female members'), field('Number of male members'), field('Name of the village')], memory)).toEqual(['none', 'M', 'V']);
  });
  it('skips a repeated question unless its section settles it', () => {
    const memory = [record('Name', 'H', { section: 'Head', scoped: true }), record('Name', 'S', { section: 'Spouse', scoped: true })];
    expect(statuses([field('Name', 'text', 'Spouse'), field('Name', 'text', 'Head')], memory)).toEqual(['S', 'H']);
    expect(statuses([field('Name'), field('Name')], [record('Name', 'A')])).toEqual(['ambiguous', 'ambiguous']);
    expect(statuses([field('Name', 'text', 'Child')], memory)).toEqual(['ambiguous']);
  });
  it('prefers the exact wording when two questions want one answer', () => {
    expect(statuses([field('Name of village'), field('Village name')], [record('Village name', 'V')])).toEqual(['ambiguous', 'V']);
  });
  it('never uses a strict section\'s answer elsewhere', () => {
    const memory = [record('Number eligible', '2', { section: '1.1 – Toilets', scoped: true })];
    const at = (section: string) => [{ ...field('Number eligible', 'text', section), strict: true }];
    expect(statuses(at('1.1 – Toilets'), memory)).toEqual(['2']);
    expect(statuses(at('1.2 – Water'), memory)).toEqual(['none']);
    expect(statuses([field('Number eligible')], memory)).toEqual(['ambiguous']);
  });
  it('uses aliases and checks type compatibility', () => {
    expect(statuses([field('Gram name')], [record('Village name', 'V', { aliases: ['Gram name'] })])).toEqual(['V']);
    expect(statuses([field('Road', 'radio')], [record('Road', 'Yes', { type: 'select' })])).toEqual(['Yes']);
    expect(statuses([field('Road', 'number')], [record('Road', 'Yes')])).toEqual(['incompatible']);
    expect(statuses([field('Road', 'checkbox')], [record('Road', 'Yes')])).toEqual(['incompatible']);
  });
});

describe('memory', () => {
  const site = { siteKey: 's', fields: [] };
  it('adds, updates and keeps without ever deleting', () => {
    const one = mergeCaptured(site, [captured('A', '1'), captured('B', '2')]).site;
    const two = mergeCaptured(one, [captured('a *', '9'), captured('C', '3'), captured('B', '0', { isDefault: true })]);
    expect(two.result).toEqual({ added: ['C'], updated: ['a *'], unchanged: [], kept: ['B'] });
    expect(two.site.fields.map((f) => f.value)).toEqual(['9', '2', '3']);
    expect(two.site.fields[0].id).toBe(one.fields[0].id);
  });
  it('reads the unversioned example format and drops damaged records', () => {
    const s = parseStore({ siteKey: 'https://x', fields: [{ id: 'field-001', question: 'Q', type: 'number', value: 125 }, { question: 'bad' }, null] });
    expect(s.schemaVersion).toBe(2);
    expect(s.sites['https://x'].fields).toHaveLength(1);
    expect(s.sites['https://x'].fields[0]).toMatchObject({ value: '125', normalizedQuestion: 'q' });
  });
  it('moves version 1 data to the safer default without losing answers', () => {
    const s = parseStore({ schemaVersion: 1, sites: { x: { siteKey: 'x', fields: [record('A', '1')] } }, prefs: { theme: 'dark', overwrite: true } });
    expect(s.prefs).toEqual({ theme: 'dark', overwrite: false });
    expect(s.sites.x.fields).toHaveLength(1);
    expect(parseStore({ ...s, prefs: { theme: 'dark', overwrite: true } }).prefs.overwrite).toBe(true);
  });
  it('rejects newer data and non-backups', () => {
    expect(() => parseStore({ schemaVersion: 99 })).toThrow(/newer/);
    expect(() => parseStore([])).toThrow(/backup/);
  });
  it('imports by question, keeping what the backup does not mention', () => {
    const now = { ...emptyStore(), sites: { s: { siteKey: 's', fields: [record('A', '1'), record('B', '2')] } } };
    const { store, count } = mergeStores(now, { ...emptyStore(), sites: { s: { siteKey: 's', fields: [record('A', '5', { id: 'other' })] } } });
    expect(count).toBe(1);
    expect(store.sites.s.fields.map((f) => f.value)).toEqual(['5', '2']);
  });
});

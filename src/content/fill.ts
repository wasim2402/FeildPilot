import { matchFields } from '../shared/matching';
import { normalizeQuestion, normalizeValue } from '../shared/normalize';
import { profileFor } from '../shared/profiles';
import type { FieldRecord, Prefs, ReportItem, SiteConfig } from '../shared/types';
import { scan, type PageField } from './detect';
import { isInput, isSelect, sleep, squash, waitFor } from './dom';
import { chooseFromDropdown } from './dropdown';
import { fire, setText } from './setters';
import { isChecked, isMultiDropdown, readValue } from './values';

/** "retry" means the page may not be ready yet, e.g. a District list waiting for its State. */
export type Outcome = { status: 'ok' } | { status: 'retry' | 'failed' | 'skipped'; detail: string; /** The control was not usable yet, so this was not a real attempt. */ waiting?: boolean };

const CHOICES = new Set(['select', 'combobox', 'radio']);

const answerText = (r: FieldRecord) => (CHOICES.has(r.type) ? r.displayValue : r.value);

/** Finds the single option that means the saved answer. Labels win, since ids can differ between pages. */
function pickOption<T extends { value: string; label: string }>(options: T[], r: FieldRecord): T | 'none' | 'many' {
  const label = normalizeValue(r.displayValue);
  const byLabel = options.filter((o) => normalizeValue(o.label) === label);
  if (byLabel.length === 1) return byLabel[0];
  if (byLabel.length > 1) { const both = byLabel.filter((o) => o.value === r.value); return both.length === 1 ? both[0] : 'many'; }
  // A bare numeric id could mean something else in another list, so it is not trusted alone.
  if (/^\d+$/.test(r.value) && normalizeValue(r.value) !== label) return 'none';
  const byValue = options.filter((o) => o.value !== '' && normalizeValue(o.value) === normalizeValue(r.value));
  return byValue.length === 1 ? byValue[0] : byValue.length ? 'many' : 'none';
}

const sameText = (a: string, b: string) => {
  if (normalizeValue(a) === normalizeValue(b)) return true;
  const n = (s: string) => s.replace(/[,\s]/g, '');
  return /^-?[\d,.\s]+$/.test(a) && /^-?[\d,.\s]+$/.test(b) && n(a) !== '' && Number(n(a)) === Number(n(b));
};

function alreadyHas(f: PageField, r: FieldRecord): boolean {
  const v = readValue(f);
  if (!v) return false;
  if (f.type === 'checkbox') return v.value === r.value;
  if (f.type === 'multiselect') return [...v.value.split('\n')].sort().join('\n') === [...r.value.split('\n')].sort().join('\n');
  if (f.type === 'combobox') return normalizeValue(v.display) === normalizeValue(r.displayValue);
  if (isSelect(f.el) || f.radios) {
    const pick = pickOption([{ value: v.value, label: v.display }], r);
    return typeof pick !== 'string';
  }
  return sameText(v.value, answerText(r));
}

const isDisabled = (el: HTMLElement) => el.matches(':disabled') || el.getAttribute('aria-disabled') === 'true' || !!el.closest('.ant-select-disabled,[aria-disabled=true]');

async function fillText(el: HTMLInputElement | HTMLTextAreaElement, text: string): Promise<Outcome> {
  if (el.readOnly) return { status: 'skipped', detail: 'This field is read-only' };
  if (el.maxLength >= 0 && text.length > el.maxLength) return { status: 'skipped', detail: `Saved answer is longer than the ${el.maxLength} characters allowed` };
  const before = el.value;
  el.focus({ preventScroll: true });
  setText(el, text);
  fire(el, 'change');
  el.blur();
  await sleep(30);
  const v = el.validity;
  if (v && (v.rangeOverflow || v.rangeUnderflow || v.stepMismatch || v.typeMismatch || v.patternMismatch || v.badInput)) {
    const why = el.validationMessage;
    setText(el, before);
    fire(el, 'change');
    return { status: 'skipped', detail: `The page does not allow this value${why ? `: ${why}` : ''}` };
  }
  return sameText(el.value, text) ? { status: 'ok' } : { status: 'failed', detail: 'The page did not keep the value' };
}

async function fillSelect(el: HTMLSelectElement, r: FieldRecord): Promise<Outcome> {
  const options = Array.from(el.options).map((o) => ({ value: o.value, label: squash(o.label || o.text), o }));
  let chosen: typeof options;
  if (el.multiple) {
    const wanted = r.value.split('\n');
    chosen = options.filter((o) => wanted.includes(o.value));
    if (chosen.length !== wanted.length) return { status: 'retry', detail: 'Some saved choices are not in this list' };
  } else {
    const pick = pickOption(options, r);
    if (pick === 'many') return { status: 'failed', detail: `“${r.displayValue}” appears more than once in the list` };
    if (pick === 'none') return { status: 'retry', detail: `“${r.displayValue}” is not in this dropdown’s list` };
    if (pick.o.disabled) return { status: 'retry', detail: `“${r.displayValue}” is disabled` };
    chosen = [pick];
  }
  for (const { o } of options) { const on = chosen.some((c) => c.o === o); if (o.selected !== on) o.selected = on; }
  fire(el, 'input');
  fire(el, 'change');
  if (el.nextElementSibling?.matches('.chosen-container')) fire(el, 'chosen:updated');
  await sleep(30);
  return chosen.every((c) => c.o.selected || !c.o.isConnected) ? { status: 'ok' } : { status: 'failed', detail: 'The page did not keep the choice' };
}

async function fillField(f: PageField, r: FieldRecord, config: SiteConfig): Promise<Outcome> {
  if (f.radios) {
    const pick = pickOption(f.radios.map((x) => ({ value: isInput(x.el) && x.el.value !== 'on' ? x.el.value : x.label, label: x.label, el: x.el })), r);
    if (pick === 'many') return { status: 'failed', detail: `“${r.displayValue}” appears more than once` };
    if (pick === 'none') return { status: 'retry', detail: `“${r.displayValue}” is not one of the choices` };
    if (isDisabled(pick.el)) return { status: 'retry', detail: 'This choice is disabled' };
    pick.el.click();
    return (await waitFor(() => isChecked(pick.el) || !pick.el.isConnected, 400)) ? { status: 'ok' } : { status: 'failed', detail: 'The page did not keep the choice' };
  }
  if (isDisabled(f.el)) return { status: 'retry', waiting: true, detail: 'This field is disabled' };
  if (f.type === 'checkbox') {
    const want = r.value === 'true';
    f.el.click();
    return (await waitFor(() => isChecked(f.el) === want || !f.el.isConnected, 400)) ? { status: 'ok' } : { status: 'failed', detail: 'The page did not keep the choice' };
  }
  if (isSelect(f.el)) return fillSelect(f.el, r);
  if (f.type === 'combobox') {
    if (isMultiDropdown(f)) return { status: 'skipped', detail: 'Multi-choice custom dropdowns are not supported' };
    return chooseFromDropdown(f, r, config);
  }
  return fillText(f.el as HTMLInputElement, answerText(r));
}

/** Changes when a dependent control becomes ready: options arrive, or it is enabled. */
const readiness = (f: PageField) => `${f.el.isConnected}|${isDisabled(f.el)}|${isSelect(f.el) ? Array.from(f.el.options, (o) => o.value).join(',') : f.type === 'combobox' ? f.el.textContent : ''}`;
const looksDependent = (f: PageField) => isDisabled(f.el) || (isSelect(f.el) && f.el.options.length <= 1);

export interface FillReport { items: ReportItem[]; unmatched: number }

/**
 * Fills every confidently matched question, in page order. The page is re-scanned after each
 * round, because one answer can load another list, reveal new questions or reset earlier ones.
 */
export async function fillPage(records: FieldRecord[], prefs: Prefs, config: SiteConfig = {}): Promise<FillReport> {
  const items = new Map<string, ReportItem>();
  const filled = new Map<string, { times: number; detail: string }>();
  const done = new Set<string>();
  const tries = new Map<string, number>();
  let unmatched = 0;
  let emptyLists = 0;
  const keep = profileFor(location.hostname)?.keepExisting;

  // Nothing Fill does may submit the form, e.g. a dropdown built from a <button> without a type.
  const guard = (e: Event) => { e.preventDefault(); e.stopImmediatePropagation(); };
  window.addEventListener('submit', guard, true);
  const focused = document.activeElement as HTMLElement | null;

  try {
    let settledOnce = false;
    for (let round = 0; round < 30; round++) {
      const { fields } = scan(config);
      const matches = matchFields(fields, records);
      unmatched = matches.filter((m) => m.status === 'none').length;
      let progress = false;
      let openedEmpty = false; // a custom dropdown whose options are still loading
      const pending: PageField[] = [];

      for (let i = 0; i < fields.length; i++) {
        const f = fields[i];
        const m = matches[i];
        if (m.status === 'none') continue;
        if (m.status !== 'match') { items.set(f.key, { question: f.question, status: 'skipped', detail: m.reason }); continue; }
        if (done.has(f.key)) continue;
        if (!f.el.isConnected) { progress = true; continue; } // re-rendered mid-round; the next scan sees it
        const r = m.record;
        const shown = squash(r.displayValue);
        const mine = filled.get(f.key);

        if (alreadyHas(f, r)) {
          items.set(f.key, mine ? { question: f.question, status: 'ok', detail: mine.detail } : { question: f.question, status: 'same', detail: shown });
          continue;
        }
        const current = readValue(f);
        const answered = current && !(f.type === 'checkbox' && current.value === 'false');
        if (!mine && answered && (!prefs.overwrite || keep?.test(normalizeQuestion(f.question)))) {
          items.set(f.key, { question: f.question, status: 'skipped', detail: `Kept the existing value “${current.display}”` });
          done.add(f.key);
          continue;
        }
        if (mine && mine.times >= 3) {
          items.set(f.key, { question: f.question, status: 'failed', detail: 'The page keeps changing this value back' });
          done.add(f.key);
          continue;
        }

        const out = await fillField(f, r, config);
        if (out.status === 'ok') {
          progress = true;
          const detail = mine?.detail ?? (answered ? `${shown} (was ${squash(current.display)})` : shown);
          filled.set(f.key, { times: (mine?.times ?? 0) + 1, detail });
          items.set(f.key, { question: f.question, status: 'ok', detail });
        } else {
          items.set(f.key, { question: f.question, status: out.status === 'skipped' ? 'skipped' : 'failed', detail: out.detail });
          const n = (tries.get(f.key) ?? 0) + (out.status === 'retry' && out.waiting ? 0 : 1);
          if (out.status === 'retry' && out.waiting && !isDisabled(f.el)) openedEmpty = true;
          tries.set(f.key, n);
          // Opening a custom dropdown is visible to the user, so do not keep doing it.
          if (out.status === 'retry' && n < (f.type === 'combobox' ? 3 : 12)) pending.push(f);
          else done.add(f.key);
        }
      }

      if (progress) { settledOnce = false; await sleep(200); continue; }
      if (pending.length) {
        const before = pending.map(readiness);
        const changed = await waitFor(() => pending.some((f, i) => readiness(f) !== before[i]), pending.some(looksDependent) ? 6000 : 1500, 80);
        if (changed) { await sleep(60); continue; }
        if (openedEmpty && emptyLists++ < 3) continue;
      }
      // A slow page can still reset a list after we filled it, so look once more before reporting.
      if (settledOnce || !filled.size) break;
      settledOnce = true;
      await sleep(500);
    }
  } finally {
    window.removeEventListener('submit', guard, true);
    if (focused && focused !== document.body && focused.isConnected) focused.focus({ preventScroll: true });
  }
  return { items: [...items.values()], unmatched };
}

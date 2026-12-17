import { cleanQuestion, normalizeQuestion } from '../shared/normalize';
import { isPerRecord, profileFor } from '../shared/profiles';
import { isSensitive } from '../shared/sensitive';
import type { FieldType, SiteConfig } from '../shared/types';
import { collectRoots, HOST_ID, isInput, isSelect, isVisible, safeClosest, safeQuery, tag, textOf } from './dom';
import { groupQuestion, labelElementText, optionLabel, questionFor, sectionFinder, tableCaption, type Grid, type LabelTarget } from './labels';

/** One question found on the page. */
export interface PageField {
  /** Stable within a page: question + section + occurrence. */
  key: string;
  question: string;
  section?: string;
  /** The section is part of what is being asked (see SiteProfile.strictSection). */
  strict?: boolean;
  type: FieldType;
  el: HTMLElement;
  /** Radio groups: every option. */
  radios?: { el: HTMLElement; label: string }[];
  /** Custom dropdowns: the outer visual element. */
  box?: HTMLElement;
  /** Checkbox belongs to a list of checkboxes. */
  group?: string;
}

export interface ScanResult { fields: PageField[]; sensitive: number; unlabeled: number; perRecord: number }

const TEXT_TYPES: Record<string, FieldType> = {
  text: 'text', '': 'text', number: 'number', email: 'email', tel: 'tel', url: 'url', date: 'date',
  'datetime-local': 'datetime-local', time: 'time', month: 'month', week: 'week',
};

/** Wrappers that a library draws around a real <select>. The <select> itself is the field. */
const ENHANCED = '.select2-container,.chosen-container,.bootstrap-select';
/** Page furniture that contains controls but never questions. */
const FURNITURE = '.dataTables_filter,.dataTables_length,.dt-search,.dt-length,[role=search],nav,[role=navigation],[role=menubar],[role=toolbar],'
  // UX4G accessibility panel, used across Indian government sites: "Dark Mode", "Bigger Text"…
  + '#uw-main,.ux4g-accessibility-uwaw,#ux4g-dictionary-popup,#ux4g-dictionary-overlay';

const COMBO = '[role=combobox],[aria-haspopup=listbox],[aria-autocomplete=list]';
const COMBO_BOXES = [
  '.ant-select', '.MuiAutocomplete-root', 'ng-select', '.ng-select', 'mat-select', '[class*="react-select"][class*="container"]',
  '[class*="css-"][class*="-container"]', '.p-dropdown', '.p-select', '.v-select', '.multiselect', '.el-select',
].join(',');
/** Hand-made dropdowns with no ARIA roles: "custom-select", "dropdown-toggle", "select-box"… */
const PLAIN_DROPDOWN = '[class*="select" i],[class*="dropdown" i]';
const PLAIN_TOKEN = /^(?:[a-z]+[-_])?(?:custom[-_]?)?(?:select|dropdown)(?:[-_]{1,2}(?:trigger|toggle|control|box|button|btn|input|header|selected|wrapper|container|field))?$/i;

function comboBox(el: HTMLElement): HTMLElement {
  const known = el.closest<HTMLElement>(COMBO_BOXES);
  if (known) return known;
  if (!isInput(el)) return el;
  let best: HTMLElement = el;
  let n = el.parentElement;
  for (let i = 0; n && i < 4; i++, n = n.parentElement) {
    if (n.querySelector('label') || n.querySelectorAll('input:not([type=hidden]),select,textarea').length > 1) break;
    if (/select|combo|dropdown|autocomplete/i.test(n.className)) best = n;
  }
  return best;
}

function plainDropdowns(root: ParentNode): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(PLAIN_DROPDOWN)).filter((el) => {
    if (/^(?:A|LI|UL|OPTION|SELECT|INPUT|LABEL|FORM|BODY)$/.test(tag(el)) || !Array.from(el.classList).some((c) => PLAIN_TOKEN.test(c))) return false;
    if (el.closest('nav,header,[role=menu],[role=listbox]') || !isVisible(el)) return false;
    if (el.querySelector('input:not([type=hidden]),select,textarea,' + COMBO) || el.closest(COMBO)) return false;
    return el.textContent!.length < 4000;
  });
}

interface Unit { el: HTMLElement; own: HTMLElement[]; type: FieldType; start: HTMLElement; box?: HTMLElement; list?: boolean }

const isEnhancedSelect = (el: Element) =>
  el.classList.contains('select2-hidden-accessible') || !!el.parentElement?.matches('.bootstrap-select') || !!el.nextElementSibling?.matches(ENHANCED);

function choiceVisible(el: HTMLInputElement): boolean {
  return isVisible(el) || Array.from(el.labels ?? []).some(isVisible) || (!!el.parentElement && isVisible(el.parentElement) && !!el.parentElement.textContent?.trim());
}

function collectUnits(root: Document | ShadowRoot, config: SiteConfig): Unit[] {
  const units: Unit[] = [];
  const skip = (el: Element) => el.id === HOST_ID || !!el.closest(FURNITURE) || !!safeClosest(el, config.ignoreSelector);

  // Custom dropdowns first, so their inner inputs are not mistaken for text fields.
  const configured = safeQuery(root, config.dropdownSelector);
  let combos = [...configured, ...Array.from(root.querySelectorAll<HTMLElement>(COMBO)), ...plainDropdowns(root)]
    .filter((el, i, all) => all.indexOf(el) === i && !isSelect(el) && !skip(el) && !el.closest(ENHANCED) && isVisible(el)
      && !(isInput(el) && !!el.getAttribute('list')));
  combos = combos.filter((el) => {
    if (configured.includes(el)) return true;
    if (configured.some((c) => c.contains(el) || el.contains(c))) return false;
    // Keep the innermost of nested candidates: that is the one that handles input.
    return !combos.some((o) => o !== el && el.contains(o));
  });
  for (const el of combos) {
    const box = configured.includes(el) ? el : comboBox(el);
    units.push({ el, own: [el], type: 'combobox', start: box, box });
  }
  const inCombo = (el: Element) => combos.includes(el as HTMLElement) || units.some((u) => u.box?.contains(el));

  const radios = new Map<string, HTMLElement[]>();
  const checks = new Map<string, HTMLInputElement[]>();
  const ids = new Map<Element, number>();
  const idOf = (e: Element | null) => { if (!e) return 0; if (!ids.has(e)) ids.set(e, ids.size + 1); return ids.get(e)!; };
  const push = <T,>(m: Map<string, T[]>, k: string, v: T) => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]); };

  for (const el of Array.from(root.querySelectorAll<HTMLElement>('input,textarea,select,[role=radio],[role=checkbox],[role=switch]'))) {
    if (skip(el) || inCombo(el) || (!isSelect(el) && el.closest(ENHANCED))) continue;
    if (isSelect(el)) {
      if (isVisible(el) || isEnhancedSelect(el)) units.push({ el, own: [el], type: el.multiple ? 'multiselect' : 'select', start: el });
    } else if (tag(el) === 'TEXTAREA') {
      if (isVisible(el) && el.getAttribute('aria-hidden') !== 'true') units.push({ el, own: [el], type: 'textarea', start: el });
    } else if (isInput(el)) {
      if (el.type === 'radio') {
        if (choiceVisible(el)) push(radios, el.name ? `n${idOf(el.form)}:${el.name}` : `p${idOf(el.closest('[role=radiogroup],fieldset') ?? el.parentElement)}`, el);
      } else if (el.type === 'checkbox') {
        // ASP.NET and PHP lists number each box: "cbl$0", "services[1]".
        if (choiceVisible(el)) push(checks, el.name ? `n${idOf(el.form)}:${el.name.replace(/(?:[$_]\d+|\[\w*\])$/, '')}` : `u${idOf(el)}`, el);
      } else if (el.type in TEXT_TYPES && isVisible(el) && el.getAttribute('aria-hidden') !== 'true') {
        units.push({ el, own: [el], type: TEXT_TYPES[el.type], start: el });
      }
    } else if (isVisible(el) && !el.querySelector('input')) {
      if (el.getAttribute('role') === 'radio') push(radios, `r${idOf(el.closest('[role=radiogroup]') ?? el.parentElement)}`, el);
      else units.push({ el, own: [el], type: 'checkbox', start: el });
    }
  }
  for (const own of radios.values()) units.push({ el: own[0], own, type: 'radio', start: own[0] });
  for (const own of checks.values()) for (const el of own) units.push({ el, own: own.length > 1 ? own : [el], type: 'checkbox', start: el, list: own.length > 1 });

  return units.sort((a, b) => (a.el.compareDocumentPosition(b.el) & 4 ? -1 : 1));
}

const GENERIC_OPTION = /^(?:yes|no|y|n|true|false|tick|check|हाँ|हां|नहीं)$/i;

function describe(u: Unit, t: LabelTarget, config: SiteConfig): { question: string | null; radios?: PageField['radios']; group?: string } {
  const override = safeClosestQuestion(u.start, config.questionSelector, t);
  if (u.type === 'radio') {
    const radios = u.own.map((el) => ({ el, label: optionLabel(el, t.grids) }));
    return { question: override ?? groupQuestion(u.own, radios.map((r) => r.label), t), radios };
  }
  if (u.type === 'checkbox') {
    const own = isInput(u.el) ? labelElementText(u.el) || cleanQuestion(u.el.getAttribute('aria-label') ?? '') : optionLabel(u.el, t.grids);
    if (u.list || GENERIC_OPTION.test(own)) {
      const labels = u.own.map((el) => optionLabel(el, t.grids));
      const mine = labels[u.own.indexOf(u.el)];
      const group = override ?? groupQuestion(u.own, labels, t);
      if (group && mine) return { question: `${group} — ${mine}`, group: u.list ? group : undefined };
      return { question: mine && !GENERIC_OPTION.test(mine) ? mine : null };
    }
    if (own) return { question: own };
    const after = u.el.closest('td,th') ? '' : optionLabel(u.el, t.grids);
    return { question: after || override || questionFor(u.el, u.start, t) };
  }
  return { question: override ?? questionFor(u.el, u.start, t) };
}

/** Site override: the element matching `selector` in the closest ancestor that holds only this question. */
function safeClosestQuestion(start: Element, selector: string | undefined, t: LabelTarget): string | null {
  if (!selector) return null;
  for (let n = start.parentElement; n && !t.hasForeignControl(n); n = n.parentElement) {
    const text = cleanQuestion(textOf(safeQuery(n, selector)[0]));
    if (text) return text;
  }
  return null;
}

/** Finds every supported question currently on the page, in document order. */
export function scan(config: SiteConfig = {}, doc: Document = document): ScanResult {
  const result: ScanResult = { fields: [], sensitive: 0, unlabeled: 0, perRecord: 0 };
  const profile = profileFor(location.hostname);
  const seen = new Map<string, number>();
  for (const root of collectRoots(doc)) {
    const passwords = Array.from(root.querySelectorAll<HTMLInputElement>('input[type=password]')).filter(isVisible);
    result.sensitive += passwords.length;
    const units = collectUnits(root, config);
    const controls = Array.from(new Set(units.flatMap((u) => u.own)));
    const section = sectionFinder(root);
    const grids: LabelTarget['grids'] = new WeakMap<HTMLTableElement, Grid>();
    for (const u of units) {
      const own = new Set<Element>(u.own);
      const t: LabelTarget = { own: u.own, grids, hasForeignControl: (el) => controls.some((c) => !own.has(c) && el.contains(c)) };
      // Login and change-password forms are skipped entirely.
      const form = (u.el as HTMLInputElement).form ?? u.el.closest('form');
      if (form && passwords.some((p) => p.form === form)) { result.sensitive++; continue; }
      const d = describe(u, t, config);
      const freeText = !['select', 'multiselect', 'radio', 'checkbox', 'combobox'].includes(u.type);
      const input = u.el as HTMLInputElement;
      if (isSensitive({ question: d.question ?? '', name: `${input.name ?? ''} ${u.el.id}`, autocomplete: u.el.getAttribute('autocomplete') ?? '', inputType: input.type, freeText })) { result.sensitive++; continue; }
      if (!d.question || !normalizeQuestion(d.question)) { result.unlabeled++; continue; }
      const question = d.question.slice(0, 600);
      if (isPerRecord(profile, question, freeText)) { result.perRecord++; continue; }
      const caption = profile ? tableCaption(u.start)?.slice(0, 300) : null;
      const strict = !!caption && profile!.strictSection.test(caption);
      const sec = strict ? caption : section(u.start, d.group ?? question);
      const base = `${normalizeQuestion(question)}|${normalizeQuestion(sec ?? '')}`;
      const n = seen.get(base) ?? 0;
      seen.set(base, n + 1);
      result.fields.push({ key: `${base}|${n}`, question, section: sec, strict, type: u.type, el: u.el, radios: d.radios, box: u.box, group: d.group });
    }
  }
  return result;
}

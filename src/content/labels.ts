import { cleanQuestion, isPlaceholderText, normalizeQuestion } from '../shared/normalize';
import { isInline, isInput, isVisible, squash, tag, textOf } from './dom';

/** Everything question extraction needs to know about one control (or one radio group). */
export interface LabelTarget {
  /** Elements belonging to this question: the control itself, or all radios in the group. */
  own: Element[];
  /** True if `el` is, or contains, a control that belongs to a different question. */
  hasForeignControl: (el: Element) => boolean;
  grids: WeakMap<HTMLTableElement, Grid>;
}

export type Grid = { col: Map<Element, number>; cells: Element[][]; headers: string[] };

const hasLetters = (s: string) => /\p{L}/u.test(s);
const UNIT_ONLY = /^(?:rs\.?|inr|₹|km|kms|m|mtrs?|metres?|meters?|sq\.? ?\w+|ha|hectares?|acres?|%|nos?\.?|in|lakhs?|crores?)$/i;
const isSerial = (s: string) => !hasLetters(s) || /^(?:\(?[a-z]\)|[ivx]+[.)])$/i.test(s);
const usable = (s: string) => hasLetters(s) && !UNIT_ONLY.test(s);

/** Column headings that describe the answer cell rather than adding to the question. */
const GENERIC_HEADER = /^(?:answers?|responses?|values?|details?|inputs?|reply|data|your answer|select|options?|yes ?\/ ?no|action|particulars|status(?: ?\/ ?no\.?)?(?: ?\/ ?name)?|उत्तर|जवाब)$/i;
const GENERIC_PLACEHOLDER = /^(?:(?:please )?(?:enter|type|write|add|input)(?: (?:a|an|the|your))?(?: (?:here|value|text|number|answer|response|data|details|something))?|value|numeric value|prefilled|auto-calculated|text|number|answer|search.*|0+|n\/?a|[dmyhs\s/:.\-]+)(?:\.\.\.|…)?$/i;

/* ---------- Tables ---------- */

function buildGrid(table: HTMLTableElement): Grid {
  const col = new Map<Element, number>();
  const cells: Element[][] = [];
  const rows = Array.from(table.rows);
  rows.forEach((row, r) => {
    cells[r] ??= [];
    let c = 0;
    for (const cell of Array.from(row.cells)) {
      while (cells[r][c]) c++;
      col.set(cell, c);
      const rowEnd = Math.min(rows.length, r + (cell.rowSpan || 1));
      for (let y = r; y < rowEnd; y++) {
        cells[y] ??= [];
        for (let x = c; x < c + (cell.colSpan || 1); x++) cells[y][x] = cell;
      }
      c += cell.colSpan || 1;
    }
  });
  const noControls = (row: HTMLTableRowElement) => !row.querySelector('input:not([type=hidden]),select,textarea,[role=combobox]');
  let headerRows = table.tHead ? Array.from(table.tHead.rows).filter(noControls) : [];
  if (!headerRows.length) {
    for (const row of rows) {
      if (row.cells.length > 1 && Array.from(row.cells).every((c) => tag(c) === 'TH') && noControls(row)) headerRows.push(row);
      else break;
    }
  }
  headerRows = headerRows.filter((r) => r.cells.length > 1);
  const headers: string[] = [];
  for (const row of headerRows) {
    (cells[rows.indexOf(row)] ?? []).forEach((cell, c) => {
      const t = cleanQuestion(textOf(cell));
      if (usable(t) && !(headers[c] ?? '').split(' › ').includes(t)) headers[c] = headers[c] ? `${headers[c]} › ${t}` : t;
    });
  }
  return { col, cells, headers };
}

export function gridFor(table: HTMLTableElement, cache: LabelTarget['grids']): Grid {
  let g = cache.get(table);
  if (!g) cache.set(table, (g = buildGrid(table)));
  return g;
}

/** "Row label — Column heading" for a control inside a table. */
function tableQuestion(start: Element, t: LabelTarget): string | null {
  const row = start.closest('tr');
  const table = row?.closest('table');
  if (!row || !table) return null;
  const g = gridFor(table, t.grids);
  const r = Array.from(table.rows).indexOf(row as HTMLTableRowElement);
  const firstCell = t.own[0].closest('td,th');
  const own = firstCell && g.col.has(firstCell) ? firstCell : start.closest('td,th');
  if (!own || !g.col.has(own)) return null;
  const c = g.col.get(own)!;

  const before: string[] = [];
  const seen = new Set<Element>([own]);
  for (let x = c - 1; x >= 0; x--) {
    const cell = g.cells[r]?.[x];
    if (!cell || seen.has(cell)) continue;
    seen.add(cell);
    if (!t.hasForeignControl(cell)) before.unshift(cleanQuestion(textOf(cell)));
  }
  const labels = before.filter((text) => text && !isSerial(text));
  const header = g.headers[c];
  let rowLabel = '';
  if (labels.length) {
    // With column headings, all leading text cells describe the row. Without them the table is
    // only layout ("Name [__] Age [__]"), so the nearest text cell is the label.
    rowLabel = g.headers.some(Boolean) ? labels.join(' · ') : labels[labels.length - 1];
  }
  // In a radio matrix the columns are the options, so the heading is not part of the question.
  const spansCells = new Set(t.own.map((e) => e.closest('td,th'))).size > 1;
  const useHeader = header && !spansCells && !GENERIC_HEADER.test(header);
  if (rowLabel && useHeader) return `${rowLabel} — ${header}`;
  return rowLabel || (useHeader ? header : null);
}

/** The text directly above a table, e.g. the indicator its questions belong to. */
export function tableCaption(el: Element): string | null {
  const table = el.closest('table');
  if (!table) return null;
  if (table.caption) return cleanQuestion(textOf(table.caption)) || null;
  let node: Element | null = table;
  for (let i = 0; node && i < 3; i++, node = node.parentElement) {
    for (let s = node.previousElementSibling; s; s = s.previousElementSibling) {
      if (s.matches('table,input,select,textarea') || s.querySelector('table,input,select,textarea')) return null;
      const text = cleanQuestion(textOf(s));
      if (usable(text)) return text;
    }
  }
  return null;
}

/* ---------- Nearby text ---------- */

/** Nearest text before `node` among its siblings; "stop" if another question's control comes first. */
function precedingText(node: Element, t: LabelTarget, hasPlaceholder: boolean): string | 'stop' | null {
  let inline = '';
  for (let s: ChildNode | null = node.previousSibling; s; s = s.previousSibling) {
    if (s.nodeType !== 1 && s.nodeType !== 3) continue;
    const el = s.nodeType === 1 ? (s as Element) : null;
    if (el && t.hasForeignControl(el)) return usable(cleanQuestion(inline)) ? cleanQuestion(inline) : 'stop';
    // "<h3>Contact</h3><input placeholder="Name">": the placeholder is the better label.
    if (el && hasPlaceholder && /^H[1-6]$/.test(tag(el))) return usable(cleanQuestion(inline)) ? cleanQuestion(inline) : 'stop';
    const text = textOf(s);
    if (el && !isInline(el)) {
      if (usable(cleanQuestion(inline))) return cleanQuestion(inline);
      if (usable(cleanQuestion(text))) return cleanQuestion(text);
      inline = '';
    } else inline = text + inline;
  }
  return usable(cleanQuestion(inline)) ? cleanQuestion(inline) : null;
}

const BOUNDARY = new Set(['FORM', 'BODY', 'HTML', 'MAIN', 'SECTION', 'ARTICLE', 'DIALOG']);

function nearbyQuestion(start: Element, t: LabelTarget, reject: (s: string) => boolean, hasPlaceholder = false): string | null {
  let node: Element | null = start;
  for (let depth = 0; node && depth < 9; depth++) {
    if (BOUNDARY.has(tag(node))) return null;
    if (tag(node) === 'TD' || tag(node) === 'TH') {
      const q = tableQuestion(node, t);
      if (q) return q;
      const table: Element | null = node.closest('table');
      // A table wrapping only this question (ASP.NET RadioButtonList) is transparent.
      if (!table || t.hasForeignControl(table)) return null;
      node = table;
      continue;
    }
    if (tag(node) === 'TR') {
      const q = tableQuestion(node, t);
      if (q) return q;
    }
    const legend = tag(node) === 'FIELDSET' ? node.querySelector(':scope > legend') : null;
    if (legend) return cleanQuestion(textOf(legend)) || null;
    if (depth === 0) {
      // Floating labels are placed after the input, without a "for" attribute.
      const next = node.nextElementSibling;
      if (next && tag(next) === 'LABEL' && !(next as HTMLLabelElement).htmlFor && !t.hasForeignControl(next) && isInput(node) && node.type !== 'radio') {
        const s = cleanQuestion(textOf(next));
        if (usable(s)) return s;
      }
    }
    if (hasPlaceholder && t.hasForeignControl(node)) return null;
    const before = precedingText(node, t, hasPlaceholder);
    if (before === 'stop') return null;
    if (before && !reject(before)) return before;
    const parent: Element | null = node.parentElement;
    // Once an ancestor holds other questions, its text no longer belongs to this control alone,
    // unless this control comes first (value + unit pairs such as "Area [__] [unit]").
    if (parent && t.hasForeignControl(node)) return null;
    node = parent ?? ((node.getRootNode() as ShadowRoot).host || null);
  }
  return null;
}

/* ---------- Explicit labels ---------- */

function byIds(el: Element, attr: string): string {
  const root = el.getRootNode() as Document | ShadowRoot;
  return cleanQuestion((el.getAttribute(attr) ?? '').split(/\s+/).filter(Boolean)
    .map((id) => root.getElementById?.(id)).filter((n): n is HTMLElement => !!n && n !== el && !el.contains(n)).map((n) => textOf(n)).join(' '));
}

export function labelElementText(el: Element): string {
  const root = el.getRootNode() as Document | ShadowRoot;
  const labels = Array.from((el as HTMLInputElement).labels ?? []);
  if (!labels.length && el.id) labels.push(...Array.from(root.querySelectorAll<HTMLLabelElement>(`label[for="${CSS.escape(el.id)}"]`)));
  return cleanQuestion(labels.map((l) => textOf(l)).join(' '));
}

/** Turns "ctl00$Main$txtVillageName" into "Village Name"; returns null for machine-generated names. */
export function humanizeName(name: string | null | undefined): string | null {
  if (!name) return null;
  const last = name.split(/[$.]/).filter(Boolean).pop() ?? '';
  if (/^(?::|react-select|radix|mui|mat-input|rc_select|headlessui|«)/i.test(last)) return null;
  const words = last
    .replace(/^(?:txt|ddl|drp|cmb|rbl|rdo|rb|chk|cbl|cb|lst|num|inp|fld)_?(?=[A-Z_])/, '')
    .replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/[_\-[\]]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!/[a-z]{3,}/i.test(words) || /^(?:q|question|field|input|text|select|answer|ans|control|item|value|option|data)s? ?\d*$/i.test(words) || (/\d/.test(words) && /[a-f\d]{8,}/i.test(words.replace(/ /g, '')))) return null;
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The question for a single control. Explicit labels first, then layout, then attributes. */
export function questionFor(el: Element, start: Element, t: LabelTarget): string | null {
  const explicit = [byIds(el, 'aria-labelledby'), labelElementText(el), cleanQuestion(el.getAttribute('aria-label') ?? '')].find((s) => usable(s) && !isPlaceholderText(s));
  if (explicit) return explicit;
  const placeholder = cleanQuestion(el.getAttribute('placeholder') ?? '');
  const hasPlaceholder = usable(placeholder) && !GENERIC_PLACEHOLDER.test(placeholder) && !isPlaceholderText(placeholder);
  const near = nearbyQuestion(start, t, isPlaceholderText, hasPlaceholder);
  if (near) return near;
  if (hasPlaceholder) return placeholder;
  const title = cleanQuestion(el.getAttribute('title') ?? '');
  if (usable(title) && !isPlaceholderText(title)) return title;
  return humanizeName(el.getAttribute('name')) ?? humanizeName(el.id);
}

/* ---------- Radio and checkbox groups ---------- */

export function commonAncestor(els: Element[]): Element {
  let a: Element = els[0];
  while (!els.every((e) => a.contains(e))) a = a.parentElement!;
  return a;
}

/** The text of one option: its label, else the text right after it, else its column heading. */
export function optionLabel(el: Element, grids: LabelTarget['grids']): string {
  const own = byIds(el, 'aria-labelledby') || labelElementText(el) || cleanQuestion(el.getAttribute('aria-label') ?? '');
  if (own) return own;
  if (!isInput(el)) { const inner = cleanQuestion(textOf(el)); if (inner) return inner; }
  let after = '';
  for (let s = el.nextSibling; s; s = s.nextSibling) {
    if (s.nodeType === 1 && ((s as Element).matches('input,select,textarea,br') || (s as Element).querySelector('input,select,textarea'))) break;
    after += textOf(s);
    if (s.nodeType === 1 && squash(after)) break;
  }
  if (squash(after)) return cleanQuestion(after);
  const cell = el.closest('td,th');
  const table = cell?.closest('table');
  if (cell && table) {
    const g = gridFor(table, grids);
    const h = g.headers[g.col.get(cell) ?? -1];
    if (h) return h.split(' › ').pop()!;
  }
  return isInput(el) && el.value !== 'on' ? el.value : '';
}

/** The question shared by a group of radios or checkboxes. */
export function groupQuestion(els: Element[], optionLabels: string[], t: LabelTarget): string | null {
  const group = els[0].closest('[role=radiogroup],[role=group]');
  if (group && els.every((e) => group.contains(e)) && !t.hasForeignControl(group)) {
    const s = byIds(group, 'aria-labelledby') || cleanQuestion(group.getAttribute('aria-label') ?? '');
    if (usable(s)) return s;
  }
  const options = new Set(optionLabels.map(normalizeQuestion));
  const top = els.length > 1 ? commonAncestor(els) : els[0];
  const branch = top === els[0] ? top : Array.from(top.children).find((c) => c.contains(els[0]))!;
  return nearbyQuestion(branch, t, (s) => options.has(normalizeQuestion(s)));
}

/* ---------- Sections ---------- */

const HEADINGS = 'h1,h2,h3,h4,h5,h6,legend,[role=heading],.card-header,.panel-heading,.panel-title,.card-title,.accordion-header,.accordion-button';

/** Finds the last heading before each element. Build once per scan. */
export function sectionFinder(root: Document | ShadowRoot): (el: Element, question: string) => string | undefined {
  const heads = Array.from(root.querySelectorAll(HEADINGS))
    .filter((h) => isVisible(h) && !h.querySelector('input,select,textarea'))
    .map((h) => ({ h, text: cleanQuestion(h.tagName === 'BUTTON' ? h.textContent ?? '' : textOf(h)) }))
    .filter((x) => usable(x.text));
  return (el, question) => {
    const q = normalizeQuestion(question);
    for (let i = heads.length - 1; i >= 0; i--) {
      const { h, text } = heads[i];
      if (!(h.compareDocumentPosition(el) & 4) || h.contains(el)) continue;
      // A legend only names what is inside its fieldset.
      const fs = tag(h) === 'LEGEND' ? h.closest('fieldset') : null;
      if ((fs && !fs.contains(el)) || normalizeQuestion(text) === q) continue;
      return text.slice(0, 160);
    }
    return undefined;
  };
}

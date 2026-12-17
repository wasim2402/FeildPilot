import { isPlaceholderText, normalizeQuestion } from '../shared/normalize';
import type { FieldOption } from '../shared/types';
import type { PageField } from './detect';
import { isInput, isSelect, isVisible, squash, tag } from './dom';

export interface FieldValue { value: string; display: string }

const MAX_OPTIONS = 500;

/* ---- Fields the user has personally changed on this page. ---- */

const touched = new WeakSet<Element>();
export function trackUserInput(target: EventTarget): () => void {
  const mark = (e: Event) => { if (e.isTrusted) for (const el of e.composedPath()) if ((el as Node).nodeType === 1) { touched.add(el as Element); break; } };
  target.addEventListener('input', mark, true);
  target.addEventListener('change', mark, true);
  return () => { target.removeEventListener('input', mark, true); target.removeEventListener('change', mark, true); };
}
export const isTouched = (f: PageField): boolean => touched.has(f.el) || !!f.radios?.some((r) => touched.has(r.el));

/* ---- Reading ---- */

/** Text shown inside a custom dropdown, without placeholders, icons and screen-reader announcements. */
export function dropdownText(node: Node): string {
  if (node.nodeType === 3) return node.textContent ?? '';
  if (node.nodeType !== 1) return '';
  return Array.from(node.childNodes).map((c) => {
    if (c.nodeType === 1) {
      const el = c as Element;
      if (/^(?:SVG|INPUT|SELECT|TEXTAREA|BUTTON|STYLE|SCRIPT|LABEL|FIELDSET|UL|OL)$/.test(tag(el))) return '';
      if (el.matches('[aria-live],[role=listbox],[role=alert],[aria-hidden=true],[class*="placeholder" i]') || !isVisible(el)) return '';
    }
    return ` ${dropdownText(c)}`;
  }).join('');
}

export function isMultiDropdown(f: PageField): boolean {
  const box = f.box ?? f.el;
  return f.el.getAttribute('aria-multiselectable') === 'true'
    || box.matches('.ant-select-multiple,.ng-select-multiple,.p-multiselect')
    || /\+\d+ more$/.test(squash(dropdownText(box)))
    || !!box.querySelector('[class*="multiValue" i],[class*="multi-value" i],.MuiChip-root,.MuiAutocomplete-tag');
}

function readDropdown(f: PageField): string {
  const box = f.box ?? f.el;
  if (isInput(f.el) && f.el.value.trim()) return squash(f.el.value);
  if (f.el.hasAttribute('data-placeholder') && !isInput(f.el)) return '';
  const own = squash(tag(box) === 'BUTTON' || !isInput(box) ? dropdownText(box) : '');
  if (isPlaceholderText(own) || normalizeQuestion(own) === normalizeQuestion(f.question)) return '';
  return own;
}

/** Read-only and disabled controls hold the page's values, not the user's. */
export const isLocked = (f: PageField): boolean =>
  (f.radios ? f.radios.every((r) => r.el.matches(':disabled')) : f.el.matches(':disabled') || f.el.getAttribute('aria-disabled') === 'true' || (f.type !== 'combobox' && (f.el as HTMLInputElement).readOnly === true));

export const isChecked = (el: Element): boolean => (isInput(el) ? el.checked : el.getAttribute('aria-checked') === 'true');

const isRealOption = (o: HTMLOptionElement) => !isPlaceholderText(o.label || o.text) && !(o.value === '' && o.index === 0);

/** The current answer, or null if the question has not been answered. */
export function readValue(f: PageField): FieldValue | null {
  if (f.radios) {
    const on = f.radios.find((r) => isChecked(r.el));
    if (!on) return null;
    const value = isInput(on.el) && on.el.value !== 'on' ? on.el.value : on.label;
    return { value, display: on.label || value };
  }
  if (f.type === 'checkbox') return isChecked(f.el) ? { value: 'true', display: 'Checked' } : { value: 'false', display: 'Unchecked' };
  if (isSelect(f.el)) {
    const chosen = Array.from(f.el.selectedOptions).filter(isRealOption);
    if (!chosen.length) return null;
    return { value: chosen.map((o) => o.value).join('\n'), display: chosen.map((o) => squash(o.label || o.text)).join(', ') };
  }
  const text = f.type === 'combobox' ? readDropdown(f) : (f.el as HTMLInputElement).value;
  return text.trim() ? { value: text, display: text } : null;
}

/** True when the value is what the page itself started with, not something the user entered. */
export function isPageDefault(f: PageField): boolean {
  if (isTouched(f) || f.type === 'combobox') return false;
  if (f.radios) return f.radios.some((r) => isInput(r.el) && r.el.checked && r.el.defaultChecked);
  if (isSelect(f.el)) {
    const initial = Array.from(f.el.options).filter((o) => o.defaultSelected);
    const now = Array.from(f.el.selectedOptions);
    return initial.length ? now.every((o) => initial.includes(o)) : now.every((o) => o.index === 0);
  }
  if (f.type === 'checkbox') return !isInput(f.el) || f.el.checked === f.el.defaultChecked;
  return (f.el as HTMLInputElement).value === (f.el as HTMLInputElement).defaultValue;
}

export function readOptions(f: PageField): FieldOption[] | undefined {
  let options: FieldOption[] | undefined;
  if (isSelect(f.el)) options = Array.from(f.el.options).filter(isRealOption).map((o) => ({ value: o.value, label: squash(o.label || o.text) }));
  if (f.radios) options = f.radios.map((r) => ({ value: isInput(r.el) && r.el.value !== 'on' ? r.el.value : r.label, label: r.label }));
  return options?.length && options.length <= MAX_OPTIONS ? options : undefined;
}

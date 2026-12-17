import { normalizeValue } from '../shared/normalize';
import type { FieldRecord, SiteConfig } from '../shared/types';
import type { PageField } from './detect';
import { collectRoots, isInput, isOnScreen, safeQuery, sleep, squash, waitFor } from './dom';
import type { Outcome } from './fill';
import { setText } from './setters';
import { readValue } from './values';

const OPTION_SELECTOR = [
  '[role=option]', '.ant-select-item-option', '.ng-option', '.p-dropdown-item', '.p-select-option',
  '.el-select-dropdown__item', '.mat-option', '.multiselect__option',
].join(',');
const PLAIN_OPTION = 'li,div,span,a,button,p,td';

/** Presses the mouse on an element the way libraries expect (they variously listen to each of these). */
function press(el: HTMLElement): void {
  const r = el.getBoundingClientRect();
  const win = el.ownerDocument.defaultView ?? window;
  const init = { bubbles: true, cancelable: true, composed: true, button: 0, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
  const pointer = { ...init, pointerId: 1, pointerType: 'mouse', isPrimary: true };
  el.dispatchEvent(new win.PointerEvent('pointerdown', { ...pointer, buttons: 1 }));
  el.dispatchEvent(new win.MouseEvent('mousedown', { ...init, buttons: 1, detail: 1 }));
  if (el.tabIndex >= 0) el.focus({ preventScroll: true });
  el.dispatchEvent(new win.PointerEvent('pointerup', pointer));
  el.dispatchEvent(new win.MouseEvent('mouseup', { ...init, detail: 1 }));
  el.click();
}

function key(el: HTMLElement, name: string): void {
  const win = el.ownerDocument.defaultView ?? window;
  for (const type of ['keydown', 'keyup']) el.dispatchEvent(new win.KeyboardEvent(type, { key: name, code: name, bubbles: true, cancelable: true, composed: true }));
}

const isOpen = (el: Element) => el.getAttribute('aria-expanded') === 'true';
const optionText = (el: Element) => normalizeValue(el.getAttribute('aria-label') && !el.textContent?.trim() ? el.getAttribute('aria-label')! : el.textContent ?? '');
/** Options may carry a small note beside the label; the label comes first. */
const says = (el: Element, wanted: string) => optionText(el) === wanted || (el.children.length > 1 && normalizeValue(el.children[0].textContent ?? '') === wanted);
const isDisabled = (el: Element) => el.getAttribute('aria-disabled') === 'true' || /(?:^|[-_ ])disabled(?:$|[-_ ])/i.test(el.className?.toString() ?? '');
/** Never click something that would navigate away. */
const navigates = (el: Element) => { const href = el.closest('a[href]')?.getAttribute('href') ?? '#'; return !/^(?:#|javascript:)/i.test(href); };

/** Opens a custom dropdown, finds the option whose text is exactly the saved answer, clicks it and verifies. */
export async function chooseFromDropdown(f: PageField, record: FieldRecord, config: SiteConfig): Promise<Outcome> {
  const wanted = normalizeValue(record.displayValue || record.value);
  const typedText = squash(record.displayValue || record.value);
  const trigger = f.el;
  const root = trigger.getRootNode() as Document | ShadowRoot;
  const roots = collectRoots();
  const all = (selector: string) => roots.flatMap((r) => safeQuery(r, selector));

  const known = () => {
    if (config.optionSelector) return all(config.optionSelector).filter(isOnScreen);
    const ids = `${trigger.getAttribute('aria-controls') ?? ''} ${trigger.getAttribute('aria-owns') ?? ''}`.split(/\s+/).filter(Boolean);
    const owned = ids.flatMap((id) => { const list = root.getElementById?.(id); return list ? safeQuery(list, OPTION_SELECTOR) : []; }).filter(isOnScreen);
    return owned.length ? owned : all(OPTION_SELECTOR).filter(isOnScreen);
  };
  const plain = () => all(PLAIN_OPTION).filter((el) => el.textContent!.length < 400 && optionText(el) === wanted && isOnScreen(el));

  const alreadyOpen = isOpen(trigger);
  const visibleBefore = new Set<Element>([...(alreadyOpen ? [] : known()), ...plain()]);
  const options = () => known().filter((el) => !visibleBefore.has(el));
  const find = (): HTMLElement[] => {
    const hits = options().filter((el) => says(el, wanted));
    if (hits.length || options().length) return hits;
    // No recognisable option markup: use elements that appeared after opening and say exactly this.
    const fresh = plain().filter((el) => !visibleBefore.has(el));
    return fresh.filter((el) => !fresh.some((o) => o !== el && el.contains(o)));
  };
  const firstHit = () => { const h = find(); return h.length ? h : null; };

  const close = () => {
    if (isOpen(trigger)) key(trigger, 'Escape');
    else if (!trigger.hasAttribute('aria-expanded') && !isInput(trigger) && options().length) press(trigger);
    trigger.blur();
  };

  if (!alreadyOpen) {
    press(trigger);
    if (!(await waitFor(() => find().length || options().length || isOpen(trigger), 500))) key(trigger, 'ArrowDown');
  }
  await waitFor(() => find().length || options().length, 700);
  let hits = firstHit() ?? (await waitFor(firstHit, 250));

  const editable = isInput(trigger) && !trigger.readOnly;
  if (!hits && editable) {
    // Searchable: narrow the list by typing. Server-side searches can take a moment.
    setText(trigger, typedText);
    hits = await waitFor(firstHit, 2500);
    if (!hits) { setText(trigger, ''); await sleep(150); }
  }
  if (!hits) hits = await scrollToFind(options, firstHit);

  const empty = !options().length;
  if (!hits) { close(); return { status: 'retry', waiting: empty, detail: `“${typedText}” is not in this dropdown’s list` }; }
  if (hits.length > 1) { close(); return { status: 'failed', detail: `“${typedText}” appears more than once in the list` }; }
  const target = hits[0];
  if (isDisabled(target)) { close(); return { status: 'retry', detail: `“${typedText}” is disabled` }; }
  if (navigates(target)) { close(); return { status: 'failed', detail: 'The option is a link to another page' }; }

  target.scrollIntoView({ block: 'nearest' });
  press(target);
  const matches = () => normalizeValue(readValue(f)?.display ?? '') === wanted;
  await waitFor(matches, 800);
  if (isOpen(trigger)) key(trigger, 'Escape');
  trigger.blur();
  await sleep(60); // some libraries clear unaccepted text on blur
  return matches() ? { status: 'ok' } : { status: 'failed', detail: 'The dropdown did not accept the choice' };
}

/** Long lists are often virtualised: only the rows in view exist in the page. */
async function scrollToFind(options: () => HTMLElement[], firstHit: () => HTMLElement[] | null): Promise<HTMLElement[] | null> {
  let box = options()[0]?.parentElement ?? null;
  while (box && !(box.scrollHeight > box.clientHeight + 4 && /auto|scroll|hidden/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
  if (!box || box === document.body || box === document.documentElement) return null;
  box.scrollTop = 0;
  for (let i = 0; i < 300; i++) {
    await sleep(25);
    const hit = firstHit();
    if (hit) return hit;
    const before = box.scrollTop;
    box.scrollTop = before + Math.max(40, box.clientHeight * 0.75);
    if (box.scrollTop <= before) return null;
  }
  return null;
}

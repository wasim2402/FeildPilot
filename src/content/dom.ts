/** Low-level DOM helpers. Elements may live in same-origin iframes, so never use `instanceof`. */

export const HOST_ID = 'fieldpilot-root';

export const tag = (el: Element): string => el.tagName.toUpperCase();
export const isInput = (el: Element): el is HTMLInputElement => tag(el) === 'INPUT';
export const isSelect = (el: Element): el is HTMLSelectElement => tag(el) === 'SELECT';
export const isTextarea = (el: Element): el is HTMLTextAreaElement => tag(el) === 'TEXTAREA';

/** Like querySelectorAll / closest / matches, but a user-supplied selector that is invalid matches nothing. */
export function safeQuery(root: ParentNode, selector: string | undefined): HTMLElement[] {
  if (!selector) return [];
  try { return Array.from(root.querySelectorAll<HTMLElement>(selector)); } catch { return []; }
}
export function safeClosest(el: Element, selector: string | undefined): HTMLElement | null {
  if (!selector) return null;
  try { return el.closest<HTMLElement>(selector); } catch { return null; }
}

/** The document plus every reachable same-origin iframe and open shadow root. */
export function collectRoots(doc: Document = document): (Document | ShadowRoot)[] {
  const roots: (Document | ShadowRoot)[] = [];
  const visit = (root: Document | ShadowRoot) => {
    roots.push(root);
    for (const el of Array.from(root.querySelectorAll('*'))) {
      if (el.id === HOST_ID) continue;
      if (el.shadowRoot) visit(el.shadowRoot);
      if (tag(el) === 'IFRAME' || tag(el) === 'FRAME') {
        try {
          const inner = (el as HTMLIFrameElement).contentDocument;
          if (inner?.body && isVisible(el)) visit(inner);
        } catch { /* cross-origin */ }
      }
    }
  };
  visit(doc);
  return roots;
}

export function isVisible(el: Element): boolean {
  if (typeof el.checkVisibility === 'function') return el.checkVisibility({ visibilityProperty: true });
  // jsdom fallback
  for (let n: Element | null = el; n; n = n.parentElement) {
    const s = n.ownerDocument.defaultView?.getComputedStyle(n);
    if (s?.display === 'none' || (n === el && s?.visibility === 'hidden')) return false;
  }
  return true;
}

/** Visible and actually taking up space, inside containers that do too. */
export function isOnScreen(el: Element): boolean {
  if (!isVisible(el)) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  // Ant Design keeps a zero-size accessibility copy of its option list.
  const list = el.closest('[role=listbox]');
  if (!list || list === el) return true;
  const l = list.getBoundingClientRect();
  return l.width > 1 && l.height > 1;
}

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'INPUT', 'SELECT', 'TEXTAREA', 'OPTION', 'BUTTON', 'IFRAME', 'DATALIST']);
const SKIP_SELECTOR = [
  '[aria-hidden=true]', '[role=alert]', '[role=status]', '[role=tooltip]', '[role=img]', '[role=listbox]', '[role=combobox]', '[aria-live]',
  '.error', '.invalid-feedback', '.field-validation-error', '.help-block', '.form-text', '.tooltip',
  '.select2-container', '.chosen-container', '.bootstrap-select',
].join(',');

/** Visible text of a node, ignoring controls, icons, validation messages and help text. */
export function textOf(node: Node | null | undefined, skip?: (el: Element) => boolean): string {
  if (!node) return '';
  if (node.nodeType === 3) return node.textContent ?? '';
  if (node.nodeType !== 1 && node.nodeType !== 11) return '';
  if (node.nodeType === 1) {
    const el = node as Element;
    if (SKIP_TAGS.has(tag(el)) || el.id === HOST_ID || el.matches(SKIP_SELECTOR) || skip?.(el) || !isVisible(el)) return '';
    if (tag(el) === 'BR') return ' ';
  }
  let out = '';
  for (const child of Array.from(node.childNodes)) {
    const t = textOf(child, skip);
    if (t) out += child.nodeType === 1 && !isInline(child as Element) ? ` ${t} ` : t;
  }
  return out;
}

const INLINE = new Set(['A', 'ABBR', 'B', 'BDI', 'BIG', 'CODE', 'EM', 'FONT', 'I', 'MARK', 'SMALL', 'SPAN', 'STRONG', 'SUB', 'SUP', 'U']);
export const isInline = (el: Element): boolean => INLINE.has(tag(el));

export const squash = (s: string): string => s.replace(/[​﻿]/g, '').replace(/\s+/g, ' ').trim();

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Polls until `fn` returns something truthy, or gives up after `timeout` ms. */
export async function waitFor<T>(fn: () => T | null | undefined | false, timeout: number, step = 40): Promise<T | null> {
  const end = Date.now() + timeout;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() >= end) return null;
    await sleep(step);
  }
}

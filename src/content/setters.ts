import { isTextarea } from './dom';

/** Fires an event the page's own listeners (including React's and jQuery's) will receive. */
export function fire(el: Element, type: string): void {
  const win = el.ownerDocument.defaultView ?? window;
  el.dispatchEvent(type === 'input' ? new win.InputEvent('input', { bubbles: true, composed: true, inputType: 'insertReplacementText' }) : new win.Event(type, { bubbles: true }));
}

/** Sets text through the native property setter, so frameworks that shadow `value` notice the change. */
export function setText(el: HTMLInputElement | HTMLTextAreaElement, text: string): void {
  const win = (el.ownerDocument.defaultView ?? window) as Window & typeof globalThis;
  const proto = isTextarea(el) ? win.HTMLTextAreaElement.prototype : win.HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, text);
  fire(el, 'input');
}

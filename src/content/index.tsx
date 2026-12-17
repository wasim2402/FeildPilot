import { createRoot } from 'react-dom/client';
import { send, type PermissionsChanged } from '../shared/messages';
import css from '../shared/ui.css?inline';
import { HOST_ID } from './dom';
import { Toolbar } from './Toolbar';
import { trackUserInput } from './values';

function mount(): void {
  if (document.contentType !== 'text/html') return;
  // A toolbar left behind by a previous version of the extension can no longer do anything.
  document.getElementById(HOST_ID)?.remove();

  const host = document.createElement('div');
  host.id = HOST_ID;
  host.style.cssText = 'all: initial !important; position: fixed !important; inset: auto 0 0 auto !important; width: 0 !important; height: 0 !important; z-index: 2147483647 !important;';
  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = css;
  const app = document.createElement('div');
  shadow.append(style, app);
  // The page should not react to clicks on the toolbar (e.g. by closing its own menus or dialogs).
  for (const type of ['pointerdown', 'mousedown', 'click', 'keydown', 'focusin']) host.addEventListener(type, (e) => e.stopPropagation());

  const stopTracking = trackUserInput(window);
  const root = createRoot(app);
  document.documentElement.append(host);
  root.render(<Toolbar />);

  // Some apps replace the whole document body on navigation.
  const keepAlive = setInterval(() => { if (!host.isConnected && !document.getElementById(HOST_ID)) document.documentElement.append(host); }, 1000);

  const onMessage = (msg: PermissionsChanged) => {
    if (msg.type !== 'permissionsChanged') return;
    void send({ type: 'isEnabled' }).then((enabled) => {
      if (enabled) return;
      clearInterval(keepAlive);
      stopTracking();
      chrome.runtime.onMessage.removeListener(onMessage);
      root.unmount();
      host.remove();
    });
  };
  chrome.runtime.onMessage.addListener(onMessage);
}

mount();

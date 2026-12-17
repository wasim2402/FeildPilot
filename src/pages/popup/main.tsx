import { Settings } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { send } from '../../shared/messages';
import '../../shared/ui.css';
import { useDark, useStore } from '../../shared/useStore';

interface Site { origin: string; host: string; pattern: string; builtIn: boolean }

function Popup() {
  const store = useStore();
  const dark = useDark(store?.prefs.theme);
  const [site, setSite] = useState<Site | null | undefined>();
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    void (async () => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const url = tab?.url ? new URL(tab.url) : null;
      if (!url || !/^https?:$/.test(url.protocol)) { setSite(null); return; }
      const s = { origin: url.origin, host: url.host, pattern: `${url.protocol}//${url.hostname}/*`, builtIn: false };
      s.builtIn = !!chrome.runtime.getManifest().host_permissions?.includes(s.pattern);
      setEnabled(await chrome.permissions.contains({ origins: [s.pattern] }));
      setSite(s);
    })();
  }, []);

  // The service worker reacts to the permission change, because Chrome may close this popup first.
  const toggle = async () => {
    if (!site) return;
    if (enabled) { if (await chrome.permissions.remove({ origins: [site.pattern] })) setEnabled(false); }
    else if (await chrome.permissions.request({ origins: [site.pattern] })) setEnabled(true);
  };

  if (!store || site === undefined) return <div className="h-[120px] w-[300px]" />;
  const count = site ? store.sites[site.origin]?.fields.length ?? 0 : 0;
  return (
    <div className={dark ? 'dark' : ''}>
      <main className="w-[300px] bg-white p-4 font-sans text-sm text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100">
        <div className="flex items-center justify-between">
          <h1 className="text-base font-semibold">FieldPilot</h1>
          <button type="button" className="btn btn-ghost btn-icon" aria-label="Settings" title="Settings" onClick={() => void send({ type: 'openSettings', siteKey: site?.origin }).then(() => window.close())}><Settings size={15} aria-hidden /></button>
        </div>
        {site ? (
          <>
            <p className="mt-2 break-all font-medium">{site.host}</p>
            <p className="mt-0.5 text-zinc-600 dark:text-zinc-400">
              {enabled ? (count ? `${count} question${count === 1 ? '' : 's'} remembered. Use the toolbar on the page.` : 'Ready. Answer some questions on the page, then click Remember.') : 'FieldPilot is off here and cannot see this site.'}
            </p>
            {!(site.builtIn && enabled) && <button type="button" className={`btn mt-3 w-full ${enabled ? '' : 'btn-primary'}`} onClick={() => void toggle()}>{enabled ? 'Turn off on this site' : 'Turn on for this site'}</button>}
          </>
        ) : <p className="mt-2 text-zinc-600 dark:text-zinc-400">Open the website you want to fill, then click this icon again.</p>}
      </main>
    </div>
  );
}

createRoot(document.getElementById('app')!).render(<Popup />);

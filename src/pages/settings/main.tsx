import { Download, Search, Trash2, Upload } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { send } from '../../shared/messages';
import { normalizeValue } from '../../shared/normalize';
import type { FieldRecord, Prefs, SiteConfig, Store } from '../../shared/types';
import '../../shared/ui.css';
import { useDark, useStore } from '../../shared/useStore';

type Edit = Pick<FieldRecord, 'value' | 'displayValue' | 'aliases'>;
type Notice = { text: string; bad?: boolean };

const TYPE_NAMES: Record<FieldRecord['type'], string> = {
  text: 'Text', number: 'Number', textarea: 'Long text', email: 'Email', tel: 'Phone', url: 'Link', date: 'Date', 'datetime-local': 'Date and time',
  time: 'Time', month: 'Month', week: 'Week', select: 'Dropdown', multiselect: 'Multi-select', combobox: 'Custom dropdown', checkbox: 'Checkbox', radio: 'Radio',
};
const hostOf = (key: string) => { try { return new URL(key).host; } catch { return key; } };
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

function App() {
  const store = useStore();
  const dark = useDark(store?.prefs.theme);
  useEffect(() => { document.documentElement.classList.toggle('dark', dark); document.documentElement.style.colorScheme = dark ? 'dark' : 'light'; }, [dark]);
  return <div className="min-h-screen bg-white font-sans text-base text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">{store && <Dashboard store={store} />}</div>;
}

function Dashboard({ store }: { store: Store }) {
  const keys = Object.keys(store.sites).sort();
  const [picked, setPicked] = useState(() => new URLSearchParams(location.search).get('site') ?? '');
  const siteKey = keys.includes(picked) ? picked : keys[0] ?? '';
  const fields = store.sites[siteKey]?.fields ?? [];
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [query, setQuery] = useState('');
  const [notice, setNotice] = useState<Notice | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const changed = fields.filter((f) => edits[f.id]);
  useEffect(() => {
    if (!changed.length) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [changed.length]);
  useEffect(() => {
    if (!notice || notice.bad) return;
    const t = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(t);
  }, [notice]);

  const run = async (fn: () => Promise<string | void>) => {
    try { const text = await fn(); if (text) setNotice({ text }); } catch (e) { setNotice({ text: message(e), bad: true }); }
  };
  const edit = (f: FieldRecord, patch: Partial<Edit>) => setEdits((all) => {
    const before: Edit = all[f.id] ?? { value: f.value, displayValue: f.displayValue, aliases: f.aliases };
    const next = { ...before, ...patch };
    const { [f.id]: _old, ...rest } = all;
    const same = next.value === f.value && next.displayValue === f.displayValue && (next.aliases ?? []).join('\n') === (f.aliases ?? []).join('\n');
    return same ? rest : { ...rest, [f.id]: next };
  });
  const save = () => run(async () => {
    await send({ type: 'saveFields', siteKey, fields: changed.map((f) => ({ ...f, ...edits[f.id] })) });
    setEdits({});
    return `Saved ${changed.length} change${changed.length === 1 ? '' : 's'}`;
  });
  const exportBackup = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(store, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `fieldpilot-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const importBackup = (file: File) => run(async () => {
    let data: unknown;
    try { data = JSON.parse(await file.text()); } catch { throw new Error('This file is not valid JSON, so nothing was imported.'); }
    const { count } = await send({ type: 'import', data });
    return `Imported ${count} question${count === 1 ? '' : 's'}`;
  });

  const shown = useMemo(() => {
    const q = normalizeValue(query);
    return q ? fields.filter((f) => normalizeValue(`${f.question} ${f.displayValue} ${f.section ?? ''} ${(f.aliases ?? []).join(' ')}`).includes(q)) : fields;
  }, [fields, query]);

  return (
    <main className="mx-auto max-w-[880px] px-5 pb-24 pt-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold tracking-tight">Saved answers</h1>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn" onClick={() => fileInput.current?.click()}><Upload size={14} aria-hidden />Import</button>
          <button type="button" className="btn" onClick={exportBackup} disabled={!keys.length}><Download size={14} aria-hidden />Export</button>
          <input ref={fileInput} type="file" accept="application/json,.json" hidden data-testid="import-file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importBackup(f); }} />
        </div>
      </header>

      {notice && <p role="status" className={`mt-4 rounded-md border px-3 py-2 text-sm ${notice.bad ? 'border-red-300 text-red-800 dark:border-red-900 dark:text-red-300' : 'border-brand-300 text-brand-700 dark:border-brand-900 dark:text-brand-300'}`}>{notice.text}</p>}

      {!fields.length && keys.length <= 1 ? (
        <section className="mt-10 max-w-[520px]">
          <h2 className="text-lg font-semibold">No answers saved yet</h2>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-zinc-700 dark:text-zinc-300">
            <li>Open your website and click the FieldPilot icon in Chrome’s toolbar.</li>
            <li>Click “Turn on for this site”.</li>
            <li>Answer the questions on a page, then click Remember.</li>
          </ol>
        </section>
      ) : (
        <>
          <div className="mt-5 flex flex-wrap items-center gap-2">
            {keys.length > 1 ? (
              <select aria-label="Website" className="field max-w-[280px]" value={siteKey} onChange={(e) => { if (!changed.length || confirm('Discard your unsaved changes?')) { setEdits({}); setPicked(e.target.value); } }}>
                {keys.map((k) => <option key={k} value={k}>{hostOf(k)} ({store.sites[k].fields.length})</option>)}
              </select>
            ) : <p className="text-sm text-zinc-600 dark:text-zinc-400">{fields.length} answer{fields.length === 1 ? "" : "s"} on {hostOf(siteKey)}</p>}
            <div className="relative ml-auto w-full sm:w-[280px]">
              <Search size={14} aria-hidden className="pointer-events-none absolute left-2.5 top-[9px] text-zinc-500" />
              <input type="search" className="field pl-8" placeholder="Search questions and answers" aria-label="Search questions and answers" value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
          </div>

          <ul className="mt-3 divide-y divide-zinc-200 border-y border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
            {shown.map((f) => (
              <Row key={f.id} field={f} edit={edits[f.id]} onEdit={(p) => edit(f, p)} onDelete={() => run(async () => {
                await send({ type: 'deleteField', siteKey, id: f.id });
                setEdits(({ [f.id]: _gone, ...rest }) => rest);
                return 'Question deleted';
              })} />
            ))}
          </ul>
          {!shown.length && <p className="py-6 text-sm text-zinc-600 dark:text-zinc-400">{query ? `Nothing matches “${query}”.` : 'No answers saved for this website.'}</p>}
        </>
      )}

      <Options store={store} siteKey={siteKey} run={run} />

      {changed.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 border-t border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
          <div className="mx-auto flex max-w-[880px] items-center gap-2 px-5 py-3">
            <p className="mr-auto text-sm">{changed.length} unsaved change{changed.length === 1 ? '' : 's'}</p>
            <button type="button" className="btn" onClick={() => setEdits({})}>Discard</button>
            <button type="button" className="btn btn-primary" onClick={() => void save()}>Save changes</button>
          </div>
        </div>
      )}
    </main>
  );
}

function Row({ field: f, edit, onEdit, onDelete }: { field: FieldRecord; edit?: Edit; onEdit: (p: Partial<Edit>) => void; onDelete: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const now = { ...f, ...edit };
  const [aliasText, setAliasText] = useState<string | null>(null);
  useEffect(() => { if (!edit) setAliasText(null); }, [edit]);
  return (
    <li data-testid="row" className="grid grid-cols-1 gap-x-4 gap-y-2 py-3 sm:grid-cols-[minmax(0,1fr)_280px_32px]">
      <div className="min-w-0">
        <p className="break-words font-medium">{f.question}</p>
        <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-400">{TYPE_NAMES[f.type]}{f.scoped && f.section ? ` in “${f.section}”` : ''}{edit && <span className="text-brand-700 dark:text-brand-400"> · Edited</span>}</p>
        <details className="mt-1 text-xs">
          <summary className="inline-block cursor-pointer rounded text-zinc-600 dark:text-zinc-400">Other wordings{f.aliases?.length ? ` (${f.aliases.length})` : ''}</summary>
          <textarea className="field mt-1 h-16 py-1.5" aria-label={`Other wordings for ${f.question}`} placeholder="One per line. Use this when another page asks the same question differently."
            value={aliasText ?? (now.aliases ?? []).join('\n')} onChange={(e) => { setAliasText(e.target.value); onEdit({ aliases: e.target.value.split('\n').map((s) => s.trim()).filter(Boolean) }); }} />
        </details>
      </div>
      <ValueEditor field={now} onEdit={onEdit} />
      {confirming ? (
        <div className="flex gap-2 sm:col-span-3 sm:justify-end" role="group" aria-label="Confirm delete">
          <button type="button" className="btn" onClick={() => setConfirming(false)}>Keep</button>
          <button type="button" className="btn btn-danger" autoFocus onClick={onDelete}>Delete question</button>
        </div>
      ) : <button type="button" className="btn btn-ghost btn-icon btn-danger" aria-label={`Delete ${f.question}`} title="Delete" onClick={() => setConfirming(true)}><Trash2 size={15} aria-hidden /></button>}
    </li>
  );
}

function ValueEditor({ field: f, onEdit }: { field: FieldRecord; onEdit: (p: Partial<Edit>) => void }) {
  const label = `Answer for ${f.question}`;
  const text = (value: string) => onEdit({ value, displayValue: value });
  if (f.type === 'checkbox') {
    return (
      <select className="field" aria-label={label} value={f.value} onChange={(e) => onEdit({ value: e.target.value, displayValue: e.target.value === 'true' ? 'Checked' : 'Unchecked' })}>
        <option value="true">Checked</option><option value="false">Unchecked</option>
      </select>
    );
  }
  if (f.type === 'multiselect' && f.options) {
    const on = new Set(f.value.split('\n'));
    return (
      <div role="group" aria-label={label} className="max-h-[150px] space-y-1 overflow-y-auto rounded-md border border-zinc-300 p-2 text-sm dark:border-zinc-700">
        {f.options.map((o) => (
          <label key={o.value} className="flex items-center gap-2"><input type="checkbox" checked={on.has(o.value)} onChange={(e) => {
            const next = f.options!.filter((x) => (x.value === o.value ? e.target.checked : on.has(x.value)));
            if (next.length) onEdit({ value: next.map((x) => x.value).join('\n'), displayValue: next.map((x) => x.label).join(', ') });
          }} />{o.label}</label>
        ))}
      </div>
    );
  }
  if (f.options?.length) {
    // Options are addressed by position, because labels or values alone can repeat.
    const i = f.options.findIndex((o) => o.value === f.value && o.label === f.displayValue);
    return (
      <select className="field" aria-label={label} value={i} onChange={(e) => { const o = f.options![Number(e.target.value)]; if (o) onEdit({ value: o.value, displayValue: o.label }); }}>
        {i < 0 && <option value={-1}>{f.displayValue}</option>}
        {f.options.map((o, n) => <option key={n} value={n}>{o.label}</option>)}
      </select>
    );
  }
  if (f.type === 'textarea') return <textarea className="field h-16 py-1.5" aria-label={label} value={f.value} onChange={(e) => text(e.target.value)} />;
  const inputType = ['number', 'date', 'datetime-local', 'time', 'month', 'week'].includes(f.type) ? f.type : 'text';
  return <input className="field" aria-label={label} type={inputType} step="any" value={f.value} onChange={(e) => text(e.target.value)} />;
}

function Options({ store, siteKey, run }: { store: Store; siteKey: string; run: (fn: () => Promise<string | void>) => Promise<void> }) {
  const [confirming, setConfirming] = useState(false);
  const saved = store.sites[siteKey]?.config;
  const [config, setConfig] = useState<SiteConfig>(saved ?? {});
  useEffect(() => setConfig(saved ?? {}), [siteKey, JSON.stringify(saved)]);
  const setPrefs = (prefs: Partial<Prefs>) => void run(async () => { await send({ type: 'setPrefs', prefs }); });
  const total = Object.values(store.sites).reduce((n, s) => n + s.fields.length, 0);

  const saveConfig = () => run(async () => {
    const clean = Object.fromEntries(Object.entries(config).map(([k, v]) => [k, v?.trim()]).filter(([, v]) => v)) as SiteConfig;
    for (const v of Object.values(clean)) { try { document.createDocumentFragment().querySelector(v); } catch { throw new Error(`“${v}” is not a valid CSS selector.`); } }
    await send({ type: 'setConfig', siteKey, config: clean });
    return 'Detection settings saved';
  });
  const selector = (key: keyof SiteConfig, label: string, hint: string) => (
    <Line label={label} hint={hint}><input className="field font-mono" aria-label={label} spellCheck={false} value={config[key] ?? ''} onChange={(e) => setConfig({ ...config, [key]: e.target.value })} /></Line>
  );

  return (
    <section className="mt-12">
      <h2 className="text-lg font-semibold">Preferences</h2>
      <div className="mt-2 divide-y divide-zinc-200 dark:divide-zinc-800">
        <Line label="Theme">
          <select className="field" aria-label="Theme" value={store.prefs.theme} onChange={(e) => setPrefs({ theme: e.target.value as Prefs['theme'] })}>
            <option value="system">Match system</option><option value="light">Light</option><option value="dark">Dark</option>
          </select>
        </Line>
        <Line label="When a field already has an answer">
          <select className="field" aria-label="When a field already has an answer" value={store.prefs.overwrite ? 'replace' : 'keep'} onChange={(e) => setPrefs({ overwrite: e.target.value === 'replace' })}>
            <option value="replace">Replace it with the saved answer</option><option value="keep">Leave it as it is</option>
          </select>
        </Line>
        <Line label="Clear all memory" hint="Deletes every saved answer on every website. Export a backup first if you may need them.">
          {confirming ? (
            <div className="flex gap-2">
              <button type="button" className="btn" onClick={() => setConfirming(false)}>Keep</button>
              <button type="button" className="btn btn-danger" onClick={() => { setConfirming(false); void run(async () => { await send({ type: 'clearAll' }); return 'All saved answers were deleted'; }); }}>Delete all {total}</button>
            </div>
          ) : <button type="button" className="btn btn-danger" disabled={!total} onClick={() => setConfirming(true)}>Clear all memory</button>}
        </Line>
      </div>
      {siteKey && (
        <details className="mt-6">
          <summary className="cursor-pointer rounded text-sm font-medium">Detection settings for {hostOf(siteKey)}</summary>
          <p className="mt-2 max-w-[600px] text-sm text-zinc-600 dark:text-zinc-400">Only needed if FieldPilot misses or misreads something on this website. Each box takes a CSS selector.</p>
          <div className="mt-1 divide-y divide-zinc-200 dark:divide-zinc-800">
            {selector('dropdownSelector', 'Custom dropdowns', 'The element you click to open the list')}
            {selector('optionSelector', 'Dropdown options', 'One choice in the opened list')}
            {selector('questionSelector', 'Question text', 'The question inside each question block')}
            {selector('ignoreSelector', 'Ignore', 'Parts of the page FieldPilot should skip')}
          </div>
          <button type="button" className="btn mt-3" onClick={() => void saveConfig()}>Save detection settings</button>
        </details>
      )}
    </section>
  );
}

const Line = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => (
  <div className="grid grid-cols-1 items-center gap-x-4 gap-y-2 py-3 sm:grid-cols-[minmax(0,1fr)_280px]">
    <div><p className="text-sm font-medium">{label}</p>{hint && <p className="mt-0.5 max-w-[480px] text-xs text-zinc-600 dark:text-zinc-400">{hint}</p>}</div>
    <div>{children}</div>
  </div>
);

createRoot(document.getElementById('app')!).render(<App />);

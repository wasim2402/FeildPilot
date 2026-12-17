// Mirrors the structure of the PM-AJAY portal's Format III(A) page as published in its front-end code on
// 17 December 2026: same nesting, roles, placeholders and read-only behaviour, with made-up questions.
// The real page has not been seen with a login.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';

interface Option { value: string; label: string; note?: string }

function Dropdown({ options, value, onChange, disabled, hint, placeholder = 'Select an option' }: { options: Option[]; value: string; onChange: (v: string) => void; disabled?: boolean; hint?: string; placeholder?: string }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node) && !pop.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, []);
  const shown = options.filter((o) => o.label.toLowerCase().includes(search.toLowerCase()));
  return (
    <div>
      <div ref={box} className="relative">
        <button type="button" disabled={disabled} aria-haspopup="listbox" aria-expanded={open} title={options.find((o) => o.value === value)?.label} onClick={() => setOpen(!open)}
          onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); }}>
          <span className="block truncate">{options.find((o) => o.value === value)?.label || placeholder}</span><img alt="" />
        </button>
        {open && !disabled && createPortal(
          <div ref={pop} style={{ position: 'fixed', left: 400, top: 60, background: '#fff', border: '1px solid', zIndex: 9999 }}>
            {options.length >= 8 && <div><input type="text" value={search} placeholder="Search..." aria-label="Search..." onChange={(e) => setSearch(e.target.value)} /></div>}
            {shown.length ? <ul role="listbox" style={{ maxHeight: 320, overflow: 'auto' }}>{shown.map((o) => (
              <li key={o.value}><button type="button" role="option" aria-selected={o.value === value} onClick={() => { onChange(o.value); setOpen(false); }}><span>{o.label}</span>{o.note && <span>{o.note}</span>}</button></li>
            ))}</ul> : <div>No results found</div>}
          </div>, document.body)}
      </div>
      <p aria-live="polite">{hint}</p>
    </div>
  );
}

const Labelled = ({ label, required, children }: { label: string; required?: boolean; children: ReactNode }) => <div><label>{label}{required && <span>*</span>}</label>{children}</div>;
const opts = (...labels: string[]): Option[] => labels.map((l, i) => ({ value: String(i + 1), label: l }));

/** Options that arrive from the server after the parent is chosen. */
function useOptions(parent: string, labels: string[]): { options: Option[]; loading: boolean } {
  const [state, set] = useState({ for: '', options: [] as Option[] });
  useEffect(() => { if (!parent) return; const t = setTimeout(() => set({ for: parent, options: opts(...labels) }), 500); return () => clearTimeout(t); }, [parent]);
  return { options: state.for === parent ? state.options : [], loading: !!parent && state.for !== parent };
}

interface Q { id: string; text: string; kind: 'yesno' | 'number' | 'auto' | 'names'; showIf?: string }
const INDICATORS: { id: string; name: string; list: Q[] }[] = [
  { id: '1.1', name: 'Households with a toilet', list: [
    { id: 'a', text: 'Does the household have a toilet?', kind: 'yesno' },
    { id: 'b', text: 'Is the toilet in use?', kind: 'yesno', showIf: 'a' },
    { id: 'c', text: 'Number of eligible persons', kind: 'number' },
    { id: 'd', text: 'Total gap', kind: 'auto' }] },
  { id: '1.2', name: 'Households with tap water', list: [
    { id: 'e', text: 'Does the household have a tap connection?', kind: 'yesno' },
    { id: 'f', text: 'Number of eligible persons', kind: 'number' },
    { id: 'g', text: 'Names of persons without access', kind: 'names' }] },
];

function Page() {
  const [block, setBlock] = useState('');
  const [gp, setGp] = useState('');
  const [village, setVillage] = useState('');
  const [category, setCategory] = useState('');
  const [household, setHousehold] = useState('');
  const [domain, setDomain] = useState('');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const gps = useOptions(block, ['Rampur GP', 'Sitapur GP']);
  const villages = useOptions(gp, Array.from({ length: 12 }, (_, i) => `Village ${i + 1}`));
  useEffect(() => { (window as any).state = { block, gp, village, category, household, domain, answers }; });
  const head = { '1': 'Person One', '2': 'Person Two' }[household] ?? '';
  const set = (id: string, v: string) => setAnswers((a) => ({ ...a, [id]: v }));
  const input = (q: Q) => {
    const v = answers[q.id] ?? '';
    if (q.kind === 'yesno') return <div><select value={v} onChange={(e) => set(q.id, e.target.value)}><option value="">-- Select --</option><option value="Yes">Yes</option><option value="No">No</option></select><p aria-live="polite" /></div>;
    if (q.kind === 'auto') return <div><input type="text" readOnly value="7" placeholder="Auto-calculated" /><p aria-live="polite">Auto-calculated from the answers above</p></div>;
    if (q.kind === 'names') return <div className="space-y-2">{[1, 2].map((n) => <div key={n}><div><input type="text" placeholder={`Name ${n}`} value={answers[q.id + n] ?? ''} onChange={(e) => set(q.id + n, e.target.value)} /></div></div>)}</div>;
    return <div><input type="text" inputMode="numeric" placeholder="Numeric value" value={v} onChange={(e) => set(q.id, e.target.value.replace(/\D/g, ''))} /><p aria-live="polite" /></div>;
  };
  return (
    <div>
      <h1>Format – III(A): Household Level Data</h1>
      <div><h2>Household Details</h2><div>
        <Labelled label="State" required><input readOnly value="Uttar Pradesh" /></Labelled>
        <Labelled label="Block" required><Dropdown options={[{ value: '', label: '---Select Block---' }, ...opts('North', 'South')]} value={block} onChange={(v) => { setBlock(v); setGp(''); setVillage(''); }} /></Labelled>
        <Labelled label="Gram Panchayat" required><Dropdown options={gps.options} value={gp} disabled={!block || gps.loading} placeholder={gps.loading ? 'Loading gram panchayats…' : undefined} onChange={(v) => { setGp(v); setVillage(''); }} /></Labelled>
        <Labelled label="Village" required><Dropdown options={villages.options.map((o) => ({ ...o, note: 'Phase I' }))} value={village} disabled={!gp} onChange={setVillage} hint={villages.loading ? 'Loading…' : ''} /></Labelled>
        <Labelled label="Category" required><Dropdown options={opts('SC', 'Other')} value={category} onChange={setCategory} /></Labelled>
        <Labelled label="Household ID" required><Dropdown options={opts('HH-1', 'HH-2')} value={household} onChange={(v) => { setHousehold(v); setAnswers({}); }} /></Labelled>
        <Labelled label="Name of Head of Household" required><input value={head} readOnly={!!household} onChange={() => undefined} /></Labelled>
        <Labelled label="Mobile No. (Optional)"><input id="mobile" type="tel" /></Labelled>
        <Labelled label="Domain" required><Dropdown options={opts('Health', 'Education')} value={domain} onChange={setDomain} /></Labelled>
      </div></div>
      {domain && <div><h2>Household Questions</h2><div>{INDICATORS.map((i) => (
        <div key={i.id}><p>{i.id} – {i.name}</p><p role="status">Not submitted yet</p><div><table>
          <thead><tr><th>S.No.</th><th>Particulars</th><th>Status / No. / Name</th></tr></thead>
          <tbody>{i.list.filter((q) => !q.showIf || answers[q.showIf] === 'Yes').map((q, n) => <tr key={q.id}><td>{n + 1}</td><td>{q.text} <span>*</span></td><td data-q={q.id}>{input(q)}</td></tr>)}</tbody>
        </table></div></div>))}</div></div>}
      <button type="button" onClick={() => { (window as any).submitted = true; }}>Submit</button>
    </div>
  );
}
document.body.insertAdjacentHTML('beforeend', '<div id="uw-main" class="ux4g-accessibility-uwaw"><label><input type="checkbox" role="switch" checked> Dark Mode</label></div>');
createRoot(document.getElementById('app')!).render(<Page />);

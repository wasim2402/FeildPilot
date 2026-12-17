// Controlled React inputs and real component libraries. ?v=a starts answered, ?v=b starts empty and reordered.
import { Autocomplete, Checkbox, FormControl, FormControlLabel, InputLabel, MenuItem, Select as MuiSelect, TextField } from '@mui/material';
import { Select as AntSelect } from 'antd';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import ReactSelect from 'react-select';
import AsyncSelect from 'react-select/async';

const A = new URLSearchParams(location.search).get('v') !== 'b';
const list = (...names: string[]) => names.map((n, i) => ({ value: String(i + (A ? 1 : 50)), label: n }));
const crops = list('Wheat', 'Rice', 'Maize');
const blocks = list('North', 'South', 'East');
const villages = Array.from({ length: 300 }, (_, i) => ({ value: `v${i}`, label: `Village ${i}` }));
const pick = <T extends { label: string }>(l: T[], label: string) => (A ? l.find((x) => x.label === label)! : null);

function PlainDropdown({ options, initial }: { options: string[]; initial: string }) {
  // No ARIA, and a <button> that would submit the form: a typical hand-made dropdown.
  const [open, setOpen] = useState(false);
  const [v, setV] = useState(initial);
  return (
    <div className="custom-dropdown" style={{ width: 220, position: 'relative' }}>
      <button className="dropdown-toggle" id="plain" onClick={() => setOpen(!open)}>{v || 'Select an option'}</button>
      {open && <ul className="menu" style={{ background: '#eee', margin: 0 }}>{options.map((o) => <li key={o} onClick={() => { setV(o); setOpen(false); }}>{o}</li>)}</ul>}
    </div>
  );
}

const Row = ({ q, children }: { q: string; children: ReactNode }) => <div className="question" style={{ margin: '12px 0', maxWidth: 420 }}><div className="q-title">{q}</div>{children}</div>;

function App() {
  const [name, setName] = useState(A ? 'Ram Kumar' : '');
  const [age, setAge] = useState(A ? '42' : '');
  const [gender, setGender] = useState(A ? 'm' : '');
  const [ok, setOk] = useState(A);
  const [crop, setCrop] = useState(pick(crops, 'Rice'));
  const [remote, setRemote] = useState(pick(blocks, 'South'));
  const [soil, setSoil] = useState(A ? 'Clay' : '');
  const [source, setSource] = useState<string | null>(A ? 'Canal' : null);
  const [ant, setAnt] = useState<string | undefined>(A ? 'v2' : undefined);
  const [long, setLong] = useState<string | undefined>(A ? 'v250' : undefined);
  const submitted = useRef(false);
  useEffect(() => { (window as any).state = { name, age, gender, ok, crop: crop?.label, remote: remote?.label, soil, source, ant, long }; });

  const rows = [
    <Row key="1" q="Head of family name"><input id="name" value={name} onChange={(e) => setName(e.target.value)} /></Row>,
    <Row key="2" q="Age of head"><input id="age" type="number" value={age} onChange={(e) => setAge(e.target.value)} /></Row>,
    <Row key="3" q="Gender">
      <label><input type="radio" checked={gender === 'm'} onChange={() => setGender('m')} />Male</label>
      <label><input type="radio" checked={gender === 'f'} onChange={() => setGender('f')} />Female</label></Row>,
    <Row key="4" q="Main crop"><ReactSelect options={crops} value={crop} onChange={setCrop} /></Row>,
    <Row key="5" q="Block"><AsyncSelect value={remote} onChange={setRemote} loadOptions={(s) => new Promise((r) => setTimeout(() => r(blocks.filter((b) => b.label.toLowerCase().includes(s.toLowerCase()))), 700))} /></Row>,
    <div key="6" style={{ margin: '16px 0', width: 300 }}><FormControl fullWidth><InputLabel id="soil-l">Soil type</InputLabel>
      <MuiSelect labelId="soil-l" label="Soil type" value={soil} onChange={(e) => setSoil(e.target.value)}>{['Sandy', 'Clay', 'Loam'].map((s) => <MenuItem key={s} value={s}>{s}</MenuItem>)}</MuiSelect></FormControl></div>,
    <div key="7" style={{ margin: '16px 0', width: 300 }}><Autocomplete options={['Canal', 'Tube well', 'Rain']} value={source} onChange={(_, v) => setSource(v)} renderInput={(p) => <TextField {...p} label="Irrigation source" />} /></div>,
    <Row key="8" q="Ward"><AntSelect style={{ width: 300 }} placeholder="Choose ward" options={villages.slice(0, 5)} value={ant} onChange={setAnt} /></Row>,
    <Row key="9" q="Habitation"><AntSelect style={{ width: 300 }} placeholder="Choose habitation" options={villages} value={long} onChange={setLong} /></Row>,
    <Row key="10" q="House type"><PlainDropdown options={['Kutcha', 'Pucca']} initial={A ? 'Pucca' : ''} /></Row>,
    <FormControlLabel key="11" control={<Checkbox checked={ok} onChange={(e) => setOk(e.target.checked)} />} label="Family consents to survey" />,
  ];
  return <form onSubmit={(e) => { e.preventDefault(); submitted.current = true; (window as any).submitted = true; }}><h2>Household {A ? 'A' : 'B'}</h2>{A ? rows : [...rows].reverse()}</form>;
}
createRoot(document.getElementById('app')!).render(<App />);

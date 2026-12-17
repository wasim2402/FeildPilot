import { BookmarkPlus, Check, GripVertical, LoaderCircle, Settings, WandSparkles, X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { matchFields } from '../shared/matching';
import { send } from '../shared/messages';
import type { ReportItem, SiteMemory } from '../shared/types';
import { useDark, useStore } from '../shared/useStore';
import { scan } from './detect';
import { fillPage } from './fill';
import { capture } from './remember';
import { shouldResume, watchForReload } from './resume';

interface Report { title: string; note?: string; items: ReportItem[]; good: boolean }

const plural = (n: number, word = 'field') => `${n} ${word}${n === 1 ? '' : 's'}`;
const MARGIN = 12;

function friendly(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  return /context invalidated|Receiving end/i.test(m) ? 'FieldPilot was updated. Refresh this page to keep using it.' : m;
}

export function Toolbar() {
  const store = useStore();
  const dark = useDark(store?.prefs.theme);
  const site: SiteMemory | undefined = store?.sites[location.origin];
  const hasMemory = !!site?.fields.length;
  const [busy, setBusy] = useState<'remember' | 'fill' | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const count = useMatchCount(site, busy !== null);
  const drag = useDrag(store?.prefs.toolbar);

  useEffect(() => {
    if (!report?.good) return;
    const t = setTimeout(() => setReport(null), 6000);
    return () => clearTimeout(t);
  }, [report]);

  const remember = async () => {
    setBusy('remember');
    try {
      const c = capture(site?.config);
      const aside = [
        c.unanswered && `${plural(c.unanswered)} left blank`,
        c.sensitive && `${plural(c.sensitive, 'private field')} ignored`,
        c.perRecord && `${plural(c.perRecord)} specific to this record not saved`,
        c.unlabeled && `${plural(c.unlabeled)} without a readable question`,
      ].filter(Boolean).join(', ');
      if (c.peoplePage) {
        setReport({ title: 'Nothing saved from this page', note: 'It lists individual people, so every answer belongs to one person.', items: [], good: false });
        return;
      }
      if (!c.fields.length) {
        setReport({ title: 'Nothing to remember yet', note: aside ? `${aside}. Answer some questions first.` : 'Answer some questions on this page, then click Remember.', items: c.skipped, good: false });
        return;
      }
      const r = await send({ type: 'remember', fields: c.fields });
      const kept = r.kept.map((question): ReportItem => ({ question, status: 'skipped', detail: 'Page default left untouched, so your saved answer was kept' }));
      const breakdown = [r.added.length && `${r.added.length} new`, r.updated.length && `${r.updated.length} updated`, r.unchanged.length && `${r.unchanged.length} unchanged`].filter(Boolean).join(', ');
      const n = r.added.length + r.updated.length + r.unchanged.length;
      const items = [...c.skipped, ...kept];
      setReport({ title: `Remembered ${plural(n)} successfully`, note: [breakdown, aside].filter(Boolean).join('. '), items, good: !items.length });
    } catch (e) {
      setReport({ title: 'Could not remember this page', note: friendly(e), items: [], good: false });
    } finally { setBusy(null); }
  };

  const fill = async () => {
    if (!site || !store) return;
    setBusy('fill');
    setReport(null);
    const stopWatching = watchForReload();
    try {
      const { items, unmatched } = await fillPage(site.fields, store.prefs, site.config);
      const ok = items.filter((i) => i.status === 'ok').length;
      const same = items.filter((i) => i.status === 'same').length;
      const bad = items.length - ok - same;
      const note = [same && `${same} already correct`, bad && `${bad} not filled`, unmatched && `${plural(unmatched, 'question')} not in memory`].filter(Boolean).join(', ');
      if (!items.length) setReport({ title: 'No saved answers match this page', note: 'Answer the questions here, then click Remember.', items, good: false });
      else setReport({ title: ok || bad ? `Filled ${plural(ok)}` : 'Everything is already filled', note, items, good: !bad });
    } catch (e) {
      setReport({ title: 'Could not fill this page', note: friendly(e), items: [], good: false });
    } finally { stopWatching(); setBusy(null); }
  };

  const resumed = useRef(false);
  useEffect(() => {
    if (!store || resumed.current) return;
    resumed.current = true;
    if (shouldResume()) void fill();
  }, [store]);

  const openSettings = () => void send({ type: 'openSettings' }).catch((e) => setReport({ title: 'Could not open settings', note: friendly(e), items: [], good: false }));

  if (!store) return null;
  return (
    <div className={dark ? 'dark' : ''}>
      <div ref={drag.ref} style={drag.style} className="fixed z-10 font-sans text-sm text-zinc-900 dark:text-zinc-100">
        {report && <ReportCard report={report} below={drag.nearTop} alignLeft={drag.nearLeft} onClose={() => setReport(null)} />}
        <div role="toolbar" aria-label="FieldPilot" className="flex items-center gap-1 rounded-xl border border-zinc-200 bg-white p-1 shadow-float dark:border-zinc-700 dark:bg-zinc-900">
          <div {...drag.handle} title="Drag to move" className="flex h-8 w-5 cursor-grab touch-none items-center justify-center text-zinc-400 active:cursor-grabbing dark:text-zinc-500">
            <GripVertical size={14} aria-hidden />
          </div>
          <button type="button" className="btn btn-ghost" disabled={!!busy} onClick={remember} title="Save the answers on this page">
            {busy === 'remember' ? <LoaderCircle size={15} className="animate-spin" aria-hidden /> : <BookmarkPlus size={15} aria-hidden />}Remember
          </button>
          {hasMemory && (
            <button type="button" className="btn btn-primary" disabled={!!busy} onClick={fill} title={count ? `${plural(count)} on this page can be filled` : 'No saved answers match this page yet'}>
              {busy === 'fill' ? <LoaderCircle size={15} className="animate-spin" aria-hidden /> : <WandSparkles size={15} aria-hidden />}
              {busy === 'fill' ? 'Filling' : 'Fill'}
              {!busy && count > 0 && <span data-testid="match-count" className="rounded-full bg-white/20 px-1.5 text-xs tabular-nums">{count}</span>}
            </button>
          )}
          <button type="button" className="btn btn-ghost btn-icon" onClick={openSettings} title="Settings" aria-label="Settings"><Settings size={15} aria-hidden /></button>
        </div>
      </div>
    </div>
  );
}

function ReportCard({ report, below, alignLeft, onClose }: { report: Report; below: boolean; alignLeft: boolean; onClose: () => void }) {
  const problems = report.items.filter((i) => i.status === 'failed' || i.status === 'skipped');
  const good = report.items.filter((i) => i.status === 'ok' || i.status === 'same');
  return (
    <div role="status" data-testid="report" className={`absolute w-[320px] max-w-[calc(100vw-24px)] animate-rise rounded-xl border border-zinc-200 bg-white shadow-float dark:border-zinc-700 dark:bg-zinc-900 ${below ? 'top-full mt-2' : 'bottom-full mb-2'} ${alignLeft ? 'left-0' : 'right-0'}`}>
      <div className="flex items-start gap-2 p-3">
        {report.good && <Check size={16} className="mt-px shrink-0 text-brand-600 dark:text-brand-400" aria-hidden />}
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{report.title}</p>
          {report.note && <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-400">{report.note}</p>}
        </div>
        <button type="button" onClick={onClose} aria-label="Close report" className="focusable -m-1 rounded p-1 text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"><X size={14} aria-hidden /></button>
      </div>
      {problems.length > 0 && <Items items={problems} />}
      {good.length > 0 && (
        <details className="border-t border-zinc-200 dark:border-zinc-700">
          <summary className="cursor-pointer rounded px-3 py-2 text-xs text-zinc-600 dark:text-zinc-400">Show filled answers</summary>
          <Items items={good} />
        </details>
      )}
    </div>
  );
}

const Items = ({ items }: { items: ReportItem[] }) => (
  <ul className="max-h-[200px] space-y-2 overflow-y-auto overscroll-contain border-t border-zinc-200 px-3 py-2 text-xs dark:border-zinc-700">
    {items.map((i, n) => (
      <li key={n} data-status={i.status}>
        <p className="break-words font-medium">{i.question}</p>
        <p className="break-words text-zinc-600 dark:text-zinc-400">{i.detail}</p>
      </li>
    ))}
  </ul>
);

/** How many questions on the page have a saved answer. Follows dynamic pages. */
function useMatchCount(site: SiteMemory | undefined, paused: boolean): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!site?.fields.length) { setCount(0); return; }
    if (paused) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = () => {
      timer = undefined;
      if (document.hidden) return;
      setCount(matchFields(scan(site.config).fields, site.fields).filter((m) => m.status === 'match').length);
    };
    const queue = () => { timer ??= setTimeout(run, 600); };
    run();
    const mo = new MutationObserver(queue);
    mo.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden', 'disabled'] });
    document.addEventListener('visibilitychange', queue);
    return () => { mo.disconnect(); clearTimeout(timer); document.removeEventListener('visibilitychange', queue); };
  }, [site, paused]);
  return count;
}

/** Dragging by the handle. Position is kept as a distance from the bottom-right corner. */
function useDrag(saved: { x: number; y: number } | undefined) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: 20, y: 20 });
  const [view, setView] = useState({ w: innerWidth, h: innerHeight });
  const start = useRef<{ px: number; py: number; x: number; y: number } | null>(null);

  const clamp = useCallback((p: { x: number; y: number }) => {
    const { offsetWidth: w = 260, offsetHeight: h = 42 } = ref.current ?? {};
    return { x: Math.max(MARGIN, Math.min(p.x, innerWidth - w - MARGIN)), y: Math.max(MARGIN, Math.min(p.y, innerHeight - h - MARGIN)) };
  }, []);

  useLayoutEffect(() => { if (saved && !start.current) setPos(clamp(saved)); }, [saved?.x, saved?.y, clamp]);
  useEffect(() => {
    const onResize = () => { setView({ w: innerWidth, h: innerHeight }); setPos(clamp); };
    addEventListener('resize', onResize);
    return () => removeEventListener('resize', onResize);
  }, [clamp]);

  const end = () => {
    if (!start.current) return;
    start.current = null;
    void send({ type: 'setPrefs', prefs: { toolbar: pos } }).catch(() => undefined);
  };
  const handle = {
    onPointerDown: (e: ReactPointerEvent) => { (e.currentTarget as Element).setPointerCapture(e.pointerId); start.current = { px: e.clientX, py: e.clientY, ...pos }; },
    onPointerMove: (e: ReactPointerEvent) => { const s = start.current; if (s) setPos(clamp({ x: s.x - (e.clientX - s.px), y: s.y - (e.clientY - s.py) })); },
    onPointerUp: end,
    onPointerCancel: end,
  };
  return { ref, handle, style: { right: pos.x, bottom: pos.y }, nearTop: pos.y > view.h / 2, nearLeft: pos.x > view.w - 360 };
}

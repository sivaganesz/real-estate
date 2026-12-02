import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { AlarmClock, ArrowRight, CalendarClock, Check, Columns3, Flame, MoreHorizontal, Table2, RotateCcw, TrendingDown, TrendingUp, Trophy, Users, X } from 'lucide-react';
import { ACTIVITY_LABEL, CALL_OUTCOMES, HOT_SCORE, LEAD_SOURCE_LABEL, LOST_REASONS, OPEN_STAGES, SEGMENT_LABEL, STAGE_META, formatINR, scoreBand, type ActivityType, type Stage } from '@estate/shared';
import { api, ApiError, qs } from '../lib/api';
import { useAuth } from '../lib/auth';
import { STAGE_TONE, type Lead } from '../lib/leads';
import { priceLabel, type Property } from '../lib/property';
import type { Deal } from '../lib/deals';
import { Avatar, Button, ErrorNote, Input, Modal, PageLoader, Segmented, Select, Textarea } from '../components/ui';
import { LeadTable, type SortState } from '../components/LeadTable';
import { DealDrawer } from '../components/DealDrawer';
import { AssignControl } from '../components/WorkBits';
import { STAGE_DOT, ScoreRing, budgetText, daysFromToday, shortDate, whatAndWhere } from '../components/leadBits';
import { useToast } from '../components/toast';
import { leadSlots, views } from '../slots-leads';

type Column = { stage: Stage; label: string; entry: string; leads: Lead[] };
type Need = 'conversation' | 'requirement' | 'visit' | 'property' | 'reason' | 'booking' | 'reopen';

export function useMove(onNeed: (lead: Lead, to: Stage, need: Need, message: string) => void) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: ({ lead, to, extra }: { lead: Lead; to: Stage; extra?: object }) => api.post<{ lead: Lead }>(`/pipeline/move/${lead.id}`, { to, ...extra }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['leads'] });
      void qc.invalidateQueries({ queryKey: ['board'] });
      void qc.invalidateQueries({ queryKey: ['lead', r.lead.id] });
      void qc.invalidateQueries({ queryKey: ['timeline', r.lead.id] });
      void qc.invalidateQueries({ queryKey: ['insights'] });
      toast(`${r.lead.name} → ${STAGE_META[r.lead.stage].label}`);
    },
    onError: (e, v) => {
      if (e instanceof ApiError && e.status === 422) onNeed(v.lead, v.to, (e.details as { need: Need }).need, e.message);
      else toast(e instanceof Error ? e.message : 'Could not move', 'error');
    },
  });
}

type Insights = { total: number; booked: number; overallRate: number; funnel: { stage: Stage; label: string; count: number }[]; weakest: { from: string; to: string; rate: number } | null; stuck: { label: string; stuck: number; open: number }[]; lostReasons: { reason: string; count: number }[]; lostAt: { stage: string; count: number }[] };
type Focus = 'all' | 'overdue' | 'today' | 'hot' | 'stuck' | 'none';

const isToday = (l: Lead) => !l.overdue && !!l.nextAction?.dueAt && daysFromToday(l.nextAction.dueAt) === 0;
const FOCUS: { key: Focus; label: string; test: (l: Lead) => boolean; dot?: string }[] = [
  { key: 'all', label: 'All', test: () => true },
  { key: 'overdue', label: 'Overdue', test: (l) => l.overdue, dot: 'bg-rose-500' },
  { key: 'today', label: 'Due today', test: isToday, dot: 'bg-amber-500' },
  { key: 'hot', label: 'Hot', test: (l) => l.score >= HOT_SCORE, dot: 'bg-emerald-500' },
  { key: 'stuck', label: 'Stuck', test: (l) => l.stale, dot: 'bg-orange-500' },
  { key: 'none', label: 'No next step', test: (l) => !l.nextAction, dot: 'bg-slate-400' },
];

/** Sale budgets only (rent is per month, so it would mislead in a total). */
const valueOf = (leads: Lead[]) => leads.reduce((t, l) => t + (l.requirement.purpose && l.requirement.purpose !== 'sale' ? 0 : (l.requirement.budgetMax ?? l.requirement.budgetMin ?? 0)), 0);

/**
 * The pipeline: how leads flow through the stages, then one lane per stage.
 * Drag a card onto another lane (or use its "Move to" menu) to move it; if
 * something is missing for that stage, it asks for exactly that.
 */
export function PipelineBoard({ owner, q }: { owner: string; q: string }) {
  const { can } = useAuth();
  const [gate, setGate] = useState<{ lead: Lead; to: Stage; need: Need; message: string } | null>(null);
  const [dragging, setDragging] = useState<Lead | null>(null);
  const [over, setOver] = useState<Stage | null>(null);
  const [focus, setFocus] = useState<Focus>('all');
  const [flash, setFlash] = useState<Stage | null>(null);
  const [phoneStage, setPhoneStage] = useState<Stage>('new');
  const [sort, setSort] = useState<SortState>(null);
  // Board (lanes you drag between) or Table (one row per lead, "Move to…" on hover). Phones always get the lanes.
  const [params, setParams] = useSearchParams();
  const table = params.get('board') === 'table';
  const setParam = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) (v ? next.set(k, v) : next.delete(k));
    setParams(next, { replace: true });
  };
  // The Board shows every stage as a lane, so the stage filter belongs to the Table view only.
  const setTable = (on: boolean) => setParam(on ? { board: 'table' } : { board: null, stage: null });
  const rawStage = params.get('stage') as Stage | null;
  const stage = table && rawStage && OPEN_STAGES.includes(rawStage) ? rawStage : null;
  const b = useQuery({ queryKey: ['board', owner, q], queryFn: () => api.get<{ columns: Column[] }>(`/pipeline/board${qs({ owner, q })}`) });
  const ins = useQuery({ queryKey: ['insights', owner], queryFn: () => api.get<Insights>(`/pipeline/insights${qs({ owner: owner && owner !== 'none' ? owner : undefined })}`) });
  const move = useMove((lead, to, need, message) => setGate({ lead, to, need, message }));
  if (b.isLoading) return <PageLoader />;

  const cols = (b.data?.columns ?? []).map((c) => ({ ...c, leads: [...c.leads].sort((x, y) => y.score - x.score) }));
  const col = (s: Stage) => cols.find((c) => c.stage === s);
  const open = cols.filter((c) => OPEN_STAGES.includes(c.stage));
  const openLeads = open.flatMap((c) => c.leads);
  // The Table view's stages: one when the stage filter is set, else all open ones. The chip counts follow it.
  const tableCols = stage ? open.filter((c) => c.stage === stage) : open;
  const chipLeads = table ? tableCols.flatMap((c) => c.leads) : openLeads;
  const test = FOCUS.find((f) => f.key === focus)!.test;

  /** Moving is the same from a drop or a menu: lost asks why, everything else tries and asks for what's missing. */
  const moveTo = (lead: Lead, to: Stage) => {
    if (lead.stage === to) return;
    if (to === 'lost') setGate({ lead, to: 'lost', need: 'reason', message: 'Why was it lost?' });
    else move.mutate({ lead, to });
  };
  const dropProps = (s: Stage) => ({
    onDragOver: (e: React.DragEvent) => {
      e.preventDefault();
      setOver(s);
    },
    onDragLeave: () => setOver(null),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setOver(null);
      if (dragging) moveTo(dragging, s);
      setDragging(null);
    },
  });
  const dragProps = (l: Lead) => ({
    draggable: true,
    onDragStart: () => setDragging(l),
    onDragEnd: () => setDragging(null),
  });
  const jump = (s: Stage) => {
    if (OPEN_STAGES.includes(s)) setPhoneStage(s);
    // In the Table view (when it is showing) go to that stage's rows; otherwise to its lane.
    const rows = table ? document.getElementById(`rows-${s}`) : null;
    (rows?.offsetParent ? rows : document.getElementById(`lane-${s}`))?.scrollIntoView({ behavior: 'smooth', block: rows?.offsetParent ? 'start' : 'center' });
    setFlash(s);
    window.setTimeout(() => setFlash(null), 1600);
  };

  return (
    <div className="space-y-4">
      {col('booked') && col('lost') && (
        <Outcomes
          booked={col('booked')!}
          lost={col('lost')!}
          open={openLeads}
          insights={ins.data}
          over={dragging && over && dragging.stage !== over ? over : null}
          flash={flash}
          drop={dropProps}
          drag={dragProps}
          dragging={dragging}
          compare={!owner && !q}
          onStuck={() => {
            setFocus('stuck');
            document.getElementById('board-list')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }}
          onJump={jump}
        />
      )}
      <FlowPanel cols={cols} open={openLeads} insights={ins.data} onPick={jump} />

      <div id="board-list" className="flex scroll-mt-24 flex-wrap items-center gap-2">
        <div className="-mx-1 flex max-w-full gap-1 overflow-x-auto px-1" role="group" aria-label="Show">
          {FOCUS.map((f) => {
            const n = chipLeads.filter(f.test).length;
            const on = focus === f.key;
            return (
              <button
                key={f.key}
                aria-pressed={on}
                onClick={() => setFocus(f.key)}
                className={clsx('flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition', on ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900')}
              >
                {f.dot && <span className={clsx('h-1.5 w-1.5 rounded-full', f.dot)} />}
                {f.label}
                <span className={on ? 'text-white/60' : 'text-slate-400'}>{n}</span>
              </button>
            );
          })}
        </div>
        <p className="ml-auto hidden text-xs text-slate-400 2xl:block">{table ? 'Hover a row and use Move to… to change its stage.' : 'Drag a card to another column, or use its ⋯ menu.'}</p>
        {table && (
          <Select
            aria-label="Filter by stage"
            value={stage ?? ''}
            onChange={(e) => setParam({ stage: e.target.value || null })}
            className={clsx('ml-auto hidden h-9 w-auto py-1.5 text-sm lg:block 2xl:ml-0', stage && 'border-brand-600 bg-brand-50 text-brand-800')}
          >
            <option value="">All stages ({openLeads.length})</option>
            {open.map((c) => (
              <option key={c.stage} value={c.stage}>
                {c.label} ({c.leads.length})
              </option>
            ))}
          </Select>
        )}
        <Segmented
          className={clsx('hidden lg:inline-flex', table ? 'ml-0' : 'ml-auto 2xl:ml-0')}
          value={table ? 'table' : 'board'}
          onChange={(v) => setTable(v === 'table')}
          options={[
            { value: 'board', label: <span className="inline-flex items-center gap-1.5"><Columns3 className="h-3.5 w-3.5" />Board</span> },
            { value: 'table', label: <span className="inline-flex items-center gap-1.5"><Table2 className="h-3.5 w-3.5" />Table</span> },
          ]}
        />
      </div>

      {/* Table view, from 1024 px: one group per stage, in pipeline order. */}
      {table && (
        <section className="hidden rounded-3xl border border-slate-200/80 bg-white shadow-card lg:block" aria-label="Pipeline as a table">
          <LeadTable
            groups={tableCols.map((c) => {
              const shown = c.leads.filter(test);
              const value = valueOf(shown);
              return { key: c.stage, id: `rows-${c.stage}`, label: c.label, dot: STAGE_DOT[STAGE_TONE[c.stage]], items: shown, note: value ? formatINR(value) : undefined };
            })}
            sort={sort}
            onSort={setSort}
            showOwner={can('lead.viewAll')}
            canAssign={can('lead.assign')}
            onMove={moveTo}
          />
        </section>
      )}

      <div className={clsx('space-y-4', table && 'lg:hidden')}>
      {/* Phones: one stage at a time. */}
      <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 md:hidden" role="tablist" aria-label="Stage">
        {open.map((c) => (
          <button
            key={c.stage}
            role="tab"
            aria-selected={phoneStage === c.stage}
            onClick={() => setPhoneStage(c.stage)}
            className={clsx('flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium', phoneStage === c.stage ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-600')}
          >
            <span className={clsx('h-1.5 w-1.5 rounded-full', STAGE_DOT[STAGE_TONE[c.stage]])} />
            {c.label}
            <span className={phoneStage === c.stage ? 'text-white/60' : 'text-slate-400'}>{c.leads.filter(test).length}</span>
          </button>
        ))}
      </div>

      <div id="board-columns" className="grid scroll-mt-24 items-start gap-3 md:auto-cols-[minmax(14.1333rem,1fr)] md:grid-flow-col md:overflow-x-auto md:pb-1">
      {open.map((c) => {
        const shown = c.leads.filter(test);
        return (
          <Lane
            key={c.stage}
            c={c}
            shown={shown}
            filtered={focus !== 'all'}
            over={over === c.stage && dragging?.stage !== c.stage}
            flash={flash === c.stage}
            phone={phoneStage === c.stage}
            drop={dropProps(c.stage)}
          >
            {shown.map((l) => (
              <LeadCard key={l.id} l={l} showOwner={can('lead.viewAll')} dragging={dragging?.id === l.id} drag={dragProps(l)} onMove={(to) => moveTo(l, to)} />
            ))}
          </Lane>
        );
      })}
      </div>
      </div>

      <DropBar dragging={dragging} over={over} drop={dropProps} />

      {gate && <MoveDialog {...gate} onClose={() => setGate(null)} onRetry={(extra) => move.mutateAsync({ lead: gate.lead, to: gate.to, extra }).then(() => setGate(null))} />}
    </div>
  );
}

/* ───────────────────────── Flow panel ───────────────────────── */

const FLOW_STAGES: Stage[] = ['new', 'contacted', 'qualified', 'visit', 'negotiation', 'booked'];

/** Soft tints per stage tone: lane headers and the flow steps. */
const TONE_SOFT: Record<string, { bg: string; text: string; bar: string }> = {
  blue: { bg: 'bg-sky-50', text: 'text-sky-700', bar: 'from-sky-400 to-sky-500' },
  slate: { bg: 'bg-slate-100/70', text: 'text-slate-700', bar: 'from-slate-400 to-slate-500' },
  brand: { bg: 'bg-brand-50', text: 'text-brand-700', bar: 'from-brand-400 to-brand-500' },
  ai: { bg: 'bg-ai-50', text: 'text-ai-700', bar: 'from-ai-500 to-ai-600' },
  amber: { bg: 'bg-amber-50', text: 'text-amber-800', bar: 'from-amber-400 to-amber-500' },
  green: { bg: 'bg-emerald-50', text: 'text-emerald-700', bar: 'from-emerald-400 to-emerald-500' },
  red: { bg: 'bg-rose-50', text: 'text-rose-700', bar: 'from-rose-400 to-rose-500' },
};
const soft = (s: Stage) => TONE_SOFT[STAGE_TONE[s]];

/** Stripes for the drop-off: leads that reached the step before but not this one. */
const HATCH = 'bg-rose-50/70 bg-[repeating-linear-gradient(135deg,rgb(244_63_94/0.28)_0_2px,transparent_2px_7px)]';

/**
 * How leads flow, as a modern funnel (the style of product-analytics tools):
 * one gradient bar per stage for the leads that reached it in 90 days, a striped
 * rose block above it for the ones that dropped off since the step before, and
 * the % that moved on floating on each join. The biggest drop is called out.
 * Under each bar: who is there today and their budgets. Click a stage for its lane.
 */
function FlowPanel({ cols, insights: d, onPick }: { cols: Column[]; open: Lead[]; insights?: Insights; onPick: (s: Stage) => void }) {
  const funnel = FLOW_STAGES.map((s) => d?.funnel.find((f) => f.stage === s)?.count ?? 0);
  const top = Math.max(1, ...funnel);
  const now = FLOW_STAGES.map((s) => cols.find((c) => c.stage === s)?.leads ?? []);
  const rate = (i: number) => (funnel[i] ? Math.round((funnel[i + 1] / funnel[i]) * 100) : 0);
  const weakest = d?.weakest ? FLOW_STAGES.findIndex((s) => STAGE_META[s].label === d.weakest!.from) : -1;
  const lostOf = (s: Stage) => d?.lostAt.find((x) => x.stage === STAGE_META[s].label)?.count ?? 0;
  const pct = (n: number) => `${(n / top) * 100}%`;
  const drop = funnel.map((n, i) => (i ? Math.max(0, funnel[i - 1] - n) : 0));
  const biggest = drop.indexOf(Math.max(...drop));

  return (
    <section className="relative overflow-hidden rounded-3xl border border-slate-200/80 bg-white p-5 shadow-card">
      <span className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-emerald-200/30 blur-3xl" aria-hidden />
      <span className="pointer-events-none absolute -left-20 bottom-0 h-48 w-48 rounded-full bg-sky-200/25 blur-3xl" aria-hidden />
      <div className="relative mb-5 flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">How leads flow</h2>
          <p className="mt-0.5 text-xs text-slate-500">New leads in the last 90 days, step by step to booking.</p>
        </div>
        {d && (
          <div className="flex flex-wrap gap-2 text-xs">
            <span className="inline-flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-1.5 text-emerald-800 ring-1 ring-emerald-100">
              <Trophy className="h-3.5 w-3.5" />
              <b className="text-sm font-semibold tabular-nums">{d.overallRate}%</b> converted
            </span>
            <span className="inline-flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-1.5 text-slate-600 ring-1 ring-slate-200/70">
              <b className="text-sm font-semibold tabular-nums text-slate-900">
                {d.booked}/{d.total}
              </b>
              booked
            </span>
            {biggest > 0 && drop[biggest] > 0 && (
              <span className="inline-flex items-center gap-2 rounded-xl bg-rose-50 px-3 py-1.5 text-rose-700 ring-1 ring-rose-100">
                <TrendingDown className="h-3.5 w-3.5" />
                Biggest drop: {STAGE_META[FLOW_STAGES[biggest - 1]].label} → {STAGE_META[FLOW_STAGES[biggest]].label}
                <b className="font-semibold tabular-nums">−{drop[biggest]}</b>
              </span>
            )}
          </div>
        )}
      </div>

      <div className="relative -mx-5 overflow-x-auto px-5 pb-1">
        <ol className="grid min-w-[42rem] grid-cols-6 gap-3">
          {FLOW_STAGES.map((s, i) => {
            const lost = lostOf(s);
            const value = valueOf(now[i]);
            const share = Math.round((funnel[i] / top) * 100);
            return (
              <li key={s} className="relative">
                <button
                  type="button"
                  onClick={() => onPick(s)}
                  aria-label={`${STAGE_META[s].label}: ${funnel[i]} reached in 90 days (${share}% of the start)${drop[i] ? `, ${drop[i]} dropped off since the step before` : ''}${lost ? `, ${lost} lost here` : ''}, ${now[i].length} there today. Go to the lane.`}
                  className="group flex w-full flex-col rounded-2xl p-2 text-left outline-none transition hover:bg-slate-50/80 focus-visible:ring-2 focus-visible:ring-brand-500"
                >
                  <span className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
                    <span className={clsx('h-2 w-2 shrink-0 rounded-full', STAGE_DOT[STAGE_TONE[s]])} />
                    <span className="truncate">{STAGE_META[s].label}</span>
                  </span>
                  <span className="mt-1 flex items-baseline gap-1.5">
                    <span className="text-2xl font-semibold tracking-tight tabular-nums text-slate-900">{funnel[i]}</span>
                    <span className="text-[0.7333rem] font-medium tabular-nums text-slate-400">{share}%</span>
                  </span>

                  {/* The track: full height is everyone who started. */}
                  <span className="relative mt-3 block h-40 overflow-hidden rounded-xl bg-slate-100/80">
                    {drop[i] > 0 && (
                      <span
                        className={clsx('absolute inset-x-0 flex items-center justify-center border-t-2 border-dashed border-rose-300', HATCH)}
                        style={/* scan-ok: drop-off sits between this bar and the one before */ { bottom: pct(funnel[i]), height: pct(drop[i]) }}
                      >
                        {drop[i] / top > 0.12 && <span className="rounded-full bg-white/90 px-1.5 py-0.5 text-[0.6667rem] font-semibold tabular-nums text-rose-600 shadow-sm">−{drop[i]}</span>}
                      </span>
                    )}
                    <span
                      className={clsx(
                        'absolute inset-x-0 bottom-0 rounded-xl bg-gradient-to-t shadow-[inset_0_1px_0_rgb(255_255_255/0.35)] transition group-hover:brightness-110',
                        s === 'booked' ? 'from-emerald-600 to-emerald-400' : 'from-teal-700 via-teal-500 to-emerald-400',
                      )}
                      style={/* scan-ok: bar height is the count */ { height: pct(funnel[i]) }}
                    />
                  </span>

                  <span className="mt-3 flex items-center justify-between gap-1 text-[0.7333rem]">
                    <span className="text-slate-500">
                      <b className="text-sm font-semibold tabular-nums text-slate-900">{now[i].length}</b> today
                    </span>
                    {lost > 0 && (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-rose-50 px-1.5 py-0.5 font-medium text-rose-600" title={`${lost} lead${lost === 1 ? '' : 's'} closed as lost at ${STAGE_META[s].label} in 90 days`}>
                        <X className="h-3 w-3" />
                        {lost}
                      </span>
                    )}
                  </span>
                  <span className="truncate text-[0.6667rem] text-slate-400">{value ? formatINR(value) : s === 'booked' ? 'last 30 days' : 'No budgets'}</span>
                </button>

                {/* The % that moved on, floating on the join. */}
                {i < FLOW_STAGES.length - 1 && (
                  <span
                    className={clsx(
                      'pointer-events-none absolute -right-1.5 top-[8.5rem] z-10 inline-flex translate-x-1/2 items-center gap-0.5 rounded-full px-2 py-1 text-[0.7333rem] font-semibold tabular-nums shadow-pop ring-1',
                      i === weakest ? 'bg-rose-600 text-white ring-rose-700' : 'bg-white text-slate-700 ring-slate-200',
                    )}
                    title={`${rate(i)}% moved from ${STAGE_META[s].label} to ${STAGE_META[FLOW_STAGES[i + 1]].label}${i === weakest ? ' (the weakest step)' : ''}`}
                  >
                    {rate(i)}%
                    <ArrowRight className="h-3 w-3" />
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </div>

      <p className="relative mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.7333rem] text-slate-500">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-gradient-to-t from-teal-700 to-emerald-400" /> Reached the stage
        </span>
        <span className="flex items-center gap-1.5">
          <span className={clsx('h-2.5 w-2.5 rounded-sm ring-1 ring-rose-200', HATCH)} /> Dropped off since the step before
        </span>
        <span className="flex items-center gap-1.5">
          <X className="h-3 w-3 text-rose-500" /> Closed as lost there
        </span>
        <span className="flex items-center gap-1.5">
          <span className="rounded-full bg-rose-600 px-1.5 text-[0.6667rem] font-semibold text-white">%</span> Weakest step
        </span>
      </p>
    </section>
  );
}

/* ───────────────────────── Lanes ───────────────────────── */

type DropProps = { onDragOver: (e: React.DragEvent) => void; onDragLeave: () => void; onDrop: (e: React.DragEvent) => void };
type DragProps = { draggable: boolean; onDragStart: () => void; onDragEnd: () => void };

/** One stage as a column: what it holds at the top, its leads below. The whole column takes a drop. */
function Lane({ c, shown, filtered, over, flash, phone, drop, children }: { c: Column; shown: Lead[]; filtered: boolean; over: boolean; flash: boolean; phone: boolean; drop: DropProps; children: React.ReactNode }) {
  const avg = c.leads.length ? Math.round(c.leads.reduce((t, l) => t + l.score, 0) / c.leads.length) : 0;
  const stuck = c.leads.filter((l) => l.stale).length;
  const value = valueOf(c.leads);
  return (
    <section
      id={`lane-${c.stage}`}
      aria-label={`${c.label}, ${c.leads.length} lead${c.leads.length === 1 ? '' : 's'}`}
      {...drop}
      className={clsx(
        'min-w-0 scroll-mt-24 flex-col overflow-hidden rounded-3xl border bg-slate-100/60 transition',
        phone ? 'flex' : 'hidden md:flex',
        over ? 'border-brand-400 bg-brand-50/60 ring-4 ring-brand-100' : flash ? 'border-slate-300 ring-4 ring-slate-100' : 'border-slate-200/70',
      )}
    >
      <header className={clsx('px-4 pb-3 pt-3.5', soft(c.stage).bg)} title={c.entry}>
        <div className="flex items-center justify-between gap-2">
          <p className={clsx('flex min-w-0 items-center gap-2 text-sm font-semibold', soft(c.stage).text)}>
            <span className={clsx('h-2 w-2 shrink-0 rounded-full ring-4 ring-white/70', STAGE_DOT[STAGE_TONE[c.stage]])} />
            <span className="truncate">{c.label}</span>
          </p>
          <span className="shrink-0 rounded-full bg-white px-2.5 py-0.5 text-sm font-semibold tabular-nums text-slate-900 shadow-sm ring-1 ring-slate-900/5">
            {filtered ? shown.length : c.leads.length}
            {filtered && <span className="ml-0.5 text-xs font-medium text-slate-400">/{c.leads.length}</span>}
          </span>
        </div>
        <div className="mt-2.5 flex items-center justify-between gap-2 text-xs">
          <span className="truncate font-medium text-slate-700">{value ? formatINR(value) : <span className="font-normal text-slate-400">No budgets</span>}</span>
          {!!c.leads.length && (
            <span className="flex shrink-0 items-center gap-1.5 text-slate-500" title="Average lead score">
              Avg
              <span className="h-1.5 w-10 overflow-hidden rounded-full bg-white">
                <span className={clsx('block h-full rounded-full', avg >= HOT_SCORE ? 'bg-emerald-500' : avg >= 60 ? 'bg-blue-500' : 'bg-amber-400')} style={/* scan-ok: bar width is the score */ { width: `${avg}%` }} />
              </span>
              <span className="font-semibold tabular-nums text-slate-700">{avg}</span>
            </span>
          )}
        </div>
        {stuck > 0 && (
          <p className="mt-2 inline-flex items-center gap-1 rounded-full bg-white/80 px-2 py-0.5 text-[0.7333rem] font-medium text-amber-700 ring-1 ring-amber-200/70">
            <AlarmClock className="h-3 w-3" />
            {stuck} stuck too long
          </p>
        )}
      </header>
      <div className="flex flex-1 flex-col gap-2.5 p-2.5 md:max-h-[72vh] md:overflow-y-auto">
        {children}
        {!shown.length && (
          <p className={clsx('flex min-h-[8rem] items-center justify-center rounded-2xl border-2 border-dashed px-3 text-center text-xs', over ? 'border-brand-300 text-brand-700' : 'border-slate-200 text-slate-400')}>
            {filtered && c.leads.length ? 'None here for this filter' : over ? 'Drop to move here' : c.entry}
          </p>
        )}
      </div>
    </section>
  );
}

/** The next step as a small chip: red when overdue, amber today, grey later. */
function NextChip({ l }: { l: Lead }) {
  const due = l.nextAction?.dueAt;
  const base = 'inline-flex min-w-0 max-w-full items-center gap-1 rounded-md px-1.5 py-0.5 text-[0.7333rem] font-medium';
  if (!due) return <span className={clsx(base, 'bg-amber-50 text-amber-800')}>No next step</span>;
  const what = l.nextAction?.title ?? ACTIVITY_LABEL[l.nextAction?.type as ActivityType] ?? 'Follow-up';
  return (
    <span className={clsx(base, l.overdue ? 'bg-rose-50 text-rose-700' : isToday(l) ? 'bg-amber-50 text-amber-800' : 'bg-slate-100 text-slate-600')} title={what}>
      {l.overdue ? <AlarmClock className="h-3 w-3 shrink-0" /> : <CalendarClock className="h-3 w-3 shrink-0" />}
      <span className="shrink-0">{isToday(l) ? 'Today' : shortDate(due)}</span>
      <span className="truncate font-normal">· {what}</span>
    </span>
  );
}

/** A side stripe only when it is urgent: red overdue, amber today. "No next step" is said by its chip. */
const STRIPE = (l: Lead) => (l.overdue ? 'bg-rose-500' : isToday(l) ? 'bg-amber-400' : 'bg-transparent');

/** One lead: who, how keen, what they want, what's next. Drag it, or use ⋯ to move it. */
function LeadCard({ l, showOwner, dragging, drag, onMove }: { l: Lead; showOwner: boolean; dragging: boolean; drag: DragProps; onMove: (to: Stage) => void }) {
  const want = [...whatAndWhere(l), budgetText(l)].filter(Boolean).join(' · ');
  return (
    <article
      {...drag}
      className={clsx(
        'group relative flex w-full shrink-0 cursor-grab flex-col overflow-hidden rounded-2xl bg-white p-3.5 pl-4 shadow-card ring-1 ring-slate-200/70 transition duration-200 hover:-translate-y-0.5 hover:shadow-pop hover:ring-slate-300 active:cursor-grabbing',
        dragging && 'opacity-40',
      )}
    >
      <span className={clsx('absolute inset-y-0 left-0 w-1', STRIPE(l))} aria-hidden />
      <div className="flex items-start gap-2.5">
        <div className="min-w-0 flex-1">
          <Link to={`/leads/${l.id}`} className="block truncate text-sm font-semibold text-slate-900 outline-none after:absolute after:inset-0 focus-visible:after:rounded-2xl focus-visible:after:ring-2 focus-visible:after:ring-brand-500">
            {l.name}
          </Link>
          <p className="flex items-center gap-1 truncate text-[0.7333rem] text-slate-500">
            {l.score >= HOT_SCORE && <Flame className="h-3 w-3 shrink-0 text-emerald-600" aria-label="Hot lead" />}
            {SEGMENT_LABEL[l.segment]}
          </p>
        </div>
        <ScoreRing score={l.score} band={scoreBand(l.score, l.stage)} size="xs" />
      </div>
      <p className="mt-2.5 line-clamp-2 min-h-[2rem] text-xs leading-4 text-slate-600">{want || 'Requirement not captured yet'}</p>
      <div className="mt-2.5">
        <NextChip l={l} />
      </div>
      <div className="mt-3 flex items-center gap-2 border-t border-slate-100 pt-2.5 text-[0.7333rem]">
        {showOwner ? (
          l.ownerName ? (
            <span className="flex min-w-0 items-center gap-1.5 text-slate-500">
              <Avatar name={l.ownerName} size="sm" />
              <span className="truncate">{l.ownerName}</span>
            </span>
          ) : (
            <span className="font-medium text-amber-700">Unassigned</span>
          )
        ) : (
          <span className="truncate text-slate-500">{LEAD_SOURCE_LABEL[l.source]}</span>
        )}
        <span className={clsx('ml-auto shrink-0 tabular-nums', l.stale ? 'font-medium text-amber-700' : 'text-slate-400')} title={l.stale ? 'Longer than usual in this stage' : 'Days in this stage'}>
          {l.daysInStage}d
        </span>
        {/* A native list: works with a keyboard and on phones, and is never clipped by the lane's scroll. */}
        <label className="relative z-10 -mr-1 flex cursor-pointer rounded-md p-1 text-slate-400 transition focus-within:bg-slate-100 focus-within:text-slate-800 hover:bg-slate-100 hover:text-slate-800 md:opacity-0 md:focus-within:opacity-100 md:group-hover:opacity-100" title="Move to another stage">
          <MoreHorizontal className="h-4 w-4" />
          <select
            aria-label={`Move ${l.name} to another stage`}
            className="absolute inset-0 cursor-pointer opacity-0"
            value=""
            onChange={(e) => e.target.value && onMove(e.target.value as Stage)}
          >
            <option value="">Move to…</option>
            {[...FLOW_STAGES, 'lost' as Stage]
              .filter((s) => s !== l.stage)
              .map((s) => (
                <option key={s} value={s}>
                  {s === 'lost' ? 'Close as lost' : STAGE_META[s].label}
                </option>
              ))}
          </select>
        </label>
      </div>
    </article>
  );
}

const DAY_MS = 86_400_000;

/**
 * The top of the pipeline, in three equal columns: Status (four tiles),
 * Booked and Lost, each over the last 30 days. Booked takes a drop to book,
 * Lost a drop to close as lost; lost chips drag back onto a column to reopen.
 */
function Outcomes({ booked, lost, open, insights: d, over, flash, drop, drag, dragging, compare, onStuck, onJump }: { booked: Column; lost: Column; open: Lead[]; insights?: Insights; over: Stage | null; flash: Stage | null; drop: (s: Stage) => DropProps; drag: (l: Lead) => DragProps; dragging: Lead | null; compare: boolean; onStuck: () => void; onJump: (s: Stage) => void }) {
  const deals = useQuery({ queryKey: ['deals', 'booked'], queryFn: () => api.get<{ items: Deal[] }>(`/deals${qs({ status: ['booked', 'registered'] })}`) });
  const byLead = new Map((deals.data?.items ?? []).filter((x) => x.lead).map((x) => [x.lead!.id, x]));
  const amount = (l: Lead) => {
    const x = byLead.get(l.id);
    return x ? (x.agreedPrice ?? x.currentPrice) : null;
  };
  const total = booked.leads.reduce((t, l) => t + (amount(l) ?? 0), 0);
  const now = Date.now();
  const bookedAt = (x: Deal) => +new Date(x.booking?.date ?? x.booking?.confirmedAt ?? x.updatedAt);
  const before = (deals.data?.items ?? []).filter((x) => x.booking && now - bookedAt(x) >= 30 * DAY_MS && now - bookedAt(x) < 60 * DAY_MS).length;
  const diff = booked.leads.length - before;

  const won = booked.leads.length;
  const lostN = lost.leads.length;
  const closed = won + lostN;
  const winRate = closed ? Math.round((won / closed) * 100) : 0;
  const lostValue = valueOf(lost.leads);
  const stuck = open.filter((l) => l.stale).length;
  const overdue = open.filter((l) => l.overdue).length;
  const weakestStage = d?.weakest ? FLOW_STAGES.find((s) => STAGE_META[s].label === d.weakest!.from) : undefined;

  const byStage = FLOW_STAGES.slice(0, -1).map((s) => ({ s, n: d?.lostAt.find((x) => x.stage === STAGE_META[s].label)?.count ?? 0 }));
  const stageTop = Math.max(1, ...byStage.map((x) => x.n));

  return (
    <section aria-label="Status and outcomes, last 30 days" className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
      {/* Status: four tiles. A row of four on mid widths, 2×2 elsewhere. */}
      <div className="grid grid-cols-2 gap-3 md:col-span-2 xl:col-span-1 xl:grid-cols-2 lg:grid-cols-4">
        <StatusTile icon={<Users className="h-4 w-4" />} iconTone="bg-brand-50 text-brand-700" label="Open leads" value={open.length} sub={valueOf(open) ? `${formatINR(valueOf(open))} in budgets` : 'No budgets yet'} />
        <StatusTile icon={<Trophy className="h-4 w-4" />} iconTone="bg-emerald-50 text-emerald-700" label="Win rate" value={closed ? `${winRate}%` : '–'} valueTone="text-slate-900" sub={`${won} won · ${lostN} lost`}>
          <div className="mt-1.5 flex h-1.5 overflow-hidden rounded-full bg-slate-100" role="img" aria-label={`${won} won, ${lostN} lost`}>
            {closed > 0 && (
              <>
                <span className="h-full bg-emerald-500" style={/* scan-ok: share won */ { width: `${(won / closed) * 100}%` }} />
                <span className="h-full border-l-2 border-white bg-rose-400" style={/* scan-ok: share lost */ { width: `${(lostN / closed) * 100}%` }} />
              </>
            )}
          </div>
        </StatusTile>
        <StatusTile
          icon={<TrendingDown className="h-4 w-4" />}
          iconTone="bg-rose-50 text-rose-600"
          label="Weakest step"
          value={d?.weakest ? `${d.weakest.rate}%` : '–'}
          valueTone="text-rose-600"
          sub={d?.weakest ? `${d.weakest.from} → ${d.weakest.to}` : 'Not enough history'}
          onClick={weakestStage ? () => onJump(weakestStage) : undefined}
          action={weakestStage && `Go to ${STAGE_META[weakestStage].label}`}
        />
        <StatusTile icon={<AlarmClock className="h-4 w-4" />} iconTone="bg-amber-50 text-amber-700" label="Needs attention" value={stuck + overdue} valueTone="text-amber-700" sub={`${overdue} overdue · ${stuck} stuck`} onClick={onStuck} action="Show the stuck leads" />
      </div>

      {/* Booked */}
      <div
        id="lane-booked"
        aria-label={`Booked, ${won} in the last 30 days`}
        {...drop('booked')}
        className={clsx(
          'relative flex min-w-0 scroll-mt-24 flex-col overflow-hidden rounded-3xl bg-gradient-to-br from-emerald-600 via-teal-600 to-teal-800 p-4 text-white shadow-card transition',
          over === 'booked' ? 'ring-4 ring-emerald-300' : flash === 'booked' && 'ring-4 ring-emerald-200',
        )}
      >
        <span className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-white/10 blur-2xl" />
        <span className="pointer-events-none absolute -bottom-24 left-10 h-48 w-48 rounded-full bg-emerald-300/20 blur-3xl" />
        <div className="relative flex items-start justify-between gap-2">
          <p className="flex items-center gap-1.5 text-xs font-medium text-emerald-50/80">
            <Check className="h-3.5 w-3.5" /> Booked · 30 days
          </p>
          {compare && deals.data && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white/15 px-2 py-0.5 text-[0.7333rem] font-medium ring-1 ring-white/20 backdrop-blur" title="Against the 30 days before">
              {diff > 0 ? <TrendingUp className="h-3 w-3" /> : diff < 0 ? <TrendingDown className="h-3 w-3" /> : null}
              {diff === 0 ? 'Same as before' : `${diff > 0 ? '+' : '−'}${Math.abs(diff)} vs before`}
            </span>
          )}
        </div>
        <div className="relative mt-1 flex items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="text-3xl font-semibold tracking-tight tabular-nums">{total ? formatINR(total) : won}</p>
            <p className="mt-0.5 truncate text-sm text-emerald-50/80">
              {won} booking{won === 1 ? '' : 's'}
              {won > 0 && total > 0 && ` · avg ${formatINR(Math.round(total / won))}`}
            </p>
          </div>
          {won ? (
            <AvatarStack leads={booked.leads} tone="dark" label={(l) => `${l.name} · booked ${shortDate(l.stageChangedAt)}${amount(l) ? ` · ${formatINR(amount(l)!)}` : ''}`} />
          ) : (
            <span className="text-xs text-emerald-50/80">{over === 'booked' ? 'Drop to book' : 'No bookings yet'}</span>
          )}
        </div>
        <BuildUp leads={booked.leads} amount={amount} />
      </div>

      {/* Lost: why, where, and who */}
      <div
        id="lane-lost"
        aria-label={`Lost, ${lostN} in the last 30 days`}
        {...drop('lost')}
        className={clsx('flex min-w-0 scroll-mt-24 flex-col rounded-3xl border bg-white p-4 shadow-card transition', over === 'lost' ? 'border-rose-300 bg-rose-50/60 ring-4 ring-rose-100' : flash === 'lost' ? 'border-slate-300 ring-4 ring-slate-100' : 'border-slate-200/80')}
      >
        <p className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
          <X className="h-3.5 w-3.5 text-rose-500" /> Lost · 30 days
        </p>
        <div className="mt-1 flex items-center justify-between gap-3">
          <p tabIndex={0} className="group/val relative rounded-md text-3xl font-semibold tracking-tight tabular-nums text-rose-600 outline-none focus-visible:ring-2 focus-visible:ring-rose-300" aria-label={`${lostN} lead${lostN === 1 ? '' : 's'} lost${lostValue ? `, ${formatINR(lostValue)} in their budgets` : ''}`}>
            {lostValue ? formatINR(lostValue) : lostN}
            <Tip className="left-0 top-full mt-2 group-hover/val:opacity-100 group-focus-visible/val:opacity-100">
              {lostN} lead{lostN === 1 ? '' : 's'} lost{lostValue ? ` · ${formatINR(lostValue)} in their budgets` : ''}
            </Tip>
          </p>
          {lostN > 0 && <AvatarStack leads={lost.leads} tone="light" label={(l) => `${l.name} · ${l.lostReason ?? 'lost'} · drag onto a column to reopen`} drag={drag} dragging={dragging} />}
        </div>
        <div className="mt-auto pt-3" role="img" aria-label={`Where, 90 days: ${byStage.map((x) => `${x.n} at ${STAGE_META[x.s].label}`).join(', ')}`}>
          <p className="mb-1.5 text-[0.7333rem] font-medium text-slate-400">Where · furthest stage reached, 90 days</p>
          <div className="grid grid-cols-5 items-end gap-1">
            {byStage.map(({ s, n }) => (
              <div key={s} className="flex min-w-0 flex-col items-center gap-1" title={`${n} lost at ${STAGE_META[s].label}`}>
                <span className={clsx('text-[0.7333rem] font-semibold tabular-nums', n ? 'text-rose-600' : 'text-slate-300')}>{n}</span>
                <span className="flex h-9 w-full items-end justify-center">
                  <span className={clsx('w-full max-w-[2.4rem] rounded-t-lg', n ? 'bg-gradient-to-t from-rose-500 to-rose-300' : 'bg-slate-100')} style={/* scan-ok: bar height is the count */ { height: `${n ? 10 + (n / stageTop) * 26 : 3}px` }} />
                </span>
                <span className="w-full truncate text-center text-[0.7333rem] leading-tight text-slate-500">{SHORT_STAGE[s] ?? STAGE_META[s].label}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

/** One status number. With `onClick` it acts on the board (filter or jump) and says so. */
function StatusTile({ icon, iconTone = 'bg-slate-100 text-slate-500', label, value, sub, valueTone = 'text-slate-900', onClick, action, children }: { icon: React.ReactNode; iconTone?: string; label: string; value: React.ReactNode; sub: string; valueTone?: string; onClick?: () => void; action?: string | false; children?: React.ReactNode }) {
  // The label sits at the top and the number at the bottom, so tall tiles read as intended.
  const body = (
    <>
      <span className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
        {label}
        <span className={clsx('flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition [&>svg]:h-3.5 [&>svg]:w-3.5', iconTone, onClick && 'group-hover:scale-110')}>{icon}</span>
      </span>
      <span className="mt-auto block pt-1">
        <span className={clsx('block text-2xl font-semibold leading-tight tracking-tight tabular-nums', valueTone)}>{value}</span>
        <span className="mt-0.5 block truncate text-xs text-slate-500">{sub}</span>
        {children}
        {onClick && action && <span className="mt-1.5 flex items-center gap-1 text-[0.7333rem] font-medium text-brand-700 opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100">{action} →</span>}
      </span>
    </>
  );
  const cls = 'group flex min-w-0 flex-col rounded-2xl border border-slate-200/80 bg-white px-4 py-3 text-left shadow-card transition';
  return onClick ? (
    <button type="button" onClick={onClick} className={clsx(cls, 'hover:-translate-y-0.5 hover:border-slate-300')}>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/** A small dark tooltip; its parent shows it on hover or focus. */
function Tip({ className, children }: { className?: string; children: React.ReactNode }) {
  return <span className={clsx('pointer-events-none absolute z-20 whitespace-nowrap rounded-lg bg-slate-900 px-2.5 py-1.5 text-[0.7333rem] font-medium text-white opacity-0 shadow-pop transition', className)}>{children}</span>;
}

/** The three most recent leads as overlapping avatars, then "+N". Hover one for its name; click to open it. */
function AvatarStack({ leads, tone, label, drag, dragging }: { leads: Lead[]; tone: 'dark' | 'light'; label: (l: Lead) => string; drag?: (l: Lead) => DragProps; dragging?: Lead | null }) {
  const recent = [...leads].sort((a, b) => +new Date(b.stageChangedAt) - +new Date(a.stageChangedAt));
  const shown = recent.slice(0, 3);
  const more = recent.length - shown.length;
  // A clear outline round each avatar so the overlap reads as a stack, not cut-off circles.
  const ring = tone === 'dark' ? 'ring-teal-700' : 'ring-white';
  return (
    <ul className="flex items-center" aria-label={recent.map(label).join('; ')}>
      {shown.map((l, i) => (
        <li key={l.id} {...(drag ? drag(l) : {})} className={clsx('group/av relative transition hover:z-40 focus-within:z-40', ['z-30', 'z-20', 'z-10'][i], i > 0 && '-ml-2', drag && 'cursor-grab active:cursor-grabbing', dragging?.id === l.id && 'opacity-40')}>
          <Link to={`/leads/${l.id}`} aria-label={label(l)} className={clsx('block rounded-full ring-[3px] transition duration-200 group-hover/av:-translate-y-1 group-focus-within/av:-translate-y-1', ring)}>
            <span
              className="flex h-9 w-9 items-center justify-center rounded-full text-[0.7333rem] font-semibold"
              style={/* scan-ok: avatar colour is worked out from the name */ avatarColours(l.name, tone)}
            >
              {initials(l.name)}
            </span>
          </Link>
          <Tip className="right-0 top-full mt-2 group-hover/av:opacity-100 group-focus-within/av:opacity-100">{label(l)}</Tip>
        </li>
      ))}
      {more > 0 && (
        <li className={clsx('-ml-2 flex h-9 w-9 items-center justify-center rounded-full text-[0.7333rem] font-semibold ring-[3px]', ring, tone === 'dark' ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600')} title={recent.slice(3).map((l) => l.name).join(', ')}>
          +{more}
        </li>
      )}
    </ul>
  );
}

/** Soft colours from the name, like the app's avatars; on the green panel, light tints that read on dark. */
function avatarColours(name: string, tone: 'dark' | 'light') {
  const hue = [...name].reduce((h, c) => h + c.charCodeAt(0), 0) % 360;
  // scan-ok: avatar colour is worked out from the name
  return tone === 'dark' ? { background: `hsl(${hue} 70% 92%)`, color: `hsl(${hue} 55% 28%)` } : { background: `hsl(${hue} 65% 88%)`, color: `hsl(${hue} 55% 28%)` };
}

const SHORT_STAGE: Partial<Record<Stage, string>> = { contacted: 'Contact.', qualified: 'Qualif.', visit: 'Visit', negotiation: 'Negot.' };

const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

/** Booked value building up over the 30 days: a step line in white on the green panel. */
function BuildUp({ leads, amount }: { leads: Lead[]; amount: (l: Lead) => number | null }) {
  const now = Date.now();
  const points = leads
    .map((l) => ({ t: +new Date(l.stageChangedAt), v: amount(l) ?? 0 }))
    .filter((p) => now - p.t <= 30 * DAY_MS)
    .sort((a, b) => a.t - b.t);
  if (!points.length) return null;
  const total = points.reduce((t, p) => t + p.v, 0) || 1;
  const x = (t: number) => Math.max(0, Math.min(300, 300 - ((now - t) / (30 * DAY_MS)) * 300));
  let run = 0;
  let line = 'M0,56';
  for (const p of points) {
    line += ` L${x(p.t)},${56 - (run / total) * 48}`;
    run += p.v;
    line += ` L${x(p.t)},${56 - (run / total) * 48}`;
  }
  line += ` L300,${56 - (run / total) * 48}`;
  return (
    <div className="relative mt-2 flex min-h-[2.9333rem] flex-1 flex-col" aria-hidden>
      <svg viewBox="0 0 300 60" preserveAspectRatio="none" className="min-h-[2.1333rem] w-full flex-1">
        <defs>
          <linearGradient id="build-up" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="white" stopOpacity="0.35" />
            <stop offset="100%" stopColor="white" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={`${line} L300,60 L0,60 Z`} fill="url(#build-up)" />
        <path d={line} fill="none" stroke="white" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="flex justify-between text-[0.6667rem] text-emerald-50/60">
        <span>30 days ago</span>
        <span>Today</span>
      </div>
    </div>
  );
}

/** While a card is dragged, two big targets slide up from the bottom: no scrolling down to close a deal. */
function DropBar({ dragging, over, drop }: { dragging: Lead | null; over: Stage | null; drop: (s: Stage) => DropProps }) {
  const show = !!dragging && OPEN_STAGES.includes(dragging.stage);
  return (
    <div
      aria-hidden={!show}
      className={clsx('pointer-events-none fixed inset-x-0 bottom-6 z-40 hidden justify-center px-4 transition duration-200 md:flex', show ? 'translate-y-0 opacity-100' : 'translate-y-6 opacity-0')}
    >
      <div className={clsx('flex gap-3 rounded-3xl bg-white/90 p-2 shadow-pop ring-1 ring-slate-200 backdrop-blur', show && 'pointer-events-auto')}>
        <div
          {...drop('booked')}
          data-drop="booked"
          className={clsx('flex w-60 items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-6 py-4 text-sm font-semibold transition', over === 'booked' ? 'scale-105 border-emerald-500 bg-emerald-500 text-white' : 'border-emerald-300 bg-emerald-50 text-emerald-800')}
        >
          <Check className="h-4 w-4" /> Book it
        </div>
        <div
          {...drop('lost')}
          data-drop="lost"
          className={clsx('flex w-60 items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-6 py-4 text-sm font-semibold transition', over === 'lost' ? 'scale-105 border-rose-500 bg-rose-500 text-white' : 'border-rose-300 bg-rose-50 text-rose-800')}
        >
          <X className="h-4 w-4" /> Close as lost
        </div>
      </div>
    </div>
  );
}

/** Asks for exactly what a move needs: a reason, a property, the first conversation… */
export function MoveDialog({ lead, to, need, message, onClose, onRetry }: { lead: Lead; to: Stage; need: Need; message: string; onClose: () => void; onRetry: (extra?: object) => Promise<unknown> }) {
  const qc = useQueryClient();
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [outcome, setOutcome] = useState('Interested');
  const [search, setSearch] = useState('');
  const [err, setErr] = useState<unknown>(null);
  const [dealId, setDealId] = useState<string | null>(null);
  // For a booking, find the lead's live deal so the button can open it right here.
  const deals = useQuery({ queryKey: ['deals', 'lead', lead.id], queryFn: () => api.get<{ items: Deal[] }>(`/deals?lead=${lead.id}`), enabled: need === 'booking' });
  const liveDeal = deals.data?.items.find((d) => d.status !== 'cancelled');
  const props = useQuery({
    queryKey: ['props-pick', search, lead.id],
    queryFn: () => api.get<{ items: Property[] }>(`/properties${qs({ q: search || lead.summary.replace(/·/g, ' '), availability: ['available', 'held'], limit: 8 })}`),
    enabled: need === 'property',
  });
  const run = async (fn: () => Promise<unknown>) => {
    try {
      setErr(null);
      await fn();
    } catch (e) {
      setErr(e);
    }
  };
  const logAndMove = () =>
    run(async () => {
      await api.post(`/leads/${lead.id}/log`, { type: 'call', outcome, notes: note || undefined });
      void qc.invalidateQueries({ queryKey: ['timeline', lead.id] });
      await onRetry();
    });
  return (
    <>
    <Modal open={!dealId} onClose={onClose} title={need === 'reason' ? `Close ${lead.name} as lost` : `Move ${lead.name} to ${STAGE_META[to].label}`}>
      <div className="space-y-3">
        {need !== 'reason' && <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">{message}</p>}
        {need === 'reason' && (
          <>
            <div className="flex flex-wrap gap-1.5">
              {LOST_REASONS.map((r) => (
                <button key={r} onClick={() => setReason(r)} className={clsx('rounded-full border px-2.5 py-1 text-xs', reason === r ? 'border-rose-500 bg-rose-600 text-white' : 'border-slate-200 text-slate-600')}>
                  {r}
                </button>
              ))}
            </div>
            <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Anything to remember, e.g. bought in Vadapalani for 68 L" />
            <p className="text-xs text-slate-500">Their planned follow-ups are cancelled. If they come back, their history is waiting.</p>
            <Button variant="danger" className="w-full" disabled={!reason} onClick={() => run(() => onRetry({ reason, note: note || undefined }))}>
              Close as lost
            </Button>
          </>
        )}
        {need === 'conversation' && (
          <>
            <p className="text-sm text-slate-600">Log how the first conversation went, and I'll move them.</p>
            <div className="flex flex-wrap gap-1.5">
              {CALL_OUTCOMES.slice(0, 3).map((o) => (
                <button key={o} onClick={() => setOutcome(o)} className={clsx('rounded-full border px-2.5 py-1 text-xs', outcome === o ? 'border-brand-500 bg-brand-700 text-white' : 'border-slate-200 text-slate-600')}>
                  {o}
                </button>
              ))}
            </div>
            <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What was said" />
            <Button variant="primary" className="w-full" onClick={logAndMove}>
              Log call and move
            </Button>
          </>
        )}
        {need === 'property' && (
          <>
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search a property, code or locality" />
            <div className="max-h-64 space-y-1 overflow-y-auto">
              {props.data?.items.map((p) => (
                <button key={p.id} onClick={() => run(() => onRetry({ propertyId: p.id }))} className="flex w-full items-center justify-between rounded-xl border border-slate-200 px-3 py-2 text-left text-sm hover:border-brand-300 hover:bg-brand-50">
                  <span className="truncate">{p.title}</span>
                  <span className="shrink-0 text-xs text-slate-500">{priceLabel(p)}</span>
                </button>
              ))}
            </div>
          </>
        )}
        {(need === 'requirement' || need === 'visit') && (
          <Link to={`/leads/${lead.id}`} onClick={onClose}>
            <Button variant="primary" className="w-full" icon={<ArrowRight className="h-4 w-4" />}>
              {need === 'visit' ? 'Open their page to schedule the visit' : 'Open their page to fill it in'}
            </Button>
          </Link>
        )}
        {need === 'booking' && (
          <>
            <p className="text-sm text-slate-600">Confirm the booking on the deal, with the booking amount and payment plan.</p>
            {liveDeal ? (
              <Button variant="primary" className="w-full" icon={<ArrowRight className="h-4 w-4" />} onClick={() => setDealId(liveDeal.id)}>
                Open the deal
              </Button>
            ) : (
              <Link to={`/leads/${lead.id}`} onClick={onClose}>
                <Button variant="primary" className="w-full" loading={deals.isLoading} icon={<ArrowRight className="h-4 w-4" />}>
                  Open their page to start the deal
                </Button>
              </Link>
            )}
          </>
        )}
        <ErrorNote error={err} />
      </div>
    </Modal>
    {dealId && <DealDrawer id={dealId} onClose={onClose} />}
    </>
  );
}

/** Short names for the stage steps, so each fits on one line. */
const STEP_LABEL: Partial<Record<Stage, string>> = { new: 'Enquiry' };
const STEPS: Stage[] = ['new', 'contacted', 'qualified', 'visit', 'negotiation', 'booked'];
// Arrow-shaped steps: the first has a flat left edge, the last a flat right edge.
const ARROW = {
  first: '[clip-path:polygon(0_0,calc(100%-14px)_0,100%_50%,calc(100%-14px)_100%,0_100%)]',
  middle: '[clip-path:polygon(0_0,calc(100%-14px)_0,100%_50%,calc(100%-14px)_100%,0_100%,14px_50%)]',
  last: '[clip-path:polygon(0_0,100%_0,100%_100%,0_100%,14px_50%)]',
};

/** The sales stage on a lead's page: where they are, since when, and one click to move them on. */
function StageBar({ lead }: { lead: Lead }) {
  const [gate, setGate] = useState<{ to: Stage; need: Need; message: string } | null>(null);
  const move = useMove((_l, to, need, message) => setGate({ to, need, message }));
  const { can } = useAuth();
  const lost = lead.stage === 'lost';
  const at = STEPS.indexOf(lead.stage);
  const since = new Date(lead.stageChangedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  return (
    <section className="card rounded-3xl p-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <p className="min-w-0 flex-1 text-sm text-slate-500">
          <span className="mr-2 text-[0.7333rem] font-semibold uppercase tracking-[0.08em] text-slate-500">Sales stage</span>
          <span className={clsx('font-semibold', lost ? 'text-rose-600' : 'text-brand-700')}>{STAGE_META[lead.stage].label}</span> · since {since} · {lead.daysInStage} day{lead.daysInStage === 1 ? '' : 's'}
        </p>
        {can('lead.assign') && !lost && lead.stage !== 'booked' && <AssignControl lead={{ id: lead.id, name: lead.name, ownerId: lead.ownerId }} className="hidden lg:inline-flex" />}
        {lost ? (
          <Button size="sm" icon={<RotateCcw className="h-3.5 w-3.5" />} onClick={() => move.mutate({ lead, to: 'contacted' })}>
            Reopen
          </Button>
        ) : (
          lead.stage !== 'booked' && (
            <Button size="sm" icon={<X className="h-3.5 w-3.5" />} onClick={() => setGate({ to: 'lost', need: 'reason', message: '' })}>
              Mark as lost
            </Button>
          )
        )}
      </div>
      <ol className="mt-4 flex overflow-x-auto" aria-label="Sales stages">
        {STEPS.map((s, i) => {
          const done = !lost && i < at;
          const current = s === lead.stage;
          const label = STEP_LABEL[s] ?? STAGE_META[s].label;
          return (
            <li key={s} className={clsx('min-w-[6.9333rem] flex-1', i > 0 && '-ml-2')}>
              <button
                disabled={lost || s === 'booked' || current}
                onClick={() => move.mutate({ lead, to: s })}
                aria-current={current ? 'step' : undefined}
                aria-label={current ? `${STAGE_META[s].label}, current stage` : `Move to ${STAGE_META[s].label}`}
                title={STAGE_META[s].entry}
                className={clsx(
                  'flex h-11 w-full items-center justify-center gap-1.5 whitespace-nowrap px-6 text-sm font-medium transition',
                  i === 0 ? clsx(ARROW.first, 'rounded-l-xl') : i === STEPS.length - 1 ? clsx(ARROW.last, 'rounded-r-xl') : ARROW.middle,
                  current ? 'bg-brand-700 font-semibold text-white' : done ? 'bg-brand-50 text-brand-800 hover:bg-brand-100' : 'bg-slate-100 text-slate-500 enabled:hover:bg-slate-200',
                  lost && 'opacity-60',
                )}
              >
                {done && <Check className="h-3.5 w-3.5 shrink-0" />}
                {label}
              </button>
            </li>
          );
        })}
      </ol>
      {lost && lead.lostReason && (
        <p className="mt-3 text-xs text-rose-700">
          Lost: {lead.lostReason}
          {lead.lostNote && ` — ${lead.lostNote}`}
        </p>
      )}
      {lead.stale && !lost && (
        <p className="mt-3 text-xs text-amber-700">
          {lead.daysInStage} days in {STAGE_META[lead.stage].label}, longer than usual. To move on: {STAGE_META[STEPS[at + 1] ?? lead.stage].entry.toLowerCase()}.
        </p>
      )}
      {gate && <MoveDialog lead={lead} {...gate} onClose={() => setGate(null)} onRetry={(extra) => move.mutateAsync({ lead, to: gate.to, extra }).then(() => setGate(null))} />}
    </section>
  );
}

views.board = PipelineBoard;
leadSlots.hero.push(StageBar);

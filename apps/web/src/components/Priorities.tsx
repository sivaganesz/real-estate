import { useState } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { Check, ListChecks, MessageCircle, Phone } from 'lucide-react';
import { ACTIVITY_LABEL, STAGE_META, type Priority, type PriorityKind } from '@estate/shared';
import { waLink, type Lead } from '../lib/leads';
import { CompleteDialog, type AgendaItem } from '../features/activities';
import { ReasonChip, RecordOutcomeButton } from './WorkBits';

export type PriorityRow = Priority<AgendaItem, Lead>;
type Tab = 'all' | 'new' | 'visits' | 'follow';

const TABS: { value: Tab; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'new', label: 'New leads' },
  { value: 'visits', label: 'Visits & outcomes' },
  { value: 'follow', label: 'Follow-ups' },
];

const isVisit = (p: PriorityRow) => p.kind === 'outcome' || p.activity?.type === 'site_visit' || p.activity?.type === 'meeting';
const inTab = (p: PriorityRow, t: Tab) => t === 'all' || (t === 'new' ? p.kind === 'new' : t === 'visits' ? isVisit(p) : p.kind !== 'new' && !isVisit(p));

const RANK_STYLE: Record<PriorityKind, string> = {
  new: 'bg-sky-50 text-sky-700',
  outcome: 'bg-amber-50 text-amber-800',
  overdue: 'bg-rose-50 text-rose-700',
  today: 'bg-amber-50 text-amber-800',
  noplan: 'bg-slate-100 text-slate-500',
};

const SHOWN = 8;

/** What to do now, in order: one row per customer, with the reason and one-click actions. */
export function Priorities({ rows, loading, className }: { rows: PriorityRow[]; loading?: boolean; className?: string }) {
  const [tab, setTab] = useState<Tab>('all');
  const [all, setAll] = useState(false);
  const [doing, setDoing] = useState<AgendaItem | null>(null);
  const count = (t: Tab) => rows.filter((p) => inTab(p, t)).length;
  const list = rows.filter((p) => inTab(p, tab));
  const shown = all ? list : list.slice(0, SHOWN);
  const pill = 'inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition';

  return (
    <section className={clsx('flex flex-col overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-card', className)}>
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pb-3 pt-5">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
            <ListChecks className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-base font-semibold leading-tight text-slate-900">Your priorities</h2>
            <p className="text-xs text-slate-500">{rows.length ? `${rows.length} ${rows.length === 1 ? 'customer' : 'customers'} waiting on you, most urgent first` : 'Most urgent first'}</p>
          </div>
        </div>
      </div>
      <div className="flex gap-1.5 overflow-x-auto px-5 pb-3 [scrollbar-width:none]">
        {TABS.map((t) => (
          <button
            key={t.value}
            onClick={() => {
              setTab(t.value);
              setAll(false);
            }}
            aria-pressed={tab === t.value}
            className={clsx(pill, 'shrink-0', tab === t.value ? 'bg-brand-700 text-white shadow-sm' : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70')}
          >
            {t.label}
            <span className={clsx('rounded-full px-1.5 text-[0.7333rem] tabular-nums', tab === t.value ? 'bg-white/20' : 'bg-white text-slate-500')}>{count(t.value)}</span>
          </button>
        ))}
      </div>

      {loading && !rows.length ? (
        <div className="space-y-2 px-5 pb-5">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-14 animate-pulse rounded-2xl bg-slate-100" />
          ))}
        </div>
      ) : !list.length ? (
        <p className="px-5 py-10 text-center text-sm text-slate-500">
          {tab === 'all' ? 'Nothing waiting. Every lead has a plan.' : `Nothing in ${TABS.find((t) => t.value === tab)!.label.toLowerCase()} right now.`}
        </p>
      ) : (
        <ul className="divide-y divide-slate-100 border-t border-slate-100 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
          {shown.map((p) => {
            const rank = rows.indexOf(p) + 1;
            const a = p.activity;
            const subLine = a
              ? `${ACTIVITY_LABEL[a.type]} · ${a.properties[0]?.title ?? a.title}`
              : p.kind === 'new'
                ? (p.leadRow?.summary ?? 'New lead')
                : [p.leadRow && STAGE_META[p.leadRow.stage].label, p.leadRow?.summary].filter(Boolean).join(' · ');
            return (
              <li key={p.key} data-testid="priority-row" className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3 transition hover:bg-slate-50/60">
                <span className={clsx('flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums', RANK_STYLE[p.kind])}>{rank}</span>
                <div className="min-w-0 flex-1 basis-48">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <Link to={`/leads/${p.lead.id}`} className="truncate text-sm font-semibold text-slate-900 hover:text-brand-800">
                      {p.lead.name}
                    </Link>
                    <ReasonChip reason={p.reason} />
                  </div>
                  <p className="mt-0.5 truncate text-xs text-slate-500">{subLine}</p>
                </div>
                <div className="ml-auto flex shrink-0 items-center gap-1.5">
                  <a href={`tel:${p.lead.phone}`} className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 text-slate-600 transition hover:bg-slate-50 hover:text-slate-900" aria-label={`Call ${p.lead.name}`} title="Call">
                    <Phone className="h-4 w-4" />
                  </a>
                  <a href={waLink(p.lead.phone)} target="_blank" rel="noreferrer" className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 text-emerald-600 transition hover:bg-emerald-50" aria-label={`WhatsApp ${p.lead.name}`} title="WhatsApp">
                    <MessageCircle className="h-4 w-4" />
                  </a>
                  {p.kind === 'outcome' && a ? (
                    <RecordOutcomeButton item={a} />
                  ) : a ? (
                    <button onClick={() => setDoing(a)} className="inline-flex h-8 items-center gap-1.5 rounded-full bg-slate-900 px-3 text-xs font-medium text-white shadow-sm transition hover:bg-slate-800" aria-label={`Mark done: ${a.title}`}>
                      <Check className="h-4 w-4" /> Done
                    </button>
                  ) : (
                    <Link to={`/leads/${p.lead.id}`} className="inline-flex h-8 items-center rounded-full border border-slate-200 px-3 text-xs font-medium text-slate-700 transition hover:bg-slate-50">
                      {p.kind === 'new' ? 'Open' : 'Plan'}
                    </Link>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {list.length > SHOWN && (
        <button onClick={() => setAll((v) => !v)} className="mt-auto border-t border-slate-100 px-5 py-3 text-center text-xs font-medium text-brand-700 hover:bg-slate-50/60 hover:underline">
          {all ? 'Show fewer' : `Show all ${list.length}`}
        </button>
      )}
      {doing?.lead && <CompleteDialog id={doing.id} type={doing.type} title={doing.title} leadId={doing.lead.id} leadName={doing.lead.name} properties={doing.properties} onClose={() => setDoing(null)} />}
    </section>
  );
}

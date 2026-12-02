import { Link, useNavigate } from 'react-router-dom';
import clsx from 'clsx';
import { AlarmClock, ArrowDown, ArrowLeftRight, ArrowUp, CalendarClock, Check, Flame } from 'lucide-react';
import { ACTIVITY_LABEL, HOT_SCORE, OPEN_STAGES, STAGE_META, formatINR, scoreBand, type ActivityType, type Stage } from '@estate/shared';
import { STAGE_TONE, TEMP_DOT, type Lead } from '../lib/leads';
import { Avatar } from './ui';
import { Popover } from './Popover';
import { AssignControl } from './WorkBits';
import { STAGE_DOT, ScoreRing, daysFromToday, shortDate, whatAndWhere } from './leadBits';

/**
 * Leads as a table, shared by the Leads list and the Pipeline's Table view.
 * Each row: client, stage, budget, owner, days in the stage, next follow-up and
 * score. Hovering a row (or tabbing into it) swaps the score for "Move to…",
 * a menu of the stages; the page decides what a move does.
 */

export type Group = { key: string; label: string; dot: string; items: Lead[]; note?: string; id?: string };

type SortKey = 'value' | 'inStage' | 'due' | 'score';
export type SortState = { key: SortKey; dir: 'asc' | 'desc' } | null;

/** The budget as one number: the top of the range, or the bottom if that is all we know. */
const valueOf = (l: Lead) => l.requirement.budgetMax ?? l.requirement.budgetMin ?? null;
const SORT_VALUE: Record<SortKey, (l: Lead) => number | null> = {
  value: valueOf,
  inStage: (l) => l.daysInStage,
  due: (l) => (l.nextAction?.dueAt ? +new Date(l.nextAction.dueAt) : null),
  score: (l) => l.score,
};

/** Sorted by one column; leads with nothing to sort by go last either way. */
export function sortLeads(items: Lead[], s: NonNullable<SortState>) {
  const get = SORT_VALUE[s.key];
  return [...items].sort((a, b) => {
    const x = get(a);
    const y = get(b);
    if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1;
    return s.dir === 'asc' ? x - y : y - x;
  });
}

/** One sortable column title. Click: high to low, again: low to high, a third time: back to the groups. */
function SortHead({ k, label, sort, onSort, className }: { k: SortKey; label: string; sort: SortState; onSort: (s: SortState) => void; className?: string }) {
  const on = sort?.key === k;
  const first = k === 'due' ? 'asc' : 'desc';
  const next: SortState = !on ? { key: k, dir: first } : sort!.dir === first ? { key: k, dir: first === 'asc' ? 'desc' : 'asc' } : null;
  return (
    <th scope="col" aria-sort={on ? (sort!.dir === 'asc' ? 'ascending' : 'descending') : 'none'} className={clsx('px-3 py-3 font-semibold', className)}>
      <button type="button" onClick={() => onSort(next)} className={clsx('inline-flex items-center gap-1 rounded-md uppercase tracking-[0.08em] transition hover:text-slate-900', on ? 'text-slate-900' : 'text-slate-500')}>
        {label}
        {on && (sort!.dir === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />)}
      </button>
    </th>
  );
}

export function LeadTable({
  groups,
  sort,
  onSort,
  showOwner,
  canAssign,
  onUnassignedTab = false,
  picked,
  onPick,
  onMove,
  className,
}: {
  groups: Group[];
  sort: SortState;
  onSort: (s: SortState) => void;
  showOwner: boolean;
  canAssign: boolean;
  onUnassignedTab?: boolean;
  /** The row whose preview is open, if any. */
  picked?: string | null;
  /** Without it, a row opens the lead's page. */
  onPick?: (id: string) => void;
  onMove: (lead: Lead, to: Stage) => void;
  className?: string;
}) {
  const cols = showOwner ? 7 : 6;
  // When sorted, the groups give way to one sorted list.
  const shown: Group[] = sort ? [{ key: 'sorted', label: '', dot: '', items: sortLeads(groups.flatMap((g) => g.items), sort) }] : groups;
  return (
    <div className={clsx('hidden lg:block', className)}>
      <table className="w-full table-fixed text-sm">
        <thead>
          <tr className="border-b border-slate-100 text-left text-[0.7333rem] text-slate-500">
            <th scope="col" className="w-[26%] py-3 pl-5 pr-3 font-semibold uppercase tracking-[0.08em]">Client</th>
            <th scope="col" className="w-[14%] px-3 py-3 font-semibold uppercase tracking-[0.08em]">Stage</th>
            <SortHead k="value" label="Budget" sort={sort} onSort={onSort} className="w-[11%] text-right [&>button]:flex-row-reverse" />
            {showOwner && <th scope="col" className="w-[15%] px-3 py-3 font-semibold uppercase tracking-[0.08em]">Executive</th>}
            <SortHead k="inStage" label="In stage" sort={sort} onSort={onSort} className="w-[11%] text-right [&>button]:flex-row-reverse" />
            <SortHead k="due" label="Next follow-up" sort={sort} onSort={onSort} className="w-[13%]" />
            <SortHead k="score" label="Score" sort={sort} onSort={onSort} className="w-[10%] pr-5 text-right [&>button]:flex-row-reverse" />
          </tr>
        </thead>
        {shown.map((g) => (
          <tbody key={g.key} id={g.id} className="scroll-mt-24">
            {g.label && (
              <tr>
                <th scope="colgroup" colSpan={cols} className="border-b border-slate-100 bg-slate-50/60 px-5 py-2 text-left text-[0.7333rem] font-semibold uppercase tracking-[0.08em] text-slate-500">
                  <span className="inline-flex items-center gap-2">
                    <span className={clsx('h-1.5 w-1.5 rounded-full', g.dot)} />
                    {g.label}
                    <span className="font-medium text-slate-400">{g.items.length}</span>
                    {g.note && <span className="font-medium normal-case tracking-normal text-slate-400">· {g.note}</span>}
                  </span>
                </th>
              </tr>
            )}
            {g.items.map((l) => (
              <LeadTableRow key={l.id} l={l} showOwner={showOwner} canAssign={canAssign} onUnassignedTab={onUnassignedTab} picked={picked === l.id} onPick={onPick && (() => onPick(l.id))} onMove={(to) => onMove(l, to)} />
            ))}
            {!g.items.length && g.label && (
              <tr>
                <td colSpan={cols} className="border-b border-slate-100 px-5 py-3 text-xs text-slate-400">
                  No leads here
                </td>
              </tr>
            )}
          </tbody>
        ))}
      </table>
    </div>
  );
}

/** Stage chips in the soft colour of each stage. */
const STAGE_CHIP: Record<string, string> = {
  blue: 'bg-sky-50 text-sky-800',
  slate: 'bg-slate-100 text-slate-700',
  brand: 'bg-brand-50 text-brand-800',
  ai: 'bg-ai-50 text-ai-700',
  amber: 'bg-amber-50 text-amber-800',
  green: 'bg-emerald-50 text-emerald-800',
  red: 'bg-rose-50 text-rose-700',
};

function StageChip({ stage }: { stage: Stage }) {
  const tone = STAGE_TONE[stage];
  return (
    <span className={clsx('inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium', STAGE_CHIP[tone])}>
      <span className={clsx('h-1.5 w-1.5 shrink-0 rounded-full', STAGE_DOT[tone])} />
      <span className="truncate">{STAGE_META[stage].label}</span>
    </span>
  );
}

const TEMP_LABEL: Record<Lead['temperature'], string> = { hot: 'Hot', warm: 'Warm', cold: 'Cold' };

function LeadTableRow({ l, showOwner, canAssign, onUnassignedTab, picked, onPick, onMove }: { l: Lead; showOwner: boolean; canAssign: boolean; onUnassignedTab: boolean; picked: boolean; onPick?: () => void; onMove: (to: Stage) => void }) {
  const navigate = useNavigate();
  const isOpen = OPEN_STAGES.includes(l.stage);
  const value = valueOf(l);
  const rent = l.requirement.purpose && l.requirement.purpose !== 'sale';
  const sub = whatAndWhere(l).join(' · ') || l.code;
  const open = onPick ?? (() => navigate(`/leads/${l.id}`));
  return (
    <tr
      onClick={(e) => {
        // A click anywhere on the row opens it, except on its own buttons and menus.
        if (!(e.target as HTMLElement).closest('button, a, select, [role="dialog"]')) open();
      }}
      className={clsx('group cursor-pointer border-b border-slate-100 transition last:border-b-0', picked ? 'bg-brand-50/50' : 'hover:bg-slate-50/80 focus-within:bg-slate-50/80')}
    >
      <td className="py-3 pl-5 pr-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className={clsx('h-2 w-2 shrink-0 rounded-full', TEMP_DOT[l.temperature])} title={`${TEMP_LABEL[l.temperature]} lead`} />
          <div className="min-w-0">
            <p className="flex items-center gap-1.5">
              <Link
                to={`/leads/${l.id}`}
                onClick={
                  onPick &&
                  ((e) => {
                    e.preventDefault();
                    onPick();
                  })
                }
                className="truncate font-semibold text-slate-900 outline-none hover:text-brand-700 focus-visible:underline"
              >
                {l.name}
              </Link>
              {l.score >= HOT_SCORE && <Flame className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-label="Hot lead" />}
            </p>
            <p className="truncate text-xs text-slate-500" title={sub}>
              {sub}
            </p>
          </div>
        </div>
      </td>
      <td className="px-3 py-3">
        <StageChip stage={l.stage} />
      </td>
      <td className="px-3 py-3 text-right font-semibold tabular-nums text-slate-900">{value ? (rent ? `${formatINR(value, { short: false })}/mo` : formatINR(value)) : <span className="font-normal text-slate-300">—</span>}</td>
      {showOwner && (
        <td className="px-3 py-3">
          {l.ownerName ? (
            <span className="flex min-w-0 items-center gap-2 text-slate-700">
              <Avatar name={l.ownerName} size="sm" soft />
              <span className="truncate">{l.ownerName}</span>
            </span>
          ) : canAssign && isOpen ? (
            <span className="flex items-center gap-2">
              {!onUnassignedTab && <span className="text-amber-700">Unassigned</span>}
              <AssignControl lead={{ id: l.id, name: l.name, ownerId: l.ownerId }} className={clsx(!onUnassignedTab && 'hidden group-hover:inline-flex group-focus-within:inline-flex')} />
            </span>
          ) : (
            <span className="text-amber-700">Unassigned</span>
          )}
        </td>
      )}
      <td className="px-3 py-3 text-right tabular-nums">
        {!isOpen ? (
          <span className="text-slate-400">—</span>
        ) : l.stale ? (
          <span className="font-medium text-rose-600" title="Longer than usual in this stage">
            Stuck · {l.daysInStage} day{l.daysInStage === 1 ? '' : 's'}
          </span>
        ) : (
          <span className="text-slate-600">
            {l.daysInStage} day{l.daysInStage === 1 ? '' : 's'}
          </span>
        )}
      </td>
      <td className="px-3 py-3">
        <FollowUp l={l} />
      </td>
      <td className="py-3 pl-3 pr-5">
        <div className="flex justify-end">
          <span className="group-hover:hidden group-focus-within:hidden group-has-[[aria-expanded=true]]:hidden">
            <ScoreRing score={l.score} band={scoreBand(l.score, l.stage)} size="xs" />
          </span>
          <MoveMenu l={l} onMove={onMove} className="hidden group-hover:block group-focus-within:block group-has-[[aria-expanded=true]]:block" />
        </div>
      </td>
    </tr>
  );
}

/** The next follow-up with a calendar mark: red when overdue, amber today. Closed leads show when or why they closed. */
function FollowUp({ l }: { l: Lead }) {
  const due = l.nextAction?.dueAt;
  if (l.stage === 'booked') return <span className="text-emerald-700">Booked {shortDate(l.stageChangedAt)}</span>;
  if (l.stage === 'lost') return <span className="block truncate text-slate-500" title={l.lostReason}>{l.lostReason ?? `Lost ${shortDate(l.stageChangedAt)}`}</span>;
  if (!due) return <span className="text-slate-300">—</span>;
  const today = daysFromToday(due) === 0;
  const what = l.nextAction?.title ?? ACTIVITY_LABEL[l.nextAction?.type as ActivityType] ?? 'Follow-up';
  return (
    <span className={clsx('inline-flex items-center gap-1.5 whitespace-nowrap', l.overdue ? 'font-medium text-rose-600' : today ? 'font-medium text-amber-700' : 'text-slate-600')} title={what}>
      {l.overdue ? <AlarmClock className="h-3.5 w-3.5 shrink-0" /> : <CalendarClock className="h-3.5 w-3.5 shrink-0" />}
      {today ? 'Today' : shortDate(due, true)}
    </span>
  );
}

/** The stages a lead can move to, in order, with Lost at the end. */
const MOVE_STAGES: Stage[] = ['new', 'contacted', 'qualified', 'visit', 'negotiation', 'booked', 'lost'];

/** "Move to…" on a row: the stages as a short menu. */
function MoveMenu({ l, onMove, className }: { l: Lead; onMove: (to: Stage) => void; className?: string }) {
  return (
    <Popover
      label={`Move ${l.name} to another stage`}
      align="right"
      wrapClass={className}
      className="!min-w-[12rem] !p-1.5"
      buttonClass={(o) => clsx('inline-flex h-8 items-center gap-1.5 rounded-lg border bg-white px-2.5 text-sm font-medium shadow-sm transition', o ? 'border-slate-300 text-slate-900' : 'border-slate-200 text-slate-700 hover:border-slate-300 hover:text-slate-900')}
      trigger={() => (
        <>
          <ArrowLeftRight className="h-3.5 w-3.5" />
          Move to…
        </>
      )}
    >
      {(close) => (
        <div>
          <p className="px-2 pb-1 pt-0.5 text-xs font-medium text-slate-500">Move to…</p>
          <ul>
            {MOVE_STAGES.map((s) => {
              const current = s === l.stage;
              return (
                <li key={s}>
                  <button
                    type="button"
                    disabled={current}
                    onClick={() => {
                      close();
                      onMove(s);
                    }}
                    className={clsx('flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm transition', current ? 'cursor-default text-slate-400' : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900')}
                  >
                    <span className={clsx('h-2 w-2 shrink-0 rounded-full', STAGE_DOT[STAGE_TONE[s]])} />
                    <span className="flex-1">{s === 'lost' ? 'Lost' : STAGE_META[s].label}</span>
                    {current && <Check className="h-3.5 w-3.5" aria-label="Current stage" />}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Popover>
  );
}

import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { CalendarCheck, CheckCircle2, MapPin, Shuffle, Users } from 'lucide-react';
import { LEAD_SOURCE_LABEL, formatTime, needsOutcome, notCalledReason, outcomeReason, waitText } from '@estate/shared';
import { api } from '../lib/api';
import type { Lead } from '../lib/leads';
import type { AgendaItem } from '../features/activities';
import { useConfirm } from './confirm';
import { useToast } from './toast';
import { Tile, TileHead, TileLink } from './Bento';
import { budgetText, whatAndWhere } from './leadBits';
import { AssignControl, OwnerChip, ReasonChip } from './WorkBits';

/**
 * Today pieces for people who run a team: new leads waiting for an owner,
 * and the team's site visits for the day.
 */

/** How many open leads have no owner, for the admin's alert. */
export function useUnassignedCount() {
  return useQuery({
    queryKey: ['leads', 'unassigned-count'],
    queryFn: () => api.get<{ total: number }>('/leads?ownerId=none&open=true&limit=1'),
  });
}

/** Share every unassigned lead across the team, after asking. */
export function useAssignEvenly() {
  const qc = useQueryClient();
  const toast = useToast();
  const ask = useConfirm();
  const spread = useMutation({
    mutationFn: () => api.post<{ assigned: { lead: string; owner: string }[] }>('/leads/assign-evenly'),
    onSuccess: (r) => {
      for (const key of ['leads', 'lead', 'today', 'team', 'board', 'pipeline-insights', 'agenda']) void qc.invalidateQueries({ queryKey: [key] });
      toast(`Assigned ${r.assigned.length} leads across the team`);
    },
    onError: (e) => toast(e instanceof Error ? e.message : 'Could not assign', 'error'),
  });
  const run = async (n: number) => {
    const ok = await ask({
      title: `Share ${n} lead${n === 1 ? '' : 's'} evenly across the team?`,
      body: 'Each lead goes to the executive with the fewest open leads.',
      confirmLabel: 'Assign evenly',
    });
    if (ok) spread.mutate();
  };
  return { run, pending: spread.isPending };
}

function EvenlyButton({ n, dark, className }: { n: number; dark?: boolean; className?: string }) {
  const even = useAssignEvenly();
  return (
    <button
      onClick={() => void even.run(n)}
      disabled={even.pending}
      className={clsx(
        'inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium shadow-sm transition disabled:opacity-60',
        dark ? 'border-amber-300 bg-white text-amber-900 hover:bg-amber-100' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50',
        className,
      )}
    >
      <Shuffle className="h-3.5 w-3.5" /> Assign all evenly
    </button>
  );
}

/** Admin: an amber row at the top when new leads have no owner. Hidden when none. */
export function UnassignedAlert() {
  const q = useUnassignedCount();
  const even = useAssignEvenly();
  const n = q.data?.total ?? 0;
  if (!n) return null;
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-3xl border border-amber-200 bg-amber-50 p-4 pl-5">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-800">
        <Users className="h-4 w-4" />
      </span>
      <div className="min-w-0 flex-1 basis-56">
        <p className="text-sm font-semibold text-amber-950">
          {n} new lead{n === 1 ? '' : 's'} waiting for an owner
        </p>
        <p className="text-xs text-amber-800">Nobody will call them until someone is assigned.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          onClick={() => void even.run(n)}
          disabled={even.pending}
          className="inline-flex h-9 items-center gap-1.5 rounded-full bg-amber-500 px-4 text-xs font-semibold text-white shadow-sm transition hover:bg-amber-600 disabled:opacity-60"
        >
          <Shuffle className="h-3.5 w-3.5" /> Assign evenly
        </button>
        <Link to="/leads?tab=unassigned" className="inline-flex h-9 items-center rounded-full border border-amber-300 bg-white px-4 text-xs font-medium text-amber-900 hover:bg-amber-100">
          See the leads
        </Link>
      </div>
    </div>
  );
}

/** Manager: the first few unassigned open leads with a one-tap Assign on each. */
export function UnassignedQueue({ className }: { className?: string }) {
  const q = useQuery({
    queryKey: ['leads', 'unassigned-queue'],
    queryFn: () => api.get<{ items: Lead[]; total: number }>('/leads?ownerId=none&open=true&limit=5'),
  });
  const items = q.data?.items ?? [];
  const total = q.data?.total ?? 0;
  return (
    <Tile className={clsx('flex flex-col', className)}>
      <TileHead label="Waiting for an owner" right={total > 0 && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-inset ring-amber-600/20">{total} new</span>} />
      {q.isLoading ? (
        <div className="h-24 animate-pulse rounded-2xl bg-slate-100" />
      ) : !items.length ? (
        <p className="my-auto flex items-center gap-2.5 rounded-2xl bg-slate-50 px-4 py-4 text-sm text-slate-500">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" /> Every new lead has an owner.
        </p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {items.map((l) => {
            const want = [...whatAndWhere(l), budgetText(l)].filter(Boolean).join(' · ');
            const reason = l.createdAt ? notCalledReason(l.createdAt) : { text: 'Waiting', tone: 'amber' as const };
            return (
              <li key={l.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0 flex-1 basis-52">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <Link to={`/leads/${l.id}`} className="truncate text-sm font-medium text-slate-900 hover:text-brand-800 hover:underline">
                      {l.name}
                    </Link>
                    <span className="text-[11px] text-slate-400">{LEAD_SOURCE_LABEL[l.source] ?? l.source}</span>
                  </p>
                  <p className="mt-0.5 truncate text-xs text-slate-500">{want || 'No requirement noted yet'}</p>
                </div>
                <ReasonChip reason={reason} />
                <AssignControl variant="primary" lead={{ id: l.id, name: l.name, ownerId: null }} />
              </li>
            );
          })}
        </ul>
      )}
      {total > 0 && (
        <div className="mt-auto flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4">
          <p className="mr-auto text-xs text-slate-500">
            {total > items.length ? `Showing ${items.length} of ${total}` : `${total} waiting in all`}
          </p>
          <EvenlyButton n={total} />
          <TileLink to="/leads?tab=unassigned">See all</TileLink>
        </div>
      )}
    </Tile>
  );
}

/** Manager: site visits and meetings for the whole team today, plus overdue ones still planned. */
export function TeamVisits({ items, loading, className }: { items: AgendaItem[]; loading: boolean; className?: string }) {
  const now = new Date();
  const rows = items
    .filter((a) => a.status === 'planned' && (a.type === 'site_visit' || a.type === 'meeting'))
    .sort((a, b) => Number(needsOutcome(b, now)) - Number(needsOutcome(a, now)) || +new Date(a.scheduledAt) - +new Date(b.scheduledAt));
  const missing = rows.filter((a) => needsOutcome(a, now)).length;
  const visits = rows.filter((a) => a.type === 'site_visit').length;
  const meetings = rows.length - visits;
  const what = [visits && `${visits} visit${visits === 1 ? '' : 's'}`, meetings && `${meetings} meeting${meetings === 1 ? '' : 's'}`].filter(Boolean).join(', ');
  const head = rows.length ? `${what}${missing ? ` · ${missing} without outcome` : ''}` : '';
  return (
    <Tile className={className}>
      <TileHead label="Team visits and meetings" right={head && <span className={clsx('text-[11px] font-medium', missing ? 'text-rose-600' : 'text-slate-500')}>{head}</span>} />
      {loading ? (
        <div className="h-24 animate-pulse rounded-2xl bg-slate-100" />
      ) : !rows.length ? (
        <p className="flex items-center gap-2.5 rounded-2xl bg-slate-50 px-4 py-4 text-sm text-slate-500">
          <CalendarCheck className="h-4 w-4 shrink-0 text-slate-400" /> No site visits planned today.
        </p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {rows.slice(0, 6).map((a) => {
            const p = a.properties[0];
            const missed = needsOutcome(a, now);
            const late = new Date(a.scheduledAt).getTime() < new Date().setHours(0, 0, 0, 0);
            return (
              <li key={a.id} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 py-3 first:pt-0 last:pb-0">
                <span className="w-[4.5rem] shrink-0 whitespace-nowrap text-sm font-semibold tabular-nums text-slate-800">
                  {formatTime(a.scheduledAt)}
                  {late && <span className="block text-[10px] font-medium text-rose-600">{waitText(a.scheduledAt)} ago</span>}
                </span>
                <div className="min-w-0 flex-1 basis-44">
                  <p className="truncate text-sm font-medium text-slate-900">
                    {a.lead ? (
                      <Link to={`/leads/${a.lead.id}`} className="hover:text-brand-800 hover:underline">
                        {a.lead.name}
                      </Link>
                    ) : (
                      a.title
                    )}
                  </p>
                  <p className="flex items-center gap-1 truncate text-xs text-slate-500">
                    <MapPin className="h-3 w-3 shrink-0 text-slate-400" />
                    <span className="truncate">{p ? [p.title, p.locality].filter(Boolean).join(' · ') : a.title}</span>
                  </p>
                </div>
                {missed && <ReasonChip reason={a.type === 'site_visit' ? { text: 'No outcome yet', tone: 'rose' } : outcomeReason(a)} />}
                <OwnerChip name={a.owner?.name} />
              </li>
            );
          })}
        </ul>
      )}
      {rows.length > 6 && <p className="mt-3 text-center text-xs text-slate-400">+{rows.length - 6} more on Calendar</p>}
    </Tile>
  );
}

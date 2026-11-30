import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { ArrowRight, Check, ChevronDown, ClipboardCheck, PartyPopper, UserRoundPlus } from 'lucide-react';
import { formatINR, relativeDay, type Reason, type ReasonTone } from '@estate/shared';
import { api } from '../lib/api';
import { useAuth, useUsers } from '../lib/auth';
import type { Deal } from '../lib/deals';
import { Avatar } from './ui';
import { useToast } from './toast';
import { useTeam } from './Bento';
import { CompleteDialog, type AgendaItem } from '../features/activities';

/**
 * Small pieces shared by Today, Leads, the lead page and Calendar:
 * reason chips, owner chips, the Assign control, the Record outcome button and the latest bookings.
 */

// ---------------------------------------------------------------------------
// Reason chip

const REASON_TONE: Record<ReasonTone, string> = {
  rose: 'bg-rose-50 text-rose-700 ring-rose-600/15',
  amber: 'bg-amber-50 text-amber-800 ring-amber-600/20',
  sky: 'bg-sky-50 text-sky-700 ring-sky-600/15',
  slate: 'bg-slate-100 text-slate-600 ring-slate-500/10',
};

/** Why something is on the list: "Not called yet · 25 min", "Overdue 2 days", "Visit over: record outcome". */
export function ReasonChip({ reason, className }: { reason: Reason; className?: string }) {
  return <span className={clsx('inline-flex max-w-full items-center truncate rounded-full px-2 py-0.5 text-[0.7333rem] font-medium ring-1 ring-inset', REASON_TONE[reason.tone], className)}>{reason.text}</span>;
}

// ---------------------------------------------------------------------------
// Owner chip

/** Who owns a lead: a small avatar and first name, or an amber "Unassigned" pill. */
export function OwnerChip({ name, className, full }: { name: string | null | undefined; className?: string; full?: boolean }) {
  if (!name)
    return <span className={clsx('inline-flex shrink-0 items-center rounded-full bg-amber-50 px-2 py-0.5 text-[0.7333rem] font-medium text-amber-800 ring-1 ring-inset ring-amber-600/20', className)}>Unassigned</span>;
  return (
    <span className={clsx('inline-flex min-w-0 shrink-0 items-center gap-1.5 text-xs text-slate-600', className)} title={`Owner: ${name}`}>
      <Avatar name={name} size="sm" soft />
      <span className="truncate">{full ? name : name.split(' ')[0]}</span>
    </span>
  );
}

// ---------------------------------------------------------------------------
// Assign control

export type Assignee = { id: string; name: string; open: number };

/** Executives with their open-lead counts, fewest first. Uses team numbers when the role can see them. */
export function useAssignees() {
  const { can } = useAuth();
  const team = useTeam();
  const users = useUsers();
  const enabled = can('lead.assign');
  const rows: Assignee[] = enabled
    ? team.data?.team.map((t) => ({ id: t.id, name: t.name, open: t.open })) ??
      (users.data ?? []).filter((u) => u.active && u.role === 'executive').map((u) => ({ id: u.id, name: u.name, open: 0 }))
    : [];
  return [...rows].sort((a, b) => a.open - b.open || a.name.localeCompare(b.name));
}

/** Assign one lead and refresh everything that shows owners. */
export function useAssign() {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: ({ leadId, ownerId }: { leadId: string; ownerId: string; ownerName: string; leadName: string }) => api.post(`/leads/${leadId}/assign`, { ownerId }),
    onSuccess: (_r, v) => {
      for (const key of ['leads', 'lead', 'today', 'team', 'board', 'pipeline-insights', 'agenda']) void qc.invalidateQueries({ queryKey: [key] });
      toast(`${v.leadName.split(' ')[0]} assigned to ${v.ownerName.split(' ')[0]}`);
    },
    onError: (e) => toast(e instanceof Error ? e.message : 'Could not assign', 'error'),
  });
}

/**
 * Pick an executive for a lead. The menu lists executives with their open leads,
 * fewest first, and marks the suggestion. Variants:
 * - `button`: a small "Assign" / "Reassign" button (rows, the lead page);
 * - `primary`: a filled "Assign to Divya" button with a menu arrow (the unassigned queue).
 */
export function AssignControl({
  lead,
  variant = 'button',
  className,
  align = 'right',
}: {
  lead: { id: string; name: string; ownerId: string | null };
  variant?: 'button' | 'primary';
  className?: string;
  align?: 'left' | 'right';
}) {
  const { can } = useAuth();
  const people = useAssignees();
  const assign = useAssign();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);
  if (!can('lead.assign')) return null;

  const choices = people.filter((p) => p.id !== lead.ownerId);
  const suggested = choices[0];
  const pick = (p: Assignee) => {
    setOpen(false);
    assign.mutate({ leadId: lead.id, ownerId: p.id, ownerName: p.name, leadName: lead.name });
  };
  const label = lead.ownerId ? 'Reassign' : 'Assign';

  return (
    <div ref={box} className={clsx('relative inline-flex', className)}>
      {variant === 'primary' && suggested ? (
        <span className="inline-flex overflow-hidden rounded-full bg-slate-900 text-white shadow-sm">
          <button onClick={() => pick(suggested)} disabled={assign.isPending} className="inline-flex h-8 items-center gap-1.5 pl-3 pr-2 text-xs font-medium hover:bg-slate-800 disabled:opacity-60" title="Fewest open leads">
            <UserRoundPlus className="h-3.5 w-3.5" /> Assign to {suggested.name.split(' ')[0]}
          </button>
          <button onClick={() => setOpen((o) => !o)} className="flex h-8 w-7 items-center justify-center border-l border-white/15 hover:bg-slate-800" aria-label={`Choose who gets ${lead.name}`} aria-expanded={open}>
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
        </span>
      ) : (
        <button
          onClick={() => setOpen((o) => !o)}
          disabled={assign.isPending}
          aria-expanded={open}
          className={clsx(
            'inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium shadow-sm transition disabled:opacity-60',
            lead.ownerId ? 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50' : 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100',
          )}
        >
          <UserRoundPlus className="h-3.5 w-3.5" /> {label}
          <ChevronDown className="h-3 w-3 opacity-60" />
        </button>
      )}
      {open && (
        <div role="menu" className={clsx('absolute top-full z-40 mt-1.5 w-64 overflow-hidden rounded-2xl border border-slate-200 bg-white p-1.5 text-left shadow-pop', align === 'right' ? 'right-0' : 'left-0')}>
          <p className="px-2.5 pb-1 pt-1.5 text-[0.7333rem] font-semibold uppercase tracking-[0.08em] text-slate-400">{label} {lead.name.split(' ')[0]} to</p>
          {!choices.length && <p className="px-2.5 py-2 text-sm text-slate-500">No other salespeople yet.</p>}
          {choices.map((p, i) => (
            <button key={p.id} role="menuitem" onClick={() => pick(p)} className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm hover:bg-slate-50 focus:bg-slate-50 focus:outline-none">
              <Avatar name={p.name} size="sm" soft />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-slate-800">{p.name}</span>
                <span className="block text-[0.7333rem] text-slate-500">
                  {p.open} open lead{p.open === 1 ? '' : 's'}
                  {i === 0 && <span className="ml-1.5 font-medium text-emerald-700">· fewest</span>}
                </span>
              </span>
              {i === 0 && <Check className="h-4 w-4 text-emerald-600" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Record outcome

/** "Record outcome" for a finished visit, call or meeting: opens the existing outcome dialog. */
export function RecordOutcomeButton({ item, size = 'md', className, children }: { item: Pick<AgendaItem, 'id' | 'type' | 'title' | 'lead' | 'properties'>; size?: 'sm' | 'md'; className?: string; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  if (!item.lead) return null;
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className={clsx(
          'inline-flex shrink-0 items-center gap-1.5 rounded-full bg-amber-500 font-medium text-white shadow-sm transition hover:bg-amber-600',
          size === 'sm' ? 'h-7 px-2.5 text-[0.7333rem]' : 'h-8 px-3 text-xs',
          className,
        )}
      >
        <ClipboardCheck className={size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4'} /> {children ?? 'Record outcome'}
      </button>
      {open && <CompleteDialog id={item.id} type={item.type} title={item.title} leadId={item.lead.id} leadName={item.lead.name} properties={item.properties} onClose={() => setOpen(false)} />}
    </>
  );
}

// ---------------------------------------------------------------------------
// Latest bookings

/** Booked deals, newest first, with who booked what, for how much, and when. */
export function useLatestBookings(limit = 4) {
  return useQuery({
    queryKey: ['deals', 'latest-bookings'],
    queryFn: () => api.get<{ items: Deal[] }>('/deals?status=booked,registered'),
    select: (d) =>
      d.items
        .filter((x) => x.booking)
        .sort((a, b) => new Date(b.booking!.confirmedAt).getTime() - new Date(a.booking!.confirmedAt).getTime())
        .slice(0, limit),
  });
}

/** The latest bookings as a short list; `dark` for use inside a dark tile. */
export function LatestBookings({ limit = 3, dark, className }: { limit?: number; dark?: boolean; className?: string }) {
  const q = useLatestBookings(limit);
  const items = q.data ?? [];
  return (
    <div className={className}>
      <div className="mb-2 flex items-center justify-between">
        <p className={clsx('text-[0.7333rem] font-semibold uppercase tracking-[0.08em]', dark ? 'text-white/50' : 'text-slate-400')}>Latest bookings</p>
        <Link to="/deals" className={clsx('flex items-center gap-1 text-xs font-medium hover:underline', dark ? 'text-white/70' : 'text-brand-700')}>
          All <ArrowRight className="h-3 w-3" />
        </Link>
      </div>
      {q.isLoading ? (
        <div className={clsx('h-16 animate-pulse rounded-2xl', dark ? 'bg-white/5' : 'bg-slate-100')} />
      ) : !items.length ? (
        <p className={clsx('rounded-2xl px-3 py-3 text-sm', dark ? 'bg-white/5 text-white/60' : 'bg-slate-50 text-slate-500')}>No bookings yet. They show here the moment one is confirmed.</p>
      ) : (
        <ul className="space-y-1.5">
          {items.map((d) => (
            <li key={d.id}>
              <Link to={`/leads/${d.lead?.id}`} className={clsx('flex items-center gap-3 rounded-2xl px-3 py-2 transition', dark ? 'bg-white/5 hover:bg-white/10' : 'bg-emerald-50/60 hover:bg-emerald-50')}>
                <span className={clsx('flex h-8 w-8 shrink-0 items-center justify-center rounded-full', dark ? 'bg-emerald-400/20 text-emerald-200' : 'bg-emerald-100 text-emerald-700')}>
                  <PartyPopper className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className={clsx('block truncate text-sm font-medium', dark ? 'text-white' : 'text-slate-900')}>
                    {d.lead?.name} <span className={dark ? 'text-white/50' : 'text-slate-400'}>·</span> <span className={clsx('font-normal', dark ? 'text-white/70' : 'text-slate-600')}>{d.property?.title}</span>
                  </span>
                  <span className={clsx('block truncate text-[0.7333rem]', dark ? 'text-white/50' : 'text-slate-500')}>
                    {d.lead?.owner ? `by ${d.lead.owner.split(' ')[0]} · ` : ''}
                    {relativeDay(d.booking!.confirmedAt)}
                  </span>
                </span>
                <span className={clsx('shrink-0 text-sm font-semibold tabular-nums', dark ? 'text-emerald-200' : 'text-emerald-700')}>{formatINR(d.agreedPrice ?? d.currentPrice)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

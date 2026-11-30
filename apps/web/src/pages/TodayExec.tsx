import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { ArrowRight, CalendarDays, ChevronLeft, ChevronRight, Flame, MessageCircle, Phone, Send, Sparkles, UserPlus } from 'lucide-react';
import { ACTIVITY_LABEL, DEAL_STATUS_LABEL, OPEN_STAGES, STAGE_META, dayHeadline, formatINR, formatTime, rankPriorities, relativeDay, type Stage } from '@estate/shared';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { waLink, type Lead } from '../lib/leads';
import type { Deal } from '../lib/deals';
import type { Property } from '../lib/property';
import { Button } from '../components/ui';
import { DayHeadline, Tile, TileHead } from '../components/Bento';
import { PropertyCover } from '../components/PropertyCard';
import { NewLead } from '../components/NewLead';
import { DealDrawer } from '../components/DealDrawer';
import type { AgendaItem } from '../features/activities';
import { Priorities, type PriorityRow } from '../components/Priorities';
import { RecordOutcomeButton } from '../components/WorkBits';
import { Reasons, ShareDialog } from '../features/matching';
import { useAssistant, useAssistantPage } from '../ai/assistant';

type Day = { overdue: AgendaItem[]; today: AgendaItem[]; doneToday: number; newLeads: Lead[]; noNextStep: Lead[] };
type Column = { stage: Stage; leads: Lead[] };
type Match = { lead: { id: string; name: string }; property: Property; fit: 'strong' | 'good' | 'partial'; reasons: { ok: 'yes' | 'near' | 'no' | 'info'; text: string }[] };

/**
 * The executive's first screen: how the day is going, what's next, where the
 * pipeline stands, the customer most worth a call, and deals close to money.
 */
export function TodayExec() {
  const { user } = useAuth();
  const assistant = useAssistant();
  const [adding, setAdding] = useState(false);
  useAssistantPage({ page: 'Today', suggestions: ['Plan my day', 'Which of my leads need attention?', 'Draft a follow-up for my hottest lead'] });

  const day = useQuery({ queryKey: ['today'], queryFn: () => api.get<Day>('/activities/today'), refetchInterval: 120_000 });
  const board = useQuery({ queryKey: ['board', '', ''], queryFn: () => api.get<{ columns: Column[] }>('/pipeline/board') });
  const deals = useQuery({ queryKey: ['deals', 'mine-open'], queryFn: () => api.get<{ items: Deal[] }>('/deals?status=negotiating,approval,approved,booked') });
  const matches = useQuery({ queryKey: ['best-matches'], queryFn: () => api.get<{ items: Match[] }>('/matching/today') });

  const d = day.data;
  const today = d?.today ?? [];
  const priorities = d ? rankPriorities({ newLeads: d.newLeads, overdue: d.overdue, today: d.today, noNextStep: d.noNextStep }) : [];

  return (
    <div className="space-y-4">
      <DayHeadline
        line={d ? dayHeadline(d, priorities[0]) : ''}
        actions={
          <>
          <Button className="rounded-full" icon={<UserPlus className="h-4 w-4" />} onClick={() => setAdding(true)}>
            New lead
          </Button>
          <Button variant="primary" className="rounded-full bg-slate-900 hover:bg-slate-800" icon={<Sparkles className="h-4 w-4" />} onClick={() => assistant.ask('Plan my day: what should I do first and why?')}>
            Plan my day
          </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <DayProgress d={d} first={priorities[0]} name={user?.name.split(' ')[0] ?? ''} className="lg:col-span-5 lg:col-start-1 lg:row-start-1" />
        {/* On wide screens the list fills the height of Your day + Today and scrolls inside; it never stretches them. */}
        <div className="lg:relative lg:col-span-7 lg:col-start-6 lg:row-span-2 lg:row-start-1">
          <Priorities rows={priorities} loading={day.isLoading} className="lg:absolute lg:inset-0" />
        </div>
        <Timeline items={today} overdue={d?.overdue.length ?? 0} className="lg:col-span-5 lg:col-start-1 lg:row-start-2" />

        <PipelineTile columns={board.data?.columns} className="lg:col-span-3" />
        <Spotlight columns={board.data?.columns} matches={matches.data?.items} className="lg:col-span-4" />
        <DealsTile deals={deals.data?.items} className="lg:col-span-5" />

        <MatchOfTheDay matches={matches.data?.items} className="lg:col-span-12" />
      </div>
      <NewLead open={adding} onClose={() => setAdding(false)} />
    </div>
  );
}

/** How the day is going: done vs planned, and the very next thing with a call button. */
function DayProgress({ d, first, name, className }: { d?: Day; first?: PriorityRow; name: string; className?: string }) {
  const planned = (d?.today.length ?? 0) + (d?.overdue.length ?? 0);
  const done = d?.doneToday ?? 0;
  const total = Math.max(1, planned + done);
  const a = first?.activity;
  const phone = first?.lead.phone;
  const line1 = !first
    ? ''
    : first.kind === 'new'
      ? 'Start here · new lead'
      : first.kind === 'outcome'
        ? `${first.reason.text.split(':')[0]} · ${relativeDay(a!.scheduledAt).toLowerCase()}`
        : first.kind === 'overdue'
          ? `Overdue · was ${relativeDay(a!.scheduledAt).toLowerCase()}`
          : first.kind === 'today'
            ? `Next · ${formatTime(a!.scheduledAt)}`
            : 'No next step planned';
  const line3 = a ? a.title : first?.kind === 'new' ? 'Not called yet. Make the first call.' : first ? 'Plan the next step with this lead.' : '';
  return (
    <section className={clsx('relative overflow-hidden rounded-3xl bg-gradient-to-br from-brand-900 to-brand-700 p-6 text-white', className)}>
      <div className="absolute -right-10 -top-10 h-40 w-40 rounded-full bg-white/5" />
      <p className="text-[0.7333rem] font-semibold uppercase tracking-[0.08em] text-white/50">Your day</p>
      <div className="mt-2 flex items-end gap-3">
        <span className="text-6xl font-semibold tracking-tight">{done}</span>
        <span className="pb-2 text-lg text-white/60">of {planned + done} done</span>
        {d && d.overdue.length > 0 && <span className="mb-2 ml-auto rounded-full bg-rose-400/20 px-2.5 py-1 text-xs font-medium text-rose-100">{d.overdue.length} overdue</span>}
      </div>
      <div className="mt-4 flex h-2.5 gap-1">
        {Array.from({ length: total }, (_, i) => (
          <span key={i} className={clsx('flex-1 rounded-full', i < done ? 'bg-lime-300' : i < done + (d?.overdue.length ?? 0) ? 'bg-rose-300/70' : 'bg-white/15')} />
        ))}
      </div>
      <div className="mt-6 rounded-2xl bg-white/10 p-4 backdrop-blur">
        {first ? (
          <div className="flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-xs text-white/60">{line1}</p>
              <p className="truncate font-medium">
                {a ? `${ACTIVITY_LABEL[a.type]} with ` : ''}
                <Link to={`/leads/${first.lead.id}`} className="underline decoration-white/30 underline-offset-2 hover:decoration-white">
                  {first.lead.name}
                </Link>
              </p>
              <p className="truncate text-xs text-white/60">{line3}</p>
            </div>
            {first.kind === 'outcome' && a && <RecordOutcomeButton item={a} />}
            <a href={`tel:${phone}`} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-lime-300 text-brand-900 transition hover:bg-lime-200" aria-label={`Call ${first.lead.name}`}>
              <Phone className="h-5 w-5" />
            </a>
          </div>
        ) : (
          <p className="text-sm text-white/80">Nothing else planned{name ? `, ${name}` : ''}. Call a new lead or send a match below.</p>
        )}
      </div>
    </section>
  );
}

const STAGE_BAR: Partial<Record<Stage, string>> = { new: 'bg-sky-400', contacted: 'bg-slate-400', qualified: 'bg-brand-500', visit: 'bg-ai-500', negotiation: 'bg-amber-400' };

function PipelineTile({ columns, className }: { columns?: Column[]; className?: string }) {
  const open = (columns ?? []).filter((c) => OPEN_STAGES.includes(c.stage));
  const total = open.reduce((s, c) => s + c.leads.length, 0);
  const hot = open.reduce((s, c) => s + c.leads.filter((l) => l.temperature === 'hot').length, 0);
  const max = Math.max(1, ...open.map((c) => c.leads.length));
  return (
    <Tile className={className}>
      <TileHead label="My pipeline" />
      <p className="text-5xl font-semibold tracking-tight text-slate-900">{total}</p>
      <p className="mt-1 text-xs text-slate-500">
        open leads · <span className="font-medium text-rose-600">{hot} hot</span>
      </p>
      <ul className="mt-4 space-y-2.5">
        {open.map((c) => (
          <li key={c.stage}>
            <Link to={`/leads?stages=${c.stage}`} className="group grid grid-cols-[5.0667rem_1fr_1.3333rem] items-center gap-2 text-xs">
              <span className="text-slate-600 group-hover:text-slate-900">{STAGE_META[c.stage].label}</span>
              <span className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                <span className={clsx('block h-full rounded-full', STAGE_BAR[c.stage])} style={{ width: `${(c.leads.length / max) * 100}%` }} />
              </span>
              <span className="text-right font-medium text-slate-800">{c.leads.length}</span>
            </Link>
          </li>
        ))}
      </ul>
      <Link to="/leads?view=board" className="mt-4 flex items-center justify-center gap-1 text-xs font-medium text-brand-700 hover:underline">
        Open the board <ArrowRight className="h-3 w-3" />
      </Link>
    </Tile>
  );
}

function Timeline({ items, overdue, className }: { items: AgendaItem[]; overdue: number; className?: string }) {
  return (
    <Tile className={className}>
      <TileHead label={`Today · ${new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`} right={<Link to="/calendar" className="text-slate-400 hover:text-slate-700" aria-label="Calendar"><CalendarDays className="h-4 w-4" /></Link>} />
      {!items.length ? (
        <p className="py-8 text-center text-sm text-slate-400">{overdue ? `No more appointments today. ${overdue} overdue ${overdue === 1 ? 'item is' : 'items are'} in your priorities.` : 'Nothing booked today.'}</p>
      ) : (
        <ol className="relative space-y-4 before:absolute before:bottom-2 before:left-[3.9333rem] before:top-2 before:w-px before:bg-slate-100">
          {items.slice(0, 5).map((a) => (
            <li key={a.id} className="relative grid grid-cols-[3.4667rem_1.0667rem_1fr] items-start gap-1">
              <span className="pt-0.5 text-xs font-semibold text-slate-700">{formatTime(a.scheduledAt).replace(' ', ' ')}</span>
              <span className={clsx('relative z-10 mt-1.5 h-2.5 w-2.5 justify-self-center rounded-full ring-4 ring-white', a.type === 'site_visit' ? 'bg-ai-500' : a.type === 'meeting' ? 'bg-amber-400' : 'bg-brand-500')} />
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium text-slate-900">
                  {ACTIVITY_LABEL[a.type]} · {a.lead && <Link to={`/leads/${a.lead.id}`} className="hover:text-brand-800">{a.lead.name}</Link>}
                </span>
                <span className="block truncate text-xs text-slate-400">{a.properties[0]?.title ?? a.title}</span>
              </span>
            </li>
          ))}
        </ol>
      )}
      {items.length > 5 && <p className="mt-3 text-center text-xs text-slate-400">+{items.length - 5} more</p>}
      <Link to="/calendar" className="mt-4 flex items-center justify-center gap-1 text-xs font-medium text-brand-700 hover:underline">
        Full calendar <ArrowRight className="h-3 w-3" />
      </Link>
    </Tile>
  );
}

/** Dots plus previous/next, for tiles that rotate through a few items. */
function Pager({ count, index, onChange, label }: { count: number; index: number; onChange: (i: number) => void; label: string }) {
  if (count < 2) return null;
  const arrow = 'flex h-7 w-7 items-center justify-center rounded-full border border-slate-200 text-slate-500 transition hover:bg-slate-50 hover:text-slate-800';
  return (
    <div className="flex items-center gap-1.5">
      <button className={arrow} onClick={() => onChange((index - 1 + count) % count)} aria-label={`Previous ${label}`}>
        <ChevronLeft className="h-4 w-4" />
      </button>
      {Array.from({ length: count }, (_, i) => (
        <button key={i} onClick={() => onChange(i)} aria-label={`${label} ${i + 1} of ${count}`} className={clsx('h-1.5 rounded-full transition-all', i === index ? 'w-4 bg-slate-800' : 'w-1.5 bg-slate-300 hover:bg-slate-400')} />
      ))}
      <button className={arrow} onClick={() => onChange((index + 1) % count)} aria-label={`Next ${label}`}>
        <ChevronRight className="h-4 w-4" />
      </button>
    </div>
  );
}

/** The three customers most worth a call right now, one at a time, with what to send them. */
function Spotlight({ columns, matches, className }: { columns?: Column[]; matches?: Match[]; className?: string }) {
  const [sharing, setSharing] = useState(false);
  const [at, setAt] = useState(0);
  const order: Stage[] = ['negotiation', 'visit', 'qualified', 'contacted', 'new'];
  const candidates = (columns ?? []).filter((c) => order.includes(c.stage)).flatMap((c) => c.leads);
  const top3 = candidates.sort((a, b) => Number(b.temperature === 'hot') - Number(a.temperature === 'hot') || order.indexOf(a.stage) - order.indexOf(b.stage)).slice(0, 3);
  const lead = top3[at] ?? top3[0];
  const direct = useQuery({ queryKey: ['matches', lead?.id, 'top'], queryFn: () => api.get<{ items: { property: Property; fit: Match['fit']; reasons: Match['reasons'] }[] }>(`/matching/lead/${lead!.id}?limit=1`), enabled: !!lead });
  const top = matches?.find((m) => m.lead.id === lead?.id) ?? direct.data?.items[0];
  if (!lead) return <Tile className={className}><TileHead label="Spotlight" /><p className="text-sm text-slate-400">No open customers yet.</p></Tile>;
  return (
    <Tile className={clsx('flex flex-col', className)}>
      <TileHead label="Spotlight" right={<Pager count={top3.length} index={at} onChange={setAt} label="customer" />} />
      <Link to={`/leads/${lead.id}`} className="block">
        <p className="flex items-center gap-2 text-lg font-semibold text-slate-900 hover:text-brand-800">
          <span className="truncate">{lead.name}</span>
          {lead.temperature === 'hot' && (
            <span className="flex shrink-0 items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[0.7333rem] font-medium text-rose-600">
              <Flame className="h-3 w-3" /> Hot
            </span>
          )}
        </p>
        <p className="text-xs text-slate-500">
          {STAGE_META[lead.stage].label} · {lead.summary}
        </p>
      </Link>
      <div className="mt-3 rounded-2xl bg-slate-50 p-3 text-xs text-slate-600">
        {lead.nextAction?.dueAt ? (
          <p>
            Next: <b className="text-slate-800">{lead.nextAction.title}</b> · {relativeDay(lead.nextAction.dueAt).toLowerCase()}
          </p>
        ) : (
          <p className="text-amber-700">No next step planned — call today.</p>
        )}
        {top && (
          <p className="mt-1.5">
            Best fit: <Link to={`/properties/${top.property.id}`} className="font-medium text-slate-800 hover:underline">{top.property.title}</Link> · {formatINR(top.property.price)}
          </p>
        )}
      </div>
      <div className="mt-auto flex flex-wrap gap-2 pt-4">
        <a href={waLink(lead.phone)} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-full bg-slate-900 px-3 text-xs font-medium text-white hover:bg-slate-800">
          <MessageCircle className="h-4 w-4" /> Message
        </a>
        <a href={`tel:${lead.phone}`} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50">
          <Phone className="h-4 w-4" /> Call
        </a>
        {top && (
          <button onClick={() => setSharing(true)} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50">
            <Send className="h-4 w-4" /> Send match
          </button>
        )}
      </div>
      {sharing && top && <ShareDialog lead={{ id: lead.id, name: lead.name, phone: lead.phone }} propertyIds={[top.property.id]} onClose={() => setSharing(false)} />}
    </Tile>
  );
}

const STEPS = ['Offer', 'Approval', 'Agreed', 'Booked', 'Paid'];

/** Each deal on the road to money, as a five-step track. */
function DealsTile({ deals, className }: { deals?: Deal[]; className?: string }) {
  const [open, setOpen] = useState<string | null>(null);
  const summary = useQuery({ queryKey: ['deals-summary'], queryFn: () => api.get<{ negotiating: { value: number }; bookedThisMonth: { count: number; value: number }; dueSoon: { amount: number }[] }>('/deals/summary') });
  const list = (deals ?? []).slice(0, 4);
  const value = (deals ?? []).reduce((s, d) => s + (d.agreedPrice ?? d.currentPrice), 0);
  const stepOf = (d: Deal) => (d.status === 'negotiating' ? 1 : d.status === 'approval' ? 2 : d.status === 'approved' ? 3 : d.payments.every((p) => p.status === 'paid') ? 5 : 4);
  return (
    <Tile className={clsx('flex flex-col', className)}>
      <TileHead label={`Deals in motion · ${formatINR(value)}`} right={<Link to="/deals" className="text-xs font-medium text-brand-700 hover:underline">All deals →</Link>} />
      {!list.length ? (
        <p className="py-8 text-center text-sm text-slate-400">No negotiations yet. Start one from a customer's page.</p>
      ) : (
        <ul className="space-y-4">
          {list.map((d) => {
            const step = stepOf(d);
            const stuck = d.status === 'approval';
            return (
              <li key={d.id}>
                <button onClick={() => setOpen(d.id)} className="grid w-full grid-cols-[5.8667rem_1fr] items-center gap-3 text-left sm:grid-cols-[6.4rem_1fr_7.3333rem]">
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-slate-900">{formatINR(d.agreedPrice ?? d.currentPrice)}</span>
                    <span className="block truncate text-[0.7333rem] text-slate-400">{d.lead?.name}</span>
                  </span>
                  <span className="flex gap-1">
                    {STEPS.map((s, i) => (
                      <span key={s} title={s} className={clsx('h-2 flex-1 rounded-full', i < step - 1 ? 'bg-brand-600' : i === step - 1 ? (stuck ? 'bg-amber-400' : 'bg-brand-400') : 'bg-slate-100')} />
                    ))}
                  </span>
                  <span className={clsx('hidden truncate text-right text-[0.7333rem] sm:block', stuck ? 'font-medium text-amber-700' : 'text-slate-500')}>
                    {d.status === 'booked' ? `${Math.round((d.paid / (d.agreedPrice ?? 1)) * 100)}% paid` : DEAL_STATUS_LABEL[d.status]}
                  </span>
                </button>
              </li>
            );
          })}
          <li className="grid grid-cols-[5.8667rem_1fr] gap-3 sm:grid-cols-[6.4rem_1fr_7.3333rem]">
            <span />
            <span className="flex gap-1 text-[0.6rem] uppercase tracking-wide text-slate-400">
              {STEPS.map((s) => (
                <span key={s} className="flex-1 text-center">
                  {s}
                </span>
              ))}
            </span>
          </li>
        </ul>
      )}
      {summary.data && (
        <div className="mt-auto grid grid-cols-3 gap-2 border-t border-slate-100 pt-4">
          {[
            ['Negotiating', formatINR(summary.data.negotiating.value) || '—'],
            ['Booked this month', summary.data.bookedThisMonth.count ? formatINR(summary.data.bookedThisMonth.value) : '—'],
            ['Due in 30 days', summary.data.dueSoon.length ? formatINR(summary.data.dueSoon.reduce((t, p) => t + p.amount, 0)) : '—'],
          ].map(([k, v]) => (
            <div key={k}>
              <p className="text-[0.7333rem] text-slate-400">{k}</p>
              <p className="text-sm font-semibold text-slate-900">{v}</p>
            </div>
          ))}
        </div>
      )}
      {open && <DealDrawer id={open} onClose={() => setOpen(null)} />}
    </Tile>
  );
}

/** The three best unsent matches, one at a time, big enough to act on. */
function MatchOfTheDay({ matches, className }: { matches?: Match[]; className?: string }) {
  const [sharing, setSharing] = useState(false);
  const [at, setAt] = useState(0);
  const leads = useQuery({ queryKey: ['leads', 'phones'], queryFn: () => api.get<{ items: Lead[] }>('/leads?open=true&limit=300'), enabled: !!matches?.length });
  const top3 = (matches ?? []).slice(0, 3);
  const m = top3[at] ?? top3[0];
  if (!m) return null;
  const lead = leads.data?.items.find((l) => l.id === m.lead.id);
  return (
    <section className={clsx('overflow-hidden rounded-3xl border border-slate-200/70 bg-white shadow-card', className)}>
      <div className="grid md:grid-cols-[21.3333rem_1fr]">
        <div className="relative">
          <PropertyCover property={m.property} className="h-48 w-full md:h-full" iconSize="h-14 w-14" />
          <span className="absolute left-4 top-4 flex items-center gap-1 rounded-full bg-white/95 px-2.5 py-1 text-[0.7333rem] font-semibold text-slate-800 shadow-sm">
            <Sparkles className="h-3 w-3 text-ai-600" /> {top3.length > 1 ? `Top match ${top3.indexOf(m) + 1} of ${top3.length}` : 'Match of the day'}
          </span>
        </div>
        <div className="flex flex-col gap-4 p-6 md:flex-row md:items-center">
          <div className="min-w-0 flex-1">
            <p className="text-xl font-semibold tracking-tight text-slate-900">
              {m.property.title} <span className="ml-1 text-brand-700">{formatINR(m.property.price)}</span>
            </p>
            <p className="mt-1 text-sm text-slate-500">
              A {m.fit} fit for <Link to={`/leads/${m.lead.id}`} className="font-medium text-slate-800 hover:underline">{m.lead.name}</Link>, and you haven't sent it yet.
            </p>
            <div className="mt-2">
              <Reasons reasons={m.reasons} max={3} />
            </div>
            <div className="mt-4">
              <Pager count={top3.length} index={top3.indexOf(m)} onChange={setAt} label="match" />
            </div>
          </div>
          <div className="flex shrink-0 flex-col gap-2 md:w-48">
            <button disabled={!lead} onClick={() => setSharing(true)} className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50">
              <Send className="h-4 w-4" /> Send to {m.lead.name.split(' ')[0]}
            </button>
            <Link to={`/properties/${m.property.id}`} className="inline-flex h-11 items-center justify-center rounded-full border border-slate-200 px-4 text-sm font-medium text-slate-700 hover:bg-slate-50">
              View listing
            </Link>
          </div>
        </div>
      </div>
      {sharing && lead && <ShareDialog lead={{ id: lead.id, name: lead.name, phone: lead.phone }} propertyIds={[m.property.id]} onClose={() => setSharing(false)} />}
    </section>
  );
}

import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { Bell, CalendarClock, CalendarDays, CalendarPlus, Check, Clock, MessageCircle, Phone, X } from 'lucide-react';
import { ACTIVITY_LABEL, CALL_OUTCOMES, OPEN_STAGES, STAGE_META, VISIT_INTEREST, formatTime, needsOutcome, relativeDay, type ActivityType, type Stage } from '@estate/shared';
import { api, ApiError, qs } from '../lib/api';
import { waLink, type Lead, type TimelineItem } from '../lib/leads';
import { priceLabel, type Property } from '../lib/property';
import { Button, ErrorNote, Input, Modal, Textarea } from '../components/ui';
import { useToast } from '../components/toast';
import { RecordOutcomeButton } from '../components/WorkBits';
import { PlannedActionsSlot, composerTabs } from '../pages/LeadDetail';
import { MoveDialog, useMove } from './pipeline';
import { leadSlots } from '../slots-leads';

export type AgendaItem = {
  id: string;
  type: ActivityType;
  status: string;
  title: string;
  scheduledAt: string;
  durationMin: number;
  notes?: string;
  rescheduled: boolean;
  lead: { id: string; name: string; phone: string; stage: string } | null;
  owner: { id: string; name: string } | null;
  properties: { id: string; title: string; locality?: string }[];
  viaAI: boolean;
};

const PLAN_TYPES: ActivityType[] = ['call', 'site_visit', 'meeting', 'whatsapp', 'task'];

function at(daysFromNow: number, hour: number, minute = 0) {
  const d = new Date();
  d.setDate(d.getDate() + daysFromNow);
  d.setHours(hour, minute, 0, 0);
  return d;
}
function nextWeekday(day: number, hour: number) {
  const d = new Date();
  d.setDate(d.getDate() + (((day - d.getDay() + 7) % 7) || 7));
  d.setHours(hour, 0, 0, 0);
  return d;
}
const toLocalInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

/** Quick picks for the times salespeople actually use, plus an exact picker. */
export function WhenPicker({ value, onChange }: { value: Date | null; onChange: (d: Date) => void }) {
  const now = new Date();
  const picks: [string, Date][] = [
    ['In 1 hour', new Date(Math.ceil((now.getTime() + 3_600_000) / 900_000) * 900_000)],
    ...(now.getHours() < 17 ? ([['This evening', at(0, 18)]] as [string, Date][]) : []),
    ['Tomorrow 11 am', at(1, 11)],
    ['Tomorrow 5 pm', at(1, 17)],
    ['Saturday 11 am', nextWeekday(6, 11)],
    ['Sunday 11 am', nextWeekday(0, 11)],
  ];
  return (
    <div>
      <div className="flex flex-wrap gap-1.5">
        {picks.map(([label, d]) => (
          <button key={label} type="button" onClick={() => onChange(d)} className={clsx('rounded-full border px-2.5 py-1 text-xs', value && Math.abs(value.getTime() - d.getTime()) < 60_000 ? 'border-brand-500 bg-brand-700 text-white' : 'border-slate-200 text-slate-600 hover:border-slate-300')}>
            {label}
          </button>
        ))}
      </div>
      <Input type="datetime-local" className="mt-2" value={value ? toLocalInput(value) : ''} onChange={(e) => e.target.value && onChange(new Date(e.target.value))} />
    </div>
  );
}

function PropertyPicker({ lead, value, onChange }: { lead: Lead; value: string[]; onChange: (ids: string[]) => void }) {
  const [q, setQ] = useState('');
  const list = useQuery({
    queryKey: ['visit-props', lead.id, q],
    queryFn: () => api.get<{ items: Property[] }>(`/properties${qs({ q: q || lead.summary.replace(/·/g, ' '), availability: ['available', 'held'], limit: 6 })}`),
  });
  return (
    <div>
      <Input placeholder="Which properties? Search…" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="mt-1.5 max-h-40 space-y-1 overflow-y-auto">
        {list.data?.items.map((p) => {
          const on = value.includes(p.id);
          return (
            <button key={p.id} type="button" onClick={() => onChange(on ? value.filter((x) => x !== p.id) : [...value, p.id])} className={clsx('flex w-full items-center justify-between rounded-lg border px-2.5 py-1.5 text-left text-xs', on ? 'border-brand-400 bg-brand-50' : 'border-slate-200')}>
              <span className="truncate">
                {on && '✓ '}
                {p.title}
              </span>
              <span className="text-slate-500">{priceLabel(p)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** "Plan next" on a lead page. */
function ScheduleTab({ lead, onDone, initialType = 'call' }: { lead: Lead; onDone: () => void; initialType?: ActivityType }) {
  const toast = useToast();
  const [type, setType] = useState<ActivityType>(initialType);
  const [when, setWhen] = useState<Date | null>(null);
  const [notes, setNotes] = useState('');
  const [props, setProps] = useState<string[]>([]);
  const [clash, setClash] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (force: boolean) => api.post('/activities', { leadId: lead.id, type, scheduledAt: when!.toISOString(), notes: notes || undefined, propertyIds: type === 'site_visit' ? props : undefined, force }),
    onSuccess: () => {
      toast(`${ACTIVITY_LABEL[type]} planned for ${relativeDay(when!)}, ${formatTime(when!)}`);
      setWhen(null);
      setNotes('');
      setProps([]);
      setClash(null);
      onDone();
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 409) setClash(e.message);
    },
  });
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5">
        {PLAN_TYPES.map((t) => (
          <button key={t} onClick={() => setType(t)} className={clsx('rounded-full border px-2.5 py-1 text-xs', type === t ? 'border-brand-500 bg-brand-700 text-white' : 'border-slate-200 text-slate-600')}>
            {ACTIVITY_LABEL[t]}
          </button>
        ))}
      </div>
      <WhenPicker value={when} onChange={setWhen} />
      {type === 'site_visit' && <PropertyPicker lead={lead} value={props} onChange={setProps} />}
      <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="What it's for (optional)" />
      {clash && (
        <p className="rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900">
          {clash}.{' '}
          <button className="font-medium underline" onClick={() => save.mutate(true)}>
            Plan it anyway
          </button>
        </p>
      )}
      <div className="flex justify-end">
        <Button size="sm" variant="primary" disabled={!when} loading={save.isPending} onClick={() => save.mutate(false)}>
          Plan it
        </Button>
      </div>
      {save.error && !clash && <ErrorNote error={save.error} />}
    </div>
  );
}

/** Book a meeting, call or visit from anywhere (the Calendar): pick the customer, what, when. */
/** The same "Plan next" form, in a dialog: used from the Leads list preview. */
export function PlanNextDialog({ lead, onClose, type }: { lead: Lead; onClose: () => void; type?: ActivityType }) {
  const refresh = useRefresh(lead.id);
  return (
    <Modal open onClose={onClose} title={type === 'site_visit' ? `Book a site visit with ${lead.name}` : `Plan the next step with ${lead.name}`}>
      <ScheduleTab
        lead={lead}
        initialType={type}
        onDone={() => {
          refresh();
          onClose();
        }}
      />
    </Modal>
  );
}

export function NewAppointment({ day, onClose }: { day?: Date; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [lead, setLead] = useState<Lead | null>(null);
  const [type, setType] = useState<ActivityType>('meeting');
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [props, setProps] = useState<string[]>([]);
  const [clash, setClash] = useState<string | null>(null);
  const [when, setWhen] = useState<Date | null>(() => {
    if (!day) return null;
    const d = new Date(day);
    d.setHours(11, 0, 0, 0);
    // A day already under way starts from the next full hour.
    return d.getTime() > Date.now() ? d : new Date(Math.ceil((Date.now() + 3_600_000) / 3_600_000) * 3_600_000);
  });
  const found = useQuery({
    queryKey: ['leads', 'pick', q],
    queryFn: () => api.get<{ items: Lead[] }>(`/leads${qs({ q: q || undefined, open: true, limit: 6 })}`),
    enabled: !lead,
  });
  const save = useMutation({
    mutationFn: (force: boolean) => api.post('/activities', { leadId: lead!.id, type, scheduledAt: when!.toISOString(), title: title.trim() || undefined, notes: notes.trim() || undefined, propertyIds: type === 'site_visit' ? props : undefined, force }),
    onSuccess: () => {
      for (const k of ['agenda', 'today', 'upcoming', 'lead', 'leads', 'timeline', 'team']) void qc.invalidateQueries({ queryKey: [k] });
      toast(`${ACTIVITY_LABEL[type]} with ${lead!.name.split(' ')[0]} booked for ${relativeDay(when!)}, ${formatTime(when!)}`);
      onClose();
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 409) setClash(e.message);
    },
  });
  return (
    <Modal
      open
      onClose={onClose}
      title="New appointment"
      footer={
        <Button variant="primary" disabled={!lead || !when} loading={save.isPending} onClick={() => save.mutate(false)}>
          Book it
        </Button>
      }
    >
      <div className="space-y-4">
        <div>
          <p className="mb-1.5 text-xs font-medium text-slate-600">Customer</p>
          {lead ? (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-brand-300 bg-brand-50/60 px-3 py-2">
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium text-slate-900">{lead.name}</span>
                <span className="block truncate text-xs text-slate-500">{lead.summary}</span>
              </span>
              <button type="button" onClick={() => setLead(null)} className="shrink-0 text-xs font-medium text-brand-700 hover:underline">
                Change
              </button>
            </div>
          ) : (
            <>
              <Input autoFocus placeholder="Customer name or phone" value={q} onChange={(e) => setQ(e.target.value)} />
              <div className="mt-1.5 space-y-1">
                {found.data?.items.map((l) => (
                  <button key={l.id} type="button" onClick={() => setLead(l)} className="flex w-full items-center justify-between gap-2 rounded-lg border border-slate-200 px-2.5 py-1.5 text-left text-xs hover:border-brand-300">
                    <span className="truncate font-medium text-slate-800">{l.name}</span>
                    <span className="truncate text-slate-500">{l.summary}</span>
                  </button>
                ))}
                {found.data && !found.data.items.length && <p className="text-xs text-slate-500">No open customer matches “{q}”.</p>}
              </div>
            </>
          )}
        </div>
        <div>
          <p className="mb-1.5 text-xs font-medium text-slate-600">What</p>
          <div className="flex flex-wrap gap-1.5">
            {PLAN_TYPES.map((t) => (
              <button key={t} type="button" onClick={() => setType(t)} className={clsx('rounded-full border px-2.5 py-1 text-xs', type === t ? 'border-brand-500 bg-brand-700 text-white' : 'border-slate-200 text-slate-600')}>
                {ACTIVITY_LABEL[t]}
              </button>
            ))}
          </div>
          <Input className="mt-2" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={type === 'meeting' ? 'What it’s about, e.g. Discuss payment plan' : 'What it’s about (optional)'} />
        </div>
        <div>
          <p className="mb-1.5 text-xs font-medium text-slate-600">When</p>
          <WhenPicker value={when} onChange={setWhen} />
        </div>
        {type === 'site_visit' && lead && <PropertyPicker lead={lead} value={props} onChange={setProps} />}
        <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes (optional)" />
        {clash && (
          <p className="rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900">
            {clash}.{' '}
            <button type="button" className="font-medium underline" onClick={() => save.mutate(true)}>
              Book it anyway
            </button>
          </p>
        )}
        {save.error && !clash && <ErrorNote error={save.error} />}
      </div>
    </Modal>
  );
}

/** Done / move / cancel on a planned item, wherever it appears. */
export function PlannedButtons({ id, type, title, leadId, leadName, properties, onChanged }: { id: string; type: ActivityType; title: string; leadId: string; leadName?: string; properties?: { id: string; title: string }[]; onChanged?: () => void }) {
  const [mode, setMode] = useState<'done' | 'move' | 'cancel' | null>(null);
  return (
    <>
      <div className="mt-1.5 flex flex-wrap gap-1">
        <Button size="sm" variant="primary" icon={<Check className="h-3.5 w-3.5" />} onClick={() => setMode('done')}>
          Done
        </Button>
        <Button size="sm" variant="ghost" icon={<Clock className="h-3.5 w-3.5" />} onClick={() => setMode('move')}>
          Reschedule
        </Button>
        <Button size="sm" variant="ghost" icon={<X className="h-3.5 w-3.5" />} onClick={() => setMode('cancel')}>
          Cancel
        </Button>
      </div>
      {mode === 'done' && <CompleteDialog id={id} type={type} title={title} leadId={leadId} leadName={leadName} properties={properties ?? []} onClose={() => setMode(null)} onChanged={onChanged} />}
      {(mode === 'move' || mode === 'cancel') && <MoveOrCancel id={id} mode={mode} leadId={leadId} title={title} onClose={() => setMode(null)} onChanged={onChanged} />}
    </>
  );
}

function useRefresh(leadId: string, extra?: () => void) {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ['timeline', leadId] });
    void qc.invalidateQueries({ queryKey: ['lead', leadId] });
    void qc.invalidateQueries({ queryKey: ['leads'] });
    void qc.invalidateQueries({ queryKey: ['today'] });
    void qc.invalidateQueries({ queryKey: ['agenda'] });
    void qc.invalidateQueries({ queryKey: ['board'] });
    extra?.();
  };
}

export function CompleteDialog({ id, type, title, leadId, leadName, properties, onClose, onChanged }: { id: string; type: ActivityType; title: string; leadId: string; leadName?: string; properties: { id: string; title: string }[]; onClose: () => void; onChanged?: () => void }) {
  const toast = useToast();
  const refresh = useRefresh(leadId, onChanged);
  const [planning, setPlanning] = useState(false);
  const [outcome, setOutcome] = useState(type === 'call' ? 'Interested' : '');
  const [notes, setNotes] = useState('');
  const [interest, setInterest] = useState('');
  const [liked, setLiked] = useState('');
  const [concerns, setConcerns] = useState('');
  const [perProp, setPerProp] = useState<Record<string, 'liked' | 'rejected' | 'visited'>>({});
  const [nextType, setNextType] = useState<ActivityType>('call');
  const [nextWhen, setNextWhen] = useState<Date | null>(null);
  const [askNext, setAskNext] = useState(false);
  // After a good visit we offer to move them on. `needsNext` remembers the next-step question for afterwards.
  const [follow, setFollow] = useState<{ lead: Lead; needsNext: boolean } | null>(null);
  const [gate, setGate] = useState<{ to: Stage; need: Parameters<typeof MoveDialog>[0]['need']; message: string } | null>(null);
  const move = useMove((_l, to, need, message) => setGate({ to, need, message }));
  const qc = useQueryClient();
  const visit = type === 'site_visit';
  const run = useMutation({
    mutationFn: (noShow: boolean) =>
      api.post<{ needsNextStep: boolean }>(`/activities/${id}/complete`, {
        noShow,
        outcome: outcome || (visit ? 'Visited' : undefined),
        notes: notes || undefined,
        feedback: visit && !noShow ? { interest: interest || undefined, liked: liked || undefined, concerns: concerns || undefined } : undefined,
        propertyFeedback: visit && Object.keys(perProp).length ? Object.entries(perProp).map(([propertyId, status]) => ({ propertyId, status })) : undefined,
        next: nextWhen ? { type: nextType, scheduledAt: nextWhen.toISOString() } : undefined,
      }),
    onSuccess: async (r, noShow) => {
      refresh();
      if (visit && !noShow && ['Very interested', 'Interested'].includes(interest) && !follow) {
        // Only offer it while they are still before Negotiation.
        const l = await qc
          .fetchQuery({ queryKey: ['lead', leadId], queryFn: () => api.get<{ lead: Lead }>(`/leads/${leadId}`), staleTime: 0 })
          .then((d) => d.lead)
          .catch(() => null);
        if (l && OPEN_STAGES.indexOf(l.stage) >= 0 && OPEN_STAGES.indexOf(l.stage) < OPEN_STAGES.indexOf('negotiation')) {
          toast('Saved');
          setFollow({ lead: l, needsNext: r.needsNextStep });
          return;
        }
      }
      if (r.needsNextStep && !askNext) {
        setAskNext(true);
        toast('Saved. What happens next?');
        return;
      }
      toast(nextWhen ? 'Saved, next step planned' : 'Saved');
      onClose();
    },
  });
  const skipFollow = () => {
    if (follow?.needsNext) {
      setFollow(null);
      setAskNext(true);
      return;
    }
    onClose();
  };
  if (follow)
    return (
      <>
        <Modal
          open={!gate}
          onClose={skipFollow}
          title={`Move ${follow.lead.name.split(' ')[0]} to Negotiation?`}
          footer={
            <>
              <Button variant="ghost" onClick={skipFollow}>
                Not now
              </Button>
              <Button variant="primary" loading={move.isPending} onClick={() => move.mutate({ lead: follow.lead, to: 'negotiation' }, { onSuccess: skipFollow })}>
                Move to Negotiation
              </Button>
            </>
          }
        >
          <p className="text-sm text-slate-600">
            <b className="font-semibold text-slate-900">Move {follow.lead.name} to Negotiation?</b> They liked the visit. Right now they are in {STAGE_META[follow.lead.stage].label}.
          </p>
        </Modal>
        {gate && (
          <MoveDialog
            lead={follow.lead}
            {...gate}
            onClose={() => setGate(null)}
            onRetry={(extra) =>
              move.mutateAsync({ lead: follow.lead, to: gate.to, extra }).then(() => {
                setGate(null);
                skipFollow();
              })
            }
          />
        )}
      </>
    );
  return (
    <Modal
      open
      onClose={onClose}
      title={askNext ? `What's next with ${leadName ?? 'them'}?` : `How did it go? ${title}`}
      footer={
        askNext ? (
          <>
            <Button variant="ghost" onClick={onClose}>
              Nothing for now
            </Button>
            <Button
              variant="primary"
              disabled={!nextWhen}
              loading={planning}
              onClick={async () => {
                setPlanning(true);
                try {
                  await api.post('/activities', { leadId, type: nextType, scheduledAt: nextWhen!.toISOString(), force: true });
                  refresh();
                  toast('Next step planned');
                  onClose();
                } catch (e) {
                  toast(e instanceof Error ? e.message : 'Could not plan it', 'error');
                } finally {
                  setPlanning(false);
                }
              }}
            >
              Plan it
            </Button>
          </>
        ) : (
          <>
            {(visit || type === 'meeting') && (
              <Button variant="ghost" onClick={() => run.mutate(true)}>
                They didn't come
              </Button>
            )}
            <Button variant="primary" loading={run.isPending} onClick={() => run.mutate(false)}>
              Save
            </Button>
          </>
        )
      }
    >
      {askNext ? (
        <div className="space-y-3">
          <p className="text-sm text-slate-600">Nothing else is planned with them. A lead without a next step usually goes cold.</p>
          <div className="flex flex-wrap gap-1.5">
            {PLAN_TYPES.map((t) => (
              <button key={t} onClick={() => setNextType(t)} className={clsx('rounded-full border px-2.5 py-1 text-xs', nextType === t ? 'border-brand-500 bg-brand-700 text-white' : 'border-slate-200 text-slate-600')}>
                {ACTIVITY_LABEL[t]}
              </button>
            ))}
          </div>
          <WhenPicker value={nextWhen} onChange={setNextWhen} />
        </div>
      ) : (
        <div className="space-y-3">
          {type === 'call' && (
            <div className="flex flex-wrap gap-1.5">
              {CALL_OUTCOMES.map((o) => (
                <button key={o} onClick={() => setOutcome(o)} className={clsx('rounded-full border px-2.5 py-1 text-xs', outcome === o ? 'border-brand-500 bg-brand-700 text-white' : 'border-slate-200 text-slate-600')}>
                  {o}
                </button>
              ))}
            </div>
          )}
          {visit && (
            <>
              <div className="flex flex-wrap gap-1.5">
                {VISIT_INTEREST.map((o) => (
                  <button key={o} onClick={() => setInterest(o)} className={clsx('rounded-full border px-2.5 py-1 text-xs', interest === o ? 'border-brand-500 bg-brand-700 text-white' : 'border-slate-200 text-slate-600')}>
                    {o}
                  </button>
                ))}
              </div>
              {properties.length > 1 &&
                properties.map((p) => (
                  <div key={p.id} className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate">{p.title}</span>
                    <span className="flex gap-1">
                      {(['liked', 'visited', 'rejected'] as const).map((s) => (
                        <button key={s} onClick={() => setPerProp({ ...perProp, [p.id]: s })} className={clsx('rounded-md border px-2 py-0.5', perProp[p.id] === s ? 'border-brand-500 bg-brand-50' : 'border-slate-200')}>
                          {s === 'liked' ? '👍 Liked' : s === 'rejected' ? '👎 No' : 'Neutral'}
                        </button>
                      ))}
                    </span>
                  </div>
                ))}
              <Input placeholder="What they liked" value={liked} onChange={(e) => setLiked(e.target.value)} />
              <Input placeholder="Their concerns" value={concerns} onChange={(e) => setConcerns(e.target.value)} />
            </>
          )}
          <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes" />
          <div className="rounded-xl bg-slate-50 p-3">
            <p className="mb-2 text-xs font-medium text-slate-600">Next step (recommended)</p>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {PLAN_TYPES.map((t) => (
                <button key={t} onClick={() => setNextType(t)} className={clsx('rounded-full border px-2 py-0.5 text-xs', nextType === t ? 'border-brand-500 bg-white text-brand-800' : 'border-slate-200 text-slate-500')}>
                  {ACTIVITY_LABEL[t]}
                </button>
              ))}
            </div>
            <WhenPicker value={nextWhen} onChange={setNextWhen} />
          </div>
          <ErrorNote error={run.error} />
        </div>
      )}
    </Modal>
  );
}

function MoveOrCancel({ id, mode, leadId, title, onClose, onChanged }: { id: string; mode: 'move' | 'cancel'; leadId: string; title: string; onClose: () => void; onChanged?: () => void }) {
  const toast = useToast();
  const refresh = useRefresh(leadId, onChanged);
  const [when, setWhen] = useState<Date | null>(null);
  const [reason, setReason] = useState('');
  const [clash, setClash] = useState<string | null>(null);
  const run = useMutation({
    mutationFn: (force: boolean) => (mode === 'move' ? api.post(`/activities/${id}/reschedule`, { scheduledAt: when!.toISOString(), reason: reason || undefined, force }) : api.post(`/activities/${id}/cancel`, { reason })),
    onSuccess: () => {
      refresh();
      toast(mode === 'move' ? 'Rescheduled' : 'Cancelled');
      onClose();
    },
    onError: (e) => e instanceof ApiError && e.status === 409 && setClash(e.message),
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={mode === 'move' ? `Reschedule: ${title}` : `Cancel: ${title}`}
      footer={
        <Button variant={mode === 'cancel' ? 'danger' : 'primary'} disabled={mode === 'move' ? !when : reason.trim().length < 2} loading={run.isPending} onClick={() => run.mutate(false)}>
          {mode === 'move' ? 'Move it' : 'Cancel it'}
        </Button>
      }
    >
      <div className="space-y-3">
        {mode === 'move' && <WhenPicker value={when} onChange={setWhen} />}
        <Input placeholder={mode === 'move' ? 'Why (optional), e.g. customer travelling' : 'Why, e.g. customer asked to postpone'} value={reason} onChange={(e) => setReason(e.target.value)} />
        {clash && (
          <p className="rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900">
            {clash}.{' '}
            <button className="font-medium underline" onClick={() => run.mutate(true)}>
              Move anyway
            </button>
          </p>
        )}
        {run.error && !clash && <ErrorNote error={run.error} />}
      </div>
    </Modal>
  );
}

/** A planned item as a card, for Today and the Calendar. */
export function AgendaCard({ a, overdue, showOwner }: { a: AgendaItem; overdue?: boolean; showOwner?: boolean }) {
  return (
    <div className={clsx('rounded-2xl border bg-white p-3.5 shadow-sm', overdue ? 'border-rose-200' : 'border-slate-200/80')}>
      <div className="flex items-start gap-3">
        <div className={clsx('w-14 shrink-0 text-center', overdue ? 'text-rose-600' : 'text-slate-700')}>
          <p className="text-sm font-semibold">{formatTime(a.scheduledAt)}</p>
          <p className="text-[0.6667rem] uppercase tracking-wide text-slate-400">{overdue ? relativeDay(a.scheduledAt) : ACTIVITY_LABEL[a.type]}</p>
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-slate-900">
            {a.title}
            {a.lead && (
              <>
                {' · '}
                <Link to={`/leads/${a.lead.id}`} className="text-brand-700 hover:underline">
                  {a.lead.name}
                </Link>
              </>
            )}
          </p>
          {a.notes && <p className="truncate text-xs text-slate-500">{a.notes}</p>}
          {a.properties.length > 0 && <p className="truncate text-xs text-slate-500">{a.properties.map((p) => p.title).join(' · ')}</p>}
          {showOwner && a.owner && <p className="text-xs text-slate-400">{a.owner.name}</p>}
          {a.lead && a.status === 'planned' && <PlannedButtons id={a.id} type={a.type} title={a.title} leadId={a.lead.id} leadName={a.lead.name} properties={a.properties} />}
        </div>
        {a.lead && (
          <div className="flex shrink-0 gap-1">
            <a href={`tel:${a.lead.phone}`} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" title="Call">
              <Phone className="h-4 w-4" />
            </a>
            <a href={waLink(a.lead.phone)} target="_blank" rel="noreferrer" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" title="WhatsApp">
              <MessageCircle className="h-4 w-4" />
            </a>
          </div>
        )}
      </div>
    </div>
  );
}

/** In-app reminders: a nudge 15 minutes before anything planned. */
export function Reminders({ plain }: { plain?: boolean } = {}) {
  const toast = useToast();
  const shown = useRef(new Set<string>());
  const [open, setOpen] = useState(false);
  const q = useQuery({ queryKey: ['upcoming'], queryFn: () => api.get<{ items: AgendaItem[] }>('/activities/upcoming?minutes=60'), refetchInterval: 60_000 });
  const soon = q.data?.items ?? [];
  useEffect(() => {
    for (const a of soon) {
      const mins = Math.round((new Date(a.scheduledAt).getTime() - Date.now()) / 60_000);
      if (mins <= 15 && !shown.current.has(a.id)) {
        shown.current.add(a.id);
        toast(`${mins <= 0 ? 'Now' : `In ${mins} min`}: ${a.title} with ${a.lead?.name}`);
      }
    }
  }, [soon, toast]);
  return (
    <div className="relative">
      <button onClick={() => setOpen(!open)} className={plain ? 'relative rounded-full p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800' : 'relative rounded-xl border border-slate-200 bg-white p-2 text-slate-600 shadow-sm hover:bg-slate-50'} aria-label="Coming up">
        <Bell className="h-4 w-4" />
        {soon.length > 0 && <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[0.6667rem] font-semibold text-white">{soon.length}</span>}
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-2 w-80 rounded-2xl border border-slate-200 bg-white p-3 shadow-pop">
          <p className="mb-2 text-xs font-medium text-slate-500">Next hour</p>
          {!soon.length && <p className="text-sm text-slate-500">Nothing in the next hour.</p>}
          {soon.map((a) => (
            <Link key={a.id} to={a.lead ? `/leads/${a.lead.id}` : '/calendar'} onClick={() => setOpen(false)} className="block rounded-lg px-2 py-1.5 text-sm hover:bg-slate-50">
              <b>{formatTime(a.scheduledAt)}</b> {a.title} · {a.lead?.name}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

function TimelinePlanned({ item }: { item: TimelineItem }) {
  const { pathname } = window.location;
  const leadId = pathname.split('/leads/')[1]?.split('/')[0] ?? '';
  return <PlannedButtons id={item.id} type={item.type as ActivityType} title={item.title} leadId={leadId} properties={item.properties} />;
}

PlannedActionsSlot.C = TimelinePlanned;
leadSlots.next.push(NextStep);
leadSlots.side.push(SiteVisits);
composerTabs.push({ key: 'schedule', label: 'Plan next', icon: <CalendarPlus className="h-3.5 w-3.5" />, C: ScheduleTab });

/** The lead page's next step: what's planned and when, with Reschedule and Done; or a way to plan one. */
function NextStep({ lead }: { lead: Lead }) {
  const [mode, setMode] = useState<'done' | 'move' | 'plan' | null>(null);
  const t = useQuery({ queryKey: ['timeline', lead.id], queryFn: () => api.get<{ items: TimelineItem[] }>(`/leads/${lead.id}/timeline`) });
  if (!OPEN_STAGES.includes(lead.stage)) return null;
  // A visit, call or meeting that is over but has no outcome yet comes first.
  const waiting = (t.data?.items ?? [])
    .filter((i) => i.kind === 'activity' && needsOutcome({ type: i.type, status: i.status ?? '', scheduledAt: i.scheduledAt ?? i.at }))
    .sort((a, b) => +new Date(a.at) - +new Date(b.at))[0];
  const n = lead.nextAction;
  const due = n?.dueAt;
  const kind = n ? ACTIVITY_LABEL[n.type as ActivityType] ?? 'Follow-up' : '';
  const title = n ? n.title ?? kind : '';
  const day = (d: string | Date) => new Date(new Date(d).toDateString()).getTime();
  const late = due ? Math.round((day(new Date()) - day(due)) / 86_400_000) : 0;
  const date = due ? new Date(due).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  return (
    <section className={clsx('card flex flex-wrap items-start gap-4 rounded-3xl p-5', waiting ? 'ring-1 ring-amber-300' : lead.overdue && 'ring-1 ring-rose-200')}>
      <span className={clsx('flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl', waiting ? 'bg-amber-50 text-amber-700' : lead.overdue ? 'bg-rose-50 text-rose-600' : due ? 'bg-brand-50 text-brand-700' : 'bg-amber-50 text-amber-700')}>
        <CalendarClock className="h-5 w-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[0.7333rem] font-semibold uppercase tracking-[0.08em] text-slate-500">Next step</p>
        {waiting ? (
          <p className="mt-0.5 text-base font-semibold text-amber-800">
            Record the outcome of the {new Date(waiting.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} {(ACTIVITY_LABEL[waiting.type as ActivityType] ?? 'visit').toLowerCase()}
            {waiting.type === 'site_visit' && waiting.properties?.[0] ? ` to ${waiting.properties[0].title}` : ''}
          </p>
        ) : !n || !due ? (
          <p className="mt-0.5 text-base font-semibold text-amber-800">No follow-up planned</p>
        ) : lead.overdue ? (
          <p className="mt-0.5 text-base font-semibold text-rose-700">
            {kind} was due {date} ({late <= 0 ? 'earlier today' : `${late} day${late === 1 ? '' : 's'} ago`})
          </p>
        ) : (
          <p className="mt-0.5 text-base font-semibold text-slate-900">
            {kind} {late === 0 ? 'today' : `on ${date}`} at {formatTime(due)}
          </p>
        )}
        {waiting && <p className="mt-1 text-sm text-slate-500">It is over, so write down how it went. That also decides what happens next.</p>}
        {!waiting && n?.title && <p className="mt-2 inline-flex max-w-full rounded-xl bg-slate-100 px-3 py-1.5 text-sm text-slate-700">{n.title}</p>}
        {!n && !waiting && <p className="mt-1 text-sm text-slate-500">Every open lead needs a next step. Plan a call, visit or meeting.</p>}
      </div>
      <div className="flex shrink-0 gap-2">
        {waiting ? (
          <RecordOutcomeButton item={{ id: waiting.id, type: waiting.type as ActivityType, title: waiting.title, lead: { id: lead.id, name: lead.name, phone: lead.phone, stage: lead.stage }, properties: waiting.properties ?? [] }} />
        ) : n ? (
          <>
            <Button size="sm" icon={<Clock className="h-3.5 w-3.5" />} onClick={() => setMode('move')}>
              Reschedule
            </Button>
            <Button size="sm" variant="primary" icon={<Check className="h-3.5 w-3.5" />} onClick={() => setMode('done')}>
              Done
            </Button>
          </>
        ) : (
          <Button size="sm" variant="primary" icon={<CalendarPlus className="h-3.5 w-3.5" />} onClick={() => setMode('plan')}>
            Plan next step
          </Button>
        )}
      </div>
      {mode === 'done' && n && <CompleteDialog id={n.activityId} type={n.type as ActivityType} title={title} leadId={lead.id} leadName={lead.name} properties={[]} onClose={() => setMode(null)} />}
      {mode === 'move' && n && <MoveOrCancel id={n.activityId} mode="move" leadId={lead.id} title={title} onClose={() => setMode(null)} />}
      {mode === 'plan' && <PlanNextDialog lead={lead} onClose={() => setMode(null)} />}
    </section>
  );
}

/** Site visits, planned and done, as a section of the lead's profile card. */
function SiteVisits({ lead }: { lead: Lead }) {
  const [booking, setBooking] = useState(false);
  const t = useQuery({ queryKey: ['timeline', lead.id], queryFn: () => api.get<{ items: TimelineItem[] }>(`/leads/${lead.id}/timeline`) });
  const visits = (t.data?.items ?? []).filter((i) => i.kind === 'activity' && i.type === 'site_visit' && i.status !== 'cancelled');
  const canBook = OPEN_STAGES.includes(lead.stage);
  if (!visits.length && !canBook) return null;
  const result = (v: TimelineItem) => (v.status === 'missed' ? 'No-show' : v.status === 'done' ? v.feedback?.interest ?? (v.outcome && v.outcome !== 'Visited' ? v.outcome : null) : null);
  const over = (v: TimelineItem) => needsOutcome({ type: v.type, status: v.status ?? '', scheduledAt: v.scheduledAt ?? v.at });
  return (
    <div className="border-t border-slate-100 px-5 py-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-[0.7333rem] font-semibold uppercase tracking-[0.08em] text-slate-500">
          <CalendarDays className="h-3.5 w-3.5" /> Site visits
        </p>
        {canBook && (
          <button onClick={() => setBooking(true)} className="text-xs font-medium text-brand-700 hover:underline">
            + Book
          </button>
        )}
      </div>
      {!visits.length ? (
        <p className="text-sm text-slate-500">No visits yet.</p>
      ) : (
        <ul className="space-y-2">
          {visits.slice(0, 4).map((v) => (
            <li key={v.id} className="text-sm">
              <p className="flex items-center gap-1.5">
                <span className={clsx('h-1.5 w-1.5 shrink-0 rounded-full', v.status === 'planned' ? 'bg-brand-500' : v.status === 'done' ? 'bg-emerald-500' : 'bg-slate-300')} />
                {v.properties?.length ? (
                  <Link to={`/properties/${v.properties[0].id}`} className="truncate font-medium text-brand-700 hover:underline">
                    {v.properties[0].title}
                  </Link>
                ) : (
                  <span className="truncate font-medium text-slate-800">{v.title}</span>
                )}
                <span className="shrink-0 text-slate-500">
                  · {new Date(v.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} · {v.status === 'planned' ? (over(v) ? 'Over' : 'Planned') : v.status === 'done' ? 'Done' : 'Missed'}
                </span>
              </p>
              {(result(v) || over(v)) && (
                <p className="ml-3 mt-1 flex flex-wrap items-center gap-1.5">
                  {result(v) && (
                    <span className={clsx('rounded-full px-2 py-0.5 text-[0.7333rem] font-medium ring-1 ring-inset', v.status === 'missed' ? 'bg-rose-50 text-rose-700 ring-rose-600/15' : result(v) === 'Not interested' ? 'bg-slate-100 text-slate-600 ring-slate-500/10' : 'bg-emerald-50 text-emerald-700 ring-emerald-600/15')}>{result(v)}</span>
                  )}
                  {over(v) && lead.id && (
                    <RecordOutcomeButton size="sm" item={{ id: v.id, type: v.type as ActivityType, title: v.title, lead: { id: lead.id, name: lead.name, phone: lead.phone, stage: lead.stage }, properties: v.properties ?? [] }} />
                  )}
                </p>
              )}
              {(v.feedback?.liked || v.body) && <p className="ml-3 mt-0.5 line-clamp-2 text-xs text-slate-500">“{v.feedback?.liked ?? v.body}”</p>}
            </li>
          ))}
        </ul>
      )}
      {booking && <PlanNextDialog lead={lead} type="site_visit" onClose={() => setBooking(false)} />}
    </div>
  );
}

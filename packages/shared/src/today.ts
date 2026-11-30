import type { ActivityType } from './sales';

/**
 * Rules behind the "what to do now" lists on Today, Calendar and the lead page.
 * Pure functions, so the web app and the tests share one answer.
 */

/** Activities that end with a result someone should write down. */
export const OUTCOME_TYPES: readonly ActivityType[] = ['site_visit', 'call', 'meeting'];

type Planned = { type: ActivityType | string; status: string; scheduledAt: string | Date; durationMin?: number };

/**
 * A planned site visit, call or meeting whose time is over: it needs its outcome recorded.
 * "Over" means the planned end (start + duration) has passed.
 */
export function needsOutcome(a: Planned, now: Date = new Date()): boolean {
  if (a.status !== 'planned' || !OUTCOME_TYPES.includes(a.type as ActivityType)) return false;
  const end = new Date(a.scheduledAt).getTime() + (a.durationMin ?? 0) * 60_000;
  return end <= now.getTime();
}

/** "5 min", "3 h", "1 day", "4 days": how long ago, rounded down. */
export function waitText(from: string | Date, now: Date = new Date()): string {
  const min = Math.max(0, Math.floor((now.getTime() - new Date(from).getTime()) / 60_000));
  if (min < 60) return `${Math.max(1, min)} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h`;
  const d = Math.floor(h / 24);
  return `${d} day${d === 1 ? '' : 's'}`;
}

export type ReasonTone = 'rose' | 'amber' | 'sky' | 'slate';
export type Reason = { text: string; tone: ReasonTone };

const OVER_WORD: Record<string, string> = { site_visit: 'Visit', call: 'Call', meeting: 'Meeting' };

/** "Visit over: record outcome". */
export function outcomeReason(a: Pick<Planned, 'type'>): Reason {
  return { text: `${OVER_WORD[a.type] ?? 'Time'} over: record outcome`, tone: 'amber' };
}

/** "Not called yet · 25 min": amber in the first hour, rose after. */
export function notCalledReason(createdAt: string | Date, now: Date = new Date()): Reason {
  const late = now.getTime() - new Date(createdAt).getTime() > 60 * 60_000;
  return { text: `Not called yet · ${waitText(createdAt, now)}`, tone: late ? 'rose' : 'amber' };
}

/** "Overdue 2 days", "Overdue 3 h". */
export function overdueReason(at: string | Date, now: Date = new Date()): Reason {
  return { text: `Overdue ${waitText(at, now)}`, tone: 'rose' };
}

export type PriorityKind = 'new' | 'outcome' | 'overdue' | 'today' | 'noplan';

type ALike = Planned & { id: string; lead: { id: string; name: string; phone: string } | null };
type LLike = { id: string; name: string; phone: string; createdAt: string; stale?: boolean; daysInStage?: number };

export type Priority<A extends ALike, L extends LLike> = {
  key: string;
  kind: PriorityKind;
  lead: { id: string; name: string; phone: string };
  reason: Reason;
  activity?: A;
  leadRow?: L;
};

/**
 * One ordered list of what to do now:
 * new leads not called yet (oldest first), then finished visits and calls without an outcome,
 * then other overdue items (oldest first), then the rest of today (by time),
 * then open leads with no next step (stuck ones first).
 * A lead shows once, at its most urgent place.
 */
export function rankPriorities<A extends ALike, L extends LLike>(
  d: { newLeads: L[]; overdue: A[]; today: A[]; noNextStep: L[] },
  now: Date = new Date(),
): Priority<A, L>[] {
  const out: Priority<A, L>[] = [];
  const seen = new Set<string>();
  const add = (p: Priority<A, L>) => {
    if (seen.has(p.lead.id)) return;
    seen.add(p.lead.id);
    out.push(p);
  };
  const byTime = (a: A, b: A) => new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime();
  const planned = [...d.overdue, ...d.today].filter((a) => a.lead);

  // Leads that came in within the hour go first, newest first (a quick first call matters most);
  // older ones that are still waiting follow, oldest first.
  const hour = now.getTime() - 60 * 60_000;
  const t = (l: L) => new Date(l.createdAt).getTime();
  [...d.newLeads]
    .sort((a, b) => {
      const fa = t(a) >= hour;
      const fb = t(b) >= hour;
      if (fa !== fb) return fa ? -1 : 1;
      return fa ? t(b) - t(a) : t(a) - t(b);
    })
    .forEach((l) => add({ key: `new-${l.id}`, kind: 'new', lead: l, leadRow: l, reason: notCalledReason(l.createdAt, now) }));
  planned
    .filter((a) => needsOutcome(a, now))
    .sort(byTime)
    .forEach((a) => add({ key: a.id, kind: 'outcome', lead: a.lead!, activity: a, reason: outcomeReason(a) }));
  planned
    .filter((a) => !needsOutcome(a, now) && new Date(a.scheduledAt) < now)
    .sort(byTime)
    .forEach((a) => add({ key: a.id, kind: 'overdue', lead: a.lead!, activity: a, reason: overdueReason(a.scheduledAt, now) }));
  planned
    .filter((a) => new Date(a.scheduledAt) >= now)
    .sort(byTime)
    .forEach((a) => add({ key: a.id, kind: 'today', lead: a.lead!, activity: a, reason: { text: `Today · ${timeText(a.scheduledAt)}`, tone: 'amber' } }));
  [...d.noNextStep]
    .sort((a, b) => Number(!!b.stale) - Number(!!a.stale) || (b.daysInStage ?? 0) - (a.daysInStage ?? 0))
    .forEach((l) =>
      add({
        key: `plan-${l.id}`,
        kind: 'noplan',
        lead: l,
        leadRow: l,
        reason: l.stale ? { text: `Stuck ${l.daysInStage ?? 0} days`, tone: 'rose' } : { text: 'No next step', tone: 'slate' },
      }),
    );
  return out;
}

const timeText = (d: string | Date) => new Date(d).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase();

const plural = (n: number, word: string, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;

/**
 * The executive's headline: what the day holds, and where to start.
 * "2 site visits, 3 follow-ups and 1 new lead · 4 overdue. Start with Neha: not called yet."
 * Never calls the day clear while anything is overdue or waiting.
 */
export function dayHeadline(
  d: { today: { type: string }[]; overdue: unknown[]; newLeads: unknown[] },
  first?: { lead: { name: string }; reason: Reason },
): string {
  const visits = d.today.filter((a) => a.type === 'site_visit').length;
  const meetings = d.today.filter((a) => a.type === 'meeting').length;
  const follow = d.today.length - visits - meetings;
  const parts = [visits && plural(visits, 'site visit'), meetings && plural(meetings, 'meeting'), follow && plural(follow, 'follow-up')].filter(Boolean) as string[];
  const said = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0];
  const bits = [
    said && `${said} today`,
    d.newLeads.length && `${plural(d.newLeads.length, 'new lead')} to call`,
    d.overdue.length && `${d.overdue.length} overdue`,
  ].filter(Boolean) as string[];
  if (!bits.length) return 'Nothing planned and no one waiting. A good time to call new buyers.';
  const start = first ? ` Start with ${first.lead.name.split(' ')[0]}: ${first.reason.text.split(' · ')[0].replace(/^./, (c) => c.toLowerCase())}.` : '';
  const line = bits.join(', ');
  return `${line.charAt(0).toUpperCase()}${line.slice(1)}.${start}`;
}

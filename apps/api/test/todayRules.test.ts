import { describe, expect, it } from 'vitest';
import { dayHeadline, needsOutcome, notCalledReason, outcomeReason, overdueReason, rankPriorities, waitText } from '@estate/shared';

const now = new Date('2026-11-29T12:00:00+05:30');
const ago = (min: number) => new Date(now.getTime() - min * 60_000).toISOString();
const ahead = (min: number) => new Date(now.getTime() + min * 60_000).toISOString();
const lead = (id: string, name = `Lead ${id}`) => ({ id, name, phone: '+919800000000' });
const act = (id: string, type: string, scheduledAt: string, leadId = id, durationMin = 30) => ({ id, type, status: 'planned', scheduledAt, durationMin, lead: lead(leadId) });

describe('needs outcome', () => {
  it('a site visit, call or meeting whose planned end has passed needs its outcome', () => {
    expect(needsOutcome(act('a', 'site_visit', ago(90)), now)).toBe(true);
    expect(needsOutcome(act('b', 'call', ago(31)), now)).toBe(true);
    expect(needsOutcome(act('c', 'meeting', ago(60)), now)).toBe(true);
  });
  it('not while it is still going on, not in the future, not once done', () => {
    expect(needsOutcome(act('a', 'site_visit', ago(10)), now)).toBe(false);
    expect(needsOutcome(act('b', 'call', ahead(30)), now)).toBe(false);
    expect(needsOutcome({ ...act('c', 'meeting', ago(120)), status: 'done' }, now)).toBe(false);
  });
  it('tasks, WhatsApps and notes never need an outcome', () => {
    for (const t of ['task', 'whatsapp', 'note', 'email']) expect(needsOutcome(act('x', t, ago(600)), now)).toBe(false);
  });
});

describe('reason text', () => {
  it('rounds waiting time into minutes, hours or days', () => {
    expect(waitText(ago(0), now)).toBe('1 min');
    expect(waitText(ago(25), now)).toBe('25 min');
    expect(waitText(ago(185), now)).toBe('3 h');
    expect(waitText(ago(60 * 24), now)).toBe('1 day');
    expect(waitText(ago(60 * 24 * 4 + 5), now)).toBe('4 days');
  });
  it('a new lead turns from amber to rose after an hour', () => {
    expect(notCalledReason(ago(25), now)).toEqual({ text: 'Not called yet · 25 min', tone: 'amber' });
    expect(notCalledReason(ago(150), now)).toEqual({ text: 'Not called yet · 2 h', tone: 'rose' });
  });
  it('names what is over and what is late', () => {
    expect(outcomeReason({ type: 'site_visit' }).text).toBe('Visit over: record outcome');
    expect(overdueReason(ago(60 * 48), now)).toEqual({ text: 'Overdue 2 days', tone: 'rose' });
  });
});

describe('priority order', () => {
  const d = {
    newLeads: [
      { ...lead('n2'), createdAt: ago(10) },
      { ...lead('n1'), createdAt: ago(200) },
      { ...lead('n3'), createdAt: ago(50) },
      { ...lead('n4'), createdAt: ago(300) },
    ],
    overdue: [act('t1', 'task', ago(60 * 30), 'o1'), act('v1', 'site_visit', ago(120), 'v1')],
    today: [act('c1', 'call', ahead(60), 'c1'), act('c2', 'call', ahead(30), 'c2'), act('dup', 'call', ahead(90), 'n1')],
    noNextStep: [
      { ...lead('p1'), createdAt: ago(1000), stale: false, daysInStage: 3 },
      { ...lead('p2'), createdAt: ago(1000), stale: true, daysInStage: 18 },
    ],
  };
  const list = rankPriorities(d, now);

  it('new leads first: this hour newest first, older ones oldest first; then outcomes, overdue, today by time, no next step (stuck first)', () => {
    expect(list.map((p) => p.lead.id)).toEqual(['n2', 'n3', 'n4', 'n1', 'v1', 'o1', 'c2', 'c1', 'p2', 'p1']);
    expect(list.map((p) => p.kind)).toEqual(['new', 'new', 'new', 'new', 'outcome', 'overdue', 'today', 'today', 'noplan', 'noplan']);
  });
  it('shows each lead once, at its most urgent place', () => {
    expect(list.filter((p) => p.lead.id === 'n1')).toHaveLength(1);
  });
  it('gives stuck leads their days in stage', () => {
    expect(list.find((p) => p.lead.id === 'p2')?.reason).toEqual({ text: 'Stuck 18 days', tone: 'rose' });
  });
});

describe('day headline', () => {
  it('counts visits, follow-ups, new leads and overdue, and says where to start', () => {
    const line = dayHeadline(
      { today: [{ type: 'site_visit' }, { type: 'call' }, { type: 'call' }], overdue: [1, 2], newLeads: [1] },
      { lead: { name: 'Neha Kulkarni' }, reason: { text: 'Not called yet · 25 min', tone: 'amber' } },
    );
    expect(line).toBe('1 site visit and 2 follow-ups today, 1 new lead to call, 2 overdue. Start with Neha: not called yet.');
  });
  it('does not call older new leads "today"', () => {
    expect(dayHeadline({ today: [], overdue: [1], newLeads: [1, 2, 3] })).toBe('3 new leads to call, 1 overdue.');
  });
  it('never calls the day clear while something is overdue', () => {
    const line = dayHeadline({ today: [], overdue: [1, 2, 3], newLeads: [] });
    expect(line).toBe('3 overdue.');
    expect(line).not.toMatch(/clear/i);
  });
  it('only an empty day says nothing is waiting', () => {
    expect(dayHeadline({ today: [], overdue: [], newLeads: [] })).toMatch(/Nothing planned and no one waiting/);
  });
});

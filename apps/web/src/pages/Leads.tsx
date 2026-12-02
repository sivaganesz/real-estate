import { useEffect, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { ArrowRight, ArrowUpRight, Check, Clock, CornerDownLeft, Flame, MessageCircle, Phone, Rows3, Search, Shuffle, SlidersHorizontal, Sparkles, Table2, TriangleAlert, UserPlus, Users, X } from 'lucide-react';
import {
  ACTIVITY_LABEL,
  HOT_SCORE,
  INTENT_LABEL,
  LEAD_SOURCE_LABEL,
  OPEN_STAGES,
  PROPERTY_TYPE_LABEL,
  SEGMENT_LABEL,
  STAGE_META,
  formatTime,
  scoreBand,
  type ActivityType,
  type ScoreBand,
  type Stage,
} from '@estate/shared';
import { api, qs } from '../lib/api';
import { useAuth, useUsers } from '../lib/auth';
import { waLink, type Lead } from '../lib/leads';
import { priceLabel } from '../lib/property';
import { PageHeader } from '../components/Layout';
import { Avatar, Button, Drawer, EmptyState, PageLoader, Segmented, Select } from '../components/ui';
import { Popover } from '../components/Popover';
import { PropertyCover } from '../components/PropertyCard';
import { FilterChip } from './Properties';
import { NewLead } from '../components/NewLead';
import { useToast } from '../components/toast';
import { useAssistant, useAssistantPage } from '../ai/assistant';
import { VoiceButton } from '../ai/AssistantPanel';
import { AssignControl, OwnerChip } from '../components/WorkBits';
import { CompleteDialog, PlanNextDialog } from '../features/activities';
import { views } from '../slots-leads';
import { BAND_STYLE, StageLabel, budgetText, daysFromToday, matchTone, shortDate, whatAndWhere, type MatchItem } from '../components/leadBits';
import { MoveDialog, useMove } from '../features/pipeline';
import { LeadTable, type Group, type SortState } from '../components/LeadTable';

type Tab = 'all' | 'unassigned' | 'hot' | 'investors' | 'hni' | 'closed';
type FocusKey = 'overdue' | 'today' | 'hot' | 'new';

const isHot = (l: Lead) => l.score >= HOT_SCORE;

/** The tabs over the list. "Closed / Lost" loads separately; the rest slice the open leads. */
const TABS: { key: Tab; label: string; test?: (l: Lead) => boolean }[] = [
  { key: 'all', label: 'Active' },
  { key: 'unassigned', label: 'Unassigned' },
  { key: 'hot', label: 'Hot leads', test: isHot },
  { key: 'investors', label: 'Investors', test: (l) => l.requirement.intent === 'investment' },
  { key: 'hni', label: 'HNI', test: (l) => l.segment === 'hni' },
  { key: 'closed', label: 'Closed / Lost' },
];

export function Leads() {
  const { can } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [adding, setAdding] = useState(false);
  const [acting, setActing] = useState<Lead | null>(null);
  const manager = can('lead.viewAll');
  const canAssign = can('lead.assign');
  const showOwner = manager || canAssign;
  const view = params.get('view') ?? 'list';
  const owner = params.get('owner') ?? '';
  const q = params.get('q') ?? '';
  const stageParam = (params.get('stages')?.split(',').filter(Boolean) ?? []) as Stage[];
  // Older links ask for ?stages=booked or ?stages=lost: that is the Closed tab now.
  const rawTab = (params.get('tab') as Tab | null) ?? (stageParam.some((s) => s === 'booked' || s === 'lost') ? 'closed' : 'all');
  const tab: Tab = rawTab === 'unassigned' && !canAssign ? 'all' : rawTab;
  const stages = stageParam.filter((s) => OPEN_STAGES.includes(s));
  const focus = (params.get('focus') ?? '') as FocusKey | '';

  useAssistantPage({
    page: 'Leads',
    suggestions: manager
      ? ['Which leads need attention today?', 'Who has overdue follow-ups?', 'Where are deals getting stuck?']
      : ['Which of my leads need attention?', 'Show my hot leads', 'Show my leads without follow-ups'],
  });

  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) (v ? next.set(k, v) : next.delete(k));
    setParams(next, { replace: true });
  };

  const ownerId = owner || undefined;
  // The open list always loads: the tiles and tab counts come from it.
  const open = useQuery({
    queryKey: ['leads', { q, owner, stages, open: true }],
    queryFn: () => api.get<{ items: Lead[]; total: number }>(`/leads${qs({ q, ownerId, stages: stages.length ? stages : undefined, open: stages.length ? undefined : true, limit: 300 })}`),
  });
  const closed = useQuery({
    queryKey: ['leads', { q, owner, stages: ['booked', 'lost'] }],
    queryFn: () => api.get<{ items: Lead[]; total: number }>(`/leads${qs({ q, ownerId, stages: ['booked', 'lost'], limit: 300 })}`),
    enabled: tab === 'closed',
  });
  const unassignedList = useQuery({
    queryKey: ['leads', { q, ownerId: 'none', open: true, list: true }],
    queryFn: () => api.get<{ items: Lead[]; total: number }>(`/leads${qs({ q, ownerId: 'none', open: true, limit: 300 })}`),
    enabled: tab === 'unassigned',
  });
  const countOf = (stage: Stage) => ({ queryKey: ['leads', 'count', stage, { q, owner }], queryFn: () => api.get<{ total: number }>(`/leads${qs({ q, ownerId, stages: [stage], limit: 1 })}`) });
  const bookedCount = useQuery(countOf('booked')).data?.total;
  const lostCount = useQuery(countOf('lost')).data?.total;
  const closedCount = useQuery({ queryKey: ['leads', 'count', 'closed', { q, owner }], queryFn: () => api.get<{ total: number }>(`/leads${qs({ q, ownerId, stages: ['booked', 'lost'], limit: 1 })}`) }).data?.total;

  const openItems = open.data?.items ?? [];
  const list = tab === 'closed' ? closed : tab === 'unassigned' ? unassignedList : open;
  const tabTest = TABS.find((t) => t.key === tab)?.test;
  let items = list.data?.items ?? [];
  if (tabTest) items = items.filter(tabTest);
  if (tab !== 'closed' && focus) items = items.filter(FOCUS[focus].test);
  const groups = tab === 'closed' ? [{ key: 'closed', label: 'Closed / Lost', dot: 'bg-slate-400', items: [...items].sort((a, b) => +new Date(b.stageChangedAt) - +new Date(a.stageChangedAt)) }] : groupByDue(items);
  const ordered = groups.flatMap((g) => g.items);

  // Two layouts from 1024 px: the table (default), whose rows open the preview in a side sheet,
  // or the classic list, with the preview beside it from 1152 px. Phones always get the cards.
  const classic = params.get('layout') === 'classic';
  const wide = useMedia('(min-width: 1152px)');
  const [picked, setPicked] = useState<string | null>(null);
  const selected = classic ? (ordered.find((l) => l.id === picked) ?? ordered[0]) : picked ? ordered.find((l) => l.id === picked) : undefined;
  const [sort, setSort] = useState<SortState>(null);
  const [gate, setGate] = useState<{ lead: Lead; to: Stage; need: Parameters<typeof MoveDialog>[0]['need']; message: string } | null>(null);
  const move = useMove((lead, to, need, message) => setGate({ lead, to, need, message }));
  const moveTo = (lead: Lead, to: Stage) => {
    if (lead.stage === to) return;
    if (to === 'lost') setGate({ lead, to: 'lost', need: 'reason', message: 'Why was it lost?' });
    else move.mutate({ lead, to });
  };

  const spread = useMutation({
    mutationFn: () => api.post<{ assigned: { lead: string; owner: string }[] }>('/leads/assign-evenly'),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['leads'] });
      toast(`Assigned ${r.assigned.length} leads across the team`);
    },
  });
  const unassignedCount = useQuery({
    queryKey: ['leads', 'unassigned-count'],
    queryFn: () => api.get<{ total: number }>('/leads?ownerId=none&open=true&limit=1'),
    enabled: canAssign,
  });
  const BoardView = views.board;
  const filters = stages.length + (owner ? 1 : 0);
  const tabs = TABS.filter((t) => t.key !== 'unassigned' || canAssign);
  const tabCount = (t: (typeof TABS)[number]) => (t.key === 'closed' ? closedCount : t.key === 'unassigned' ? unassignedCount.data?.total : !open.data ? undefined : t.test ? openItems.filter(t.test).length : open.data.total);

  return (
    <>
      <PageHeader
        title={manager ? 'Leads' : 'My leads'}
        subtitle="Every customer, from first enquiry to booking."
        actions={
          <>
            {BoardView && (
              <Segmented
                size="lg"
                className="h-10"
                value={view}
                onChange={(v) => update({ view: v === 'list' ? null : v })}
                options={[
                  { value: 'list', label: 'List' },
                  { value: 'board', label: 'Pipeline' },
                ]}
              />
            )}
            {canAssign && !!unassignedCount.data?.total && (
              <Button icon={<Shuffle className="h-4 w-4" />} loading={spread.isPending} onClick={() => spread.mutate()} title="Each goes to the executive with the fewest open leads">
                Assign {unassignedCount.data.total} unassigned evenly
              </Button>
            )}
            <Button variant="primary" icon={<UserPlus className="h-4 w-4" />} onClick={() => setAdding(true)}>
              New lead
            </Button>
          </>
        }
      />

      {view === 'board' && BoardView ? (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <SearchBox q={q} onSearch={(v) => update({ q: v || null })} className="min-w-[14.6667rem] flex-1" />
            {manager && <OwnerSelect value={owner} onChange={(v) => update({ owner: v || null })} className="w-auto py-2" />}
          </div>
          <BoardView owner={owner} q={q} />
        </>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <ActiveTile active={open.data?.total} booked={bookedCount} lost={lostCount} onClick={() => update({ tab: null, focus: null })} />
            {(Object.keys(FOCUS) as FocusKey[]).map((k) => {
              const on = k === 'hot' ? tab === 'hot' : tab !== 'closed' && focus === k;
              return (
                <FocusTile
                  key={k}
                  k={k}
                  n={open.data ? openItems.filter(FOCUS[k].test).length : null}
                  on={on}
                  // The hot tile is the "Hot leads" tab; the others narrow the list.
                  onClick={() => (k === 'hot' ? update({ tab: on ? null : 'hot', focus: null }) : update({ focus: on ? null : k, tab: tab === 'closed' || tab === 'all' ? null : tab }))}
                />
              );
            })}
          </div>

          <div className={clsx('mt-4', classic && 'grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]')}>
            <section className="min-w-0 rounded-3xl border border-slate-200/80 bg-white shadow-card">
              <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-3">
                <div className="-mx-1 flex max-w-full items-center gap-0.5 overflow-x-auto whitespace-nowrap px-1" role="tablist" aria-label="Lead groups">
                  {tabs.map((t) => {
                    const n = tabCount(t);
                    return (
                      <button
                        key={t.key}
                        role="tab"
                        aria-selected={tab === t.key}
                        onClick={() => update({ tab: t.key === 'all' ? null : t.key, stages: t.key === 'closed' ? null : stages.join(',') || null, focus: t.key === 'closed' ? null : focus || null })}
                        className={clsx('rounded-xl px-2 py-1.5 text-sm font-medium transition', tab === t.key ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100')}
                      >
                        {t.label}
                        {n != null && <span className={clsx('ml-1 text-xs', tab === t.key ? 'text-white/60' : 'text-slate-400')}>{n}</span>}
                      </button>
                    );
                  })}
                </div>
                <div className="flex w-full min-w-0 items-center gap-2 sm:ml-auto sm:w-auto">
                  {/* Table (new) or Classic (list with the preview beside it). Phones always show cards. */}
                  <Segmented
                    className="hidden lg:inline-flex"
                    value={classic ? 'classic' : 'table'}
                    onChange={(v) => {
                      setPicked(null);
                      update({ layout: v === 'classic' ? 'classic' : null });
                    }}
                    options={[
                      { value: 'table', label: <span className="inline-flex items-center gap-1.5"><Table2 className="h-3.5 w-3.5" />Table</span> },
                      { value: 'classic', label: <span className="inline-flex items-center gap-1.5"><Rows3 className="h-3.5 w-3.5" />Classic</span> },
                    ]}
                  />
                  <SearchBox q={q} onSearch={(v) => update({ q: v || null })} className="min-w-0 flex-1 sm:w-40 sm:flex-none" />
                  <Popover
                    label="Filter leads"
                    align="right"
                    className="w-72"
                    buttonClass={(o) => clsx('flex h-9 items-center gap-1.5 rounded-xl border px-3 text-sm font-medium transition', o || filters ? 'border-brand-600 bg-brand-50 text-brand-800' : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300')}
                    trigger={() => (
                      <>
                        <SlidersHorizontal className="h-4 w-4" />
                        <span className="hidden sm:inline xl:hidden 2xl:inline">Filter</span>
                        {!!filters && <span className="rounded-full bg-brand-700 px-1.5 text-[0.7333rem] text-white">{filters}</span>}
                      </>
                    )}
                  >
                    {() => (
                      <div className="space-y-3">
                        {manager && (
                          <div>
                            <p className="mb-1.5 text-xs font-medium text-slate-500">Owner</p>
                            <OwnerSelect value={owner} onChange={(v) => update({ owner: v || null })} />
                          </div>
                        )}
                        <div>
                          <p className="mb-1.5 text-xs font-medium text-slate-500">Stage (open leads)</p>
                          <div className="flex flex-wrap gap-1.5">
                            {OPEN_STAGES.map((s) => (
                              <FilterChip key={s} on={stages.includes(s)} onClick={() => update({ tab: tab === 'closed' ? null : params.get('tab'), stages: (stages.includes(s) ? stages.filter((x) => x !== s) : [...stages, s]).join(',') || null })}>
                                {STAGE_META[s].label}
                              </FilterChip>
                            ))}
                          </div>
                        </div>
                        {!!filters && (
                          <button className="text-xs font-medium text-brand-700 hover:underline" onClick={() => update({ owner: null, stages: null })}>
                            Clear filters
                          </button>
                        )}
                      </div>
                    )}
                  </Popover>
                </div>
              </div>

              {tab !== 'closed' && focus && (
                <div className="flex items-center gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-2 text-xs text-slate-600">
                  Showing <span className="font-medium text-slate-900">{FOCUS[focus].label.toLowerCase()}</span> only
                  <button className="ml-1 inline-flex items-center gap-0.5 font-medium text-brand-700 hover:underline" onClick={() => update({ focus: null })}>
                    <X className="h-3.5 w-3.5" /> Show all
                  </button>
                </div>
              )}

              {list.isLoading ? (
                <div className="p-6">
                  <PageLoader />
                </div>
              ) : !items.length ? (
                <div className="p-6">
                  <EmptyState
                    icon={<Users className="h-5 w-5" />}
                    title={q ? `No ${tab === 'closed' ? 'closed' : 'open'} leads match “${q}”` : tab === 'unassigned' ? 'Every open lead has an owner.' : focus && tab !== 'closed' ? `No one in “${FOCUS[focus].label}”` : 'No leads here'}
                    body={q && tab !== 'closed' ? 'Try Closed / Lost, or another search.' : tab === 'unassigned' ? 'New enquiries wait here until someone is given them.' : 'Add a lead, or change the filters.'}
                    action={
                      tab === 'unassigned' && !q ? undefined : (
                        <Button variant="primary" onClick={() => setAdding(true)}>
                          New lead
                        </Button>
                      )
                    }
                  />
                </div>
              ) : (
                <>
                  {/* The lead cards, grouped by when the follow-up is due: phones always, and the Classic layout on wider screens. */}
                  <div className={clsx(!classic && 'lg:hidden')}>
                    {groups.map((g) => (
                      <div key={g.key}>
                        <GroupHeader g={g} />
                        <div className="divide-y divide-slate-100 border-b border-slate-100 last:border-b-0">
                          {g.items.map((l) => (
                            <LeadRow
                              key={l.id}
                              l={l}
                              showOwner={showOwner}
                              canAssign={canAssign}
                              onUnassignedTab={tab === 'unassigned'}
                              last={l.id === ordered[ordered.length - 1]?.id}
                              selected={classic && wide && selected?.id === l.id}
                              onDone={() => setActing(l)}
                              onPick={
                                classic && wide
                                  ? (e) => {
                                      e.preventDefault();
                                      setPicked(l.id);
                                    }
                                  : undefined
                              }
                            />
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                  {/* The Table layout, from 1024 px. */}
                  {!classic && <LeadTable groups={groups} sort={sort} onSort={setSort} showOwner={showOwner} canAssign={canAssign} onUnassignedTab={tab === 'unassigned'} picked={picked} onPick={setPicked} onMove={moveTo} />}
                </>
              )}
            </section>

            {classic && wide && selected && <LeadPreview key={selected.id} lead={selected} canAssign={canAssign} onDone={() => setActing(selected)} panel />}
          </div>

          {/* Table layout: the chosen row's preview, sliding in from the right. */}
          <Drawer open={!classic && !!selected} onClose={() => setPicked(null)} title="Lead preview" width="max-w-md">
            {!classic && selected && <LeadPreview key={selected.id} lead={selected} canAssign={canAssign} onDone={() => setActing(selected)} />}
          </Drawer>
          {gate && <MoveDialog {...gate} onClose={() => setGate(null)} onRetry={(extra) => move.mutateAsync({ lead: gate.lead, to: gate.to, extra }).then(() => setGate(null))} />}
        </>
      )}
      {acting && <DoneDialog lead={acting} onClose={() => setActing(null)} />}
      <NewLead open={adding} onClose={() => setAdding(false)} />
    </>
  );
}

/** "Done": finish the planned follow-up (and plan the next), or plan one if there is none. */
function DoneDialog({ lead, onClose }: { lead: Lead; onClose: () => void }) {
  const next = lead.nextAction;
  if (!next) return <PlanNextDialog lead={lead} onClose={onClose} />;
  return <CompleteDialog id={next.activityId} type={next.type as ActivityType} title={next.title ?? ACTIVITY_LABEL[next.type as ActivityType] ?? next.type} leadId={lead.id} leadName={lead.name} properties={[]} onClose={onClose} />;
}

const isNew = (l: Lead) => Date.now() - new Date(l.createdAt).getTime() < 7 * 86_400_000;

/** The four counts above the list. */
const FOCUS: Record<FocusKey, { label: string; hint: string; mark: ReactNode; text: string; glow: string; ring: string; test: (l: Lead) => boolean }> = {
  overdue: { label: 'Overdue', hint: 'Follow-ups past their date', mark: <span className="h-2 w-2 rounded-full bg-rose-600" />, text: 'text-rose-700', glow: 'bg-rose-100/60', ring: 'ring-rose-300', test: (l) => l.overdue },
  today: { label: 'Due today', hint: 'Follow-ups planned for today', mark: <span className="h-2 w-2 rounded-full bg-amber-600" />, text: 'text-amber-800', glow: 'bg-amber-100/70', ring: 'ring-amber-300', test: (l) => !l.overdue && !!l.nextAction?.dueAt && daysFromToday(l.nextAction.dueAt) === 0 },
  hot: { label: 'Hot leads', hint: `Ready to buy (${HOT_SCORE}+)`, mark: <Flame className="h-4 w-4" />, text: 'text-emerald-700', glow: 'bg-emerald-100/60', ring: 'ring-emerald-300', test: isHot },
  new: { label: 'New this week', hint: 'Enquired in the last 7 days', mark: <Sparkles className="h-4 w-4" />, text: 'text-ai-600', glow: 'bg-ai-100/60', ring: 'ring-ai-300', test: isNew },
};

/** Active leads out of all leads, with the split into active, booked and lost. Clicking it shows every active lead. */
function ActiveTile({ active, booked, lost, onClick }: { active?: number; booked?: number; lost?: number; onClick: () => void }) {
  const known = active != null && booked != null && lost != null;
  const total = known ? active + booked + lost : null;
  const pct = (n: number) => (total ? `${(n / total) * 100}%` : '0%');
  return (
    <button onClick={onClick} title="Show every active lead" className="relative col-span-2 overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-4 text-left shadow-card transition hover:border-slate-300 lg:col-span-1">
      <span className="pointer-events-none absolute -right-6 -top-6 h-20 w-20 rounded-full bg-brand-100/60" />
      <span className="relative flex items-center gap-1.5 text-sm font-medium text-brand-700">
        <Users className="h-4 w-4" />
        Active leads
      </span>
      <span className="relative mt-1 flex items-baseline gap-1.5">
        <span className="text-3xl font-semibold tracking-tight text-slate-900">{active ?? '–'}</span>
        {total != null && <span className="text-xs text-slate-500">of {total} total</span>}
      </span>
      {known && total ? (
        <>
          <span className="relative mt-2 flex h-1.5 overflow-hidden rounded-full bg-slate-100" role="img" aria-label={`${active} active, ${booked} booked, ${lost} lost`}>
            <span className="h-full bg-brand-500" style={/* scan-ok: share active */ { width: pct(active) }} />
            <span className="h-full bg-emerald-400" style={/* scan-ok: share booked */ { width: pct(booked) }} />
            <span className="h-full bg-rose-400" style={/* scan-ok: share lost */ { width: pct(lost) }} />
          </span>
          <span className="relative mt-1.5 block truncate text-[0.7333rem] text-slate-500">
            {booked} booked · {lost} lost
          </span>
        </>
      ) : (
        <span className="relative mt-0.5 block text-xs text-slate-500">&nbsp;</span>
      )}
    </button>
  );
}

function FocusTile({ k, n, on, onClick }: { k: FocusKey; n: number | null; on: boolean; onClick: () => void }) {
  const f = FOCUS[k];
  return (
    <button
      onClick={onClick}
      aria-pressed={on}
      className={clsx('relative overflow-hidden rounded-2xl border bg-white p-4 text-left shadow-card transition hover:border-slate-300', on ? clsx('border-transparent ring-2', f.ring) : 'border-slate-200/80')}
    >
      <span className={clsx('pointer-events-none absolute -right-6 -top-6 h-20 w-20 rounded-full', f.glow)} />
      <span className={clsx('relative flex items-center gap-1.5 text-sm font-medium', f.text)}>
        {f.mark}
        {f.label}
      </span>
      <span className="relative mt-1 block text-3xl font-semibold tracking-tight text-slate-900">{n ?? '–'}</span>
      <span className="relative mt-0.5 block truncate text-xs text-slate-500">{f.hint}</span>
    </button>
  );
}



/** Open leads by when the next follow-up is due; the most urgent first. */
function groupByDue(items: Lead[]): Group[] {
  const defs: Group[] = [
    { key: 'overdue', label: 'Overdue', dot: 'bg-rose-600', items: [] },
    { key: 'today', label: 'Today', dot: 'bg-amber-600', items: [] },
    { key: 'week', label: 'This week', dot: 'bg-sky-600', items: [] },
    { key: 'later', label: 'Later', dot: 'bg-slate-400', items: [] },
    { key: 'none', label: 'No follow-up planned', dot: 'bg-amber-400', items: [] },
  ];
  const at = (k: string) => defs.find((d) => d.key === k)!.items;
  for (const l of items) {
    const due = l.nextAction?.dueAt;
    if (!due) at('none').push(l);
    else if (l.overdue) at('overdue').push(l);
    else {
      const d = daysFromToday(due);
      at(d <= 0 ? 'today' : d < 7 ? 'week' : 'later').push(l);
    }
  }
  const byDue = (a: Lead, b: Lead) => +new Date(a.nextAction?.dueAt ?? 0) - +new Date(b.nextAction?.dueAt ?? 0);
  for (const d of defs) d.key === 'none' ? d.items.sort((a, b) => b.score - a.score) : d.items.sort(byDue);
  return defs.filter((d) => d.items.length);
}

/** When the next step is due, coloured by urgency. */
function DueLabel({ l }: { l: Lead }) {
  const due = l.nextAction?.dueAt;
  if (l.stage === 'booked') return <span className="text-slate-500">{shortDate(l.stageChangedAt)}</span>;
  if (l.stage === 'lost') return <span className="text-slate-500">{l.lostReason ?? shortDate(l.stageChangedAt)}</span>;
  if (!due) return <span className="text-amber-700">No follow-up</span>;
  if (l.overdue)
    return (
      <span className="inline-flex items-center gap-1 font-medium text-rose-600">
        <TriangleAlert className="h-3.5 w-3.5" />
        {shortDate(due)}
      </span>
    );
  return daysFromToday(due) === 0 ? <span className="font-medium text-amber-700">Today</span> : <span className="text-slate-500">{shortDate(due)}</span>;
}

const ICON_BTN = 'relative z-10 inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 shadow-sm transition hover:bg-slate-50 hover:text-slate-900';

/** One customer in the list. On wide screens, hovering it (or tabbing into it) shows quick actions. */
function LeadRow({ l, selected, last, showOwner, canAssign, onUnassignedTab, onPick, onDone }: { l: Lead; selected?: boolean; last?: boolean; showOwner?: boolean; canAssign?: boolean; onUnassignedTab?: boolean; onPick?: (e: React.MouseEvent) => void; onDone: () => void }) {
  const isOpen = OPEN_STAGES.includes(l.stage);
  const sub = [...whatAndWhere(l), budgetText(l), SEGMENT_LABEL[l.segment]].filter(Boolean).join(' · ');
  // On the Unassigned tab every row needs an owner, so Assign is always in view.
  const needsOwner = !!onUnassignedTab && isOpen && canAssign;
  return (
    <div className={clsx('group relative flex items-center gap-3 border-l-[3px] py-3 pl-[calc(1rem-3px)] pr-4 transition', selected ? 'border-brand-600 bg-brand-50/50' : 'border-transparent hover:bg-slate-50', last && 'rounded-b-3xl', 'hover:z-20 focus-within:z-20')}>
      <Avatar name={l.name} soft />
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5">
          <Link
            to={`/leads/${l.id}`}
            onClick={onPick}
            aria-current={selected || undefined}
            className="truncate font-medium text-slate-900 outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-brand-500"
          >
            {l.name}
          </Link>
          {isHot(l) && <Flame className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-label="Hot lead" />}
        </p>
        <p className="truncate text-sm text-slate-500">{sub}</p>
        {showOwner && !onUnassignedTab && <OwnerChip name={l.ownerName} full className="mt-1 sm:hidden" />}
      </div>
      {showOwner && !onUnassignedTab && <OwnerChip name={l.ownerName} className="hidden w-24 justify-end sm:inline-flex" />}
      {needsOwner && <AssignControl lead={{ id: l.id, name: l.name, ownerId: l.ownerId }} className="relative z-10" />}
      <div className={clsx('flex shrink-0 flex-col items-end gap-0.5 text-right text-sm', needsOwner && 'hidden lg:flex', isOpen && 'xl:group-hover:hidden xl:group-has-[:focus-visible]:hidden')}>
        <StageLabel stage={l.stage} className="text-slate-600" />
        <DueLabel l={l} />
      </div>
      {isOpen && (
        <div className="hidden shrink-0 items-center gap-1.5 xl:group-hover:flex xl:group-has-[:focus-visible]:flex">
          {canAssign && !needsOwner && <AssignControl lead={{ id: l.id, name: l.name, ownerId: l.ownerId }} className="relative z-10" />}
          <a href={`tel:${l.phone}`} className={ICON_BTN} aria-label={`Call ${l.name}`} title="Call">
            <Phone className="h-4 w-4" />
          </a>
          <a href={waLink(l.phone)} target="_blank" rel="noreferrer" className={ICON_BTN} aria-label={`WhatsApp ${l.name}`} title="WhatsApp">
            <MessageCircle className="h-4 w-4" />
          </a>
          <button type="button" onClick={onDone} className={ICON_BTN} aria-label={l.nextAction ? `Mark the follow-up with ${l.name} done` : `Plan a follow-up with ${l.name}`} title={l.nextAction ? 'Done' : 'Plan a follow-up'}>
            <Check className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
}


function GroupHeader({ g }: { g: Group }) {
  return (
    <div className="flex items-center gap-2 border-b border-slate-100 bg-slate-50/60 px-4 py-2 text-[0.7333rem] font-semibold uppercase tracking-[0.08em] text-slate-500">
      <span className={clsx('h-1.5 w-1.5 rounded-full', g.dot)} />
      {g.label}
      <span className="font-medium text-slate-400">{g.items.length}</span>
    </div>
  );
}


/** Short names for how ready a lead is to buy, for the preview's small fact box. */
const BAND_SHORT: Record<Exclude<ScoreBand, 'closed'>, string> = { high: 'High priority', qualified: 'Qualified', nurture: 'Needs nurturing', early: 'Early stage' };
const FIT_LABEL: Record<MatchItem['fit'], string> = { strong: 'Strong', good: 'Good', partial: 'Partial' };

/** The chosen lead: in a side sheet over the table, or as a panel beside the Classic list. Enough to act without opening the page. */
function LeadPreview({ lead: l, canAssign, onDone, panel }: { lead: Lead; canAssign?: boolean; onDone: () => void; panel?: boolean }) {
  const isOpen = OPEN_STAGES.includes(l.stage);
  const matches = useQuery({ queryKey: ['matches', l.id], queryFn: () => api.get<{ qualified: boolean; total: number; items: MatchItem[] }>(`/matching/lead/${l.id}?limit=6`), enabled: isOpen });
  const r = l.requirement;
  // With nothing known about what they want, any "match" is a guess: don't show one.
  const nothingKnown = !r.types?.length && !r.budgetMax && !r.budgetMin && !r.city && !r.localities?.length;
  const items = nothingKnown ? [] : matches.data?.items ?? [];
  const best = items.slice(0, 3);
  const total = nothingKnown ? 0 : matches.data?.total ?? 0;
  // The best good fit this buyer hasn't been sent, shown or asked about yet (their shortlist says what they have seen).
  const seen = new Set(l.shortlist.filter((s) => s.status !== 'suggested').map((s) => s.propertyId));
  const fresh = items.find((m) => m.fit !== 'partial' && !seen.has(m.property.id));
  const band = scoreBand(l.score, l.stage);
  const due = l.nextAction?.dueAt;
  const late = due ? -daysFromToday(due) : 0;
  const types = r.types?.length ? r.types.map((t) => PROPERTY_TYPE_LABEL[t]).join(' / ') : null;
  const where = r.localities?.length ? r.localities.join(', ') : r.city ?? null;
  const sub = [r.intent ? INTENT_LABEL[r.intent] : null, SEGMENT_LABEL[l.segment], canAssign ? null : l.ownerName ?? 'Unassigned'].filter(Boolean).join(' · ');
  const tone = !due ? 'slate' : l.overdue ? 'rose' : daysFromToday(due) === 0 ? 'amber' : 'slate';

  return (
    <aside className={clsx('space-y-4', panel && 'sticky top-20 rounded-3xl border border-slate-200/80 bg-white p-5 shadow-card')} aria-label={`${l.name}, preview`}>
      <div className="flex items-start gap-3">
        <Avatar name={l.name} size="lg" soft />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5">
            <span className="truncate text-lg font-semibold text-slate-900">{l.name}</span>
            {isHot(l) && <Flame className="h-4 w-4 shrink-0 text-emerald-600" aria-label="Hot lead" />}
          </p>
          <p className="truncate text-sm text-slate-500" title={sub}>
            {sub || LEAD_SOURCE_LABEL[l.source]}
          </p>
        </div>
        <Link to={`/leads/${l.id}`} className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-100" aria-label={`Open the full lead page for ${l.name}`}>
          Open <ArrowUpRight className="h-4 w-4" />
        </Link>
      </div>

      <div className="flex gap-2">
        <a href={`tel:${l.phone}`} className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 shadow-sm transition hover:bg-slate-50">
          <Phone className="h-4 w-4" /> Call
        </a>
        <a href={waLink(l.phone)} target="_blank" rel="noreferrer" className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 shadow-sm transition hover:bg-slate-50">
          <MessageCircle className="h-4 w-4" /> WhatsApp
        </a>
        {isOpen && (
          <Button variant="primary" className="flex-1" icon={<Check className="h-4 w-4" />} onClick={onDone} title={l.nextAction ? `Mark “${l.nextAction.title ?? 'the follow-up'}” done` : 'Plan the next follow-up'}>
            Done
          </Button>
        )}
      </div>

      {canAssign && (
        <div className="flex items-center justify-between gap-3">
          <span className="flex min-w-0 items-center gap-1.5 text-sm text-slate-500">
            Owner <OwnerChip name={l.ownerName} full />
          </span>
          {isOpen && <AssignControl lead={{ id: l.id, name: l.name, ownerId: l.ownerId }} />}
        </div>
      )}

      {isOpen ? (
        <div className={clsx('rounded-2xl border p-4', tone === 'rose' ? 'border-rose-200 bg-rose-50/70' : tone === 'amber' ? 'border-amber-200 bg-amber-50/70' : 'border-slate-200 bg-slate-50/70')}>
          <p className={clsx('text-sm font-semibold', tone === 'rose' ? 'text-rose-700' : tone === 'amber' ? 'text-amber-800' : 'text-slate-700')}>
            Next step ·{' '}
            {!due
              ? 'No follow-up planned yet'
              : l.overdue
                ? `Follow-up was due ${shortDate(due, true)} (${late <= 0 ? 'earlier today' : `${late} day${late === 1 ? '' : 's'} ago`})`
                : `${ACTIVITY_LABEL[l.nextAction!.type as ActivityType] ?? 'Follow-up'} ${daysFromToday(due) === 0 ? 'today' : `on ${shortDate(due, true)}`} at ${formatTime(due)}`}
          </p>
          {l.nextAction?.title && <p className="mt-0.5 text-sm text-slate-600">{l.nextAction.title}</p>}
          {fresh ? (
            <p className="mt-2 flex gap-2 text-sm text-slate-800">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-ai-600" aria-label="Suggestion" />
              <span>
                Recommend{' '}
                <Link to={`/properties/${fresh.property.id}`} className="font-medium hover:text-brand-800 hover:underline">
                  {fresh.property.title}
                </Link>{' '}
                — a {Math.min(100, fresh.score)} fit they haven’t seen yet.
              </span>
            </p>
          ) : (
            !due && <p className="mt-0.5 text-sm text-slate-600">Set one with ✓ Done.</p>
          )}
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 text-sm text-slate-700">
          <StageLabel stage={l.stage} className="font-semibold" />
          {l.stage === 'lost' && l.lostReason && <p className="mt-0.5 text-slate-500">{l.lostReason}</p>}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <Fact label="Money" value={budgetText(l, true)} empty="Budget not known" />
        <Fact label="Ready to buy" value={band === 'closed' ? (l.stage === 'booked' ? 'Booked' : 'Lost') : `${l.score} · ${BAND_SHORT[band]}`} className={BAND_STYLE[band].text} />
        <Fact label="Looking for" value={types} empty="Type not known" />
        <Fact label="Where" value={where} empty="Area not known" />
      </div>

      {isOpen && (
        <div>
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-[0.7333rem] font-semibold uppercase tracking-[0.08em] text-slate-500">Best matches</p>
            {total > best.length && (
              <Link to={`/leads/${l.id}`} className="text-xs font-medium text-brand-700 hover:underline">
                All {total}
              </Link>
            )}
          </div>
          {matches.isLoading && !nothingKnown ? (
            <div className="h-16 animate-pulse rounded-2xl bg-slate-100" />
          ) : best.length ? (
            <ul className="space-y-2">
              {best.map((m) => (
                <li key={m.property.id}>
                  <Link to={`/properties/${m.property.id}`} className="flex items-center gap-3 rounded-2xl border border-slate-200 p-2 transition hover:border-slate-300 hover:bg-slate-50">
                    <PropertyCover property={m.property} className="h-11 w-16 shrink-0 rounded-lg" iconSize="h-5 w-5" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-slate-900">{m.property.title}</span>
                      <span className="block truncate text-xs text-slate-500">
                        {priceLabel(m.property)} · {FIT_LABEL[m.fit]}
                      </span>
                    </span>
                    <span className={clsx('shrink-0 pr-1 text-base font-semibold tabular-nums', matchTone(m.score))} title="How well it fits, out of 100">
                      {Math.min(100, m.score)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-2xl bg-slate-50 px-4 py-3 text-sm text-slate-500">{nothingKnown || (matches.data && !matches.data.qualified) ? 'Capture budget, location and type to see matches.' : 'Nothing in stock fits yet.'}</p>
          )}
        </div>
      )}

      <QuickUpdate lead={l} />
    </aside>
  );
}

function Fact({ label, value, empty = '', className }: { label: string; value: string | null; empty?: string; className?: string }) {
  return (
    <div className="min-w-0 rounded-2xl border border-slate-200 px-3 py-2.5">
      <p className="text-xs text-slate-500">{label}</p>
      <p className={clsx('truncate text-sm', value ? clsx('font-semibold', className ?? 'text-slate-900') : 'text-slate-400')} title={value ?? undefined}>
        {value ?? empty}
      </p>
    </div>
  );
}

/** "What happened?": a typed or spoken update, saved as a note on the lead's timeline. */
function QuickUpdate({ lead: l }: { lead: Lead }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [text, setText] = useState('');
  const first = l.name.split(' ')[0];
  const save = useMutation({
    mutationFn: () => api.post(`/leads/${l.id}/log`, { type: 'note', notes: text.trim() }),
    onSuccess: () => {
      for (const key of [['timeline', l.id], ['lead', l.id], ['leads']]) void qc.invalidateQueries({ queryKey: key });
      toast(`Saved to ${first}’s timeline`);
      setText('');
    },
    onError: (e) => toast(e instanceof Error ? e.message : 'Could not save', 'error'),
  });
  const send = () => {
    if (text.trim() && !save.isPending) save.mutate();
  };
  return (
    <form
      className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white py-2 pl-3 pr-2 focus-within:border-ai-300 focus-within:ring-2 focus-within:ring-ai-100"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <Sparkles className="h-4 w-4 shrink-0 text-ai-600" aria-hidden />
      <textarea
        rows={2}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            send();
          }
        }}
        placeholder={`What happened with ${first}? Type or speak…`}
        aria-label={`What happened with ${l.name}`}
        className="min-w-0 flex-1 resize-none bg-transparent text-sm text-slate-800 outline-none placeholder:text-slate-400"
      />
      <VoiceButton onText={(t) => setText((s) => (s ? `${s} ${t}` : t))} />
      <button type="submit" disabled={!text.trim() || save.isPending} className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-ai-600 text-white transition hover:bg-ai-700 disabled:bg-ai-200" aria-label="Save to the timeline" title="Save to the timeline">
        <CornerDownLeft className="h-4 w-4" />
      </button>
    </form>
  );
}

/** Search box; the sparkle button asks the assistant the same words. */
function SearchBox({ q, onSearch, className }: { q: string; onSearch: (q: string) => void; className?: string }) {
  const [draft, setDraft] = useState(q);
  const assistant = useAssistant();
  useEffect(() => {
    setDraft(q);
  }, [q]);
  return (
    <form
      role="search"
      className={clsx('flex h-9 items-center gap-2 rounded-xl border border-slate-200 bg-white pl-3 pr-1.5', className)}
      onSubmit={(e) => {
        e.preventDefault();
        onSearch(draft.trim());
      }}
    >
      <Search className="h-4 w-4 shrink-0 text-slate-400" />
      <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Search leads…" aria-label="Search leads" className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
      {q && (
        <button type="button" aria-label="Clear search" onClick={() => onSearch('')}>
          <X className="h-4 w-4 text-slate-400" />
        </button>
      )}
      <button
        type="button"
        className="rounded-lg p-1 text-ai-600 transition hover:bg-ai-50"
        aria-label="Ask the assistant"
        title="Ask the assistant, e.g. “hot leads in Porur”"
        onClick={() => (draft.trim() ? assistant.ask(draft.trim()) : assistant.setOpen(true))}
      >
        <Sparkles className="h-4 w-4" />
      </button>
    </form>
  );
}

function OwnerSelect({ value, onChange, className }: { value: string; onChange: (v: string) => void; className?: string }) {
  const users = useUsers();
  return (
    <Select className={className} value={value} onChange={(e) => onChange(e.target.value)} aria-label="Owner">
      <option value="">Everyone</option>
      <option value="none">Unassigned</option>
      {users.data
        ?.filter((u) => u.role !== 'admin')
        .map((u) => (
          <option key={u.id} value={u.id}>
            {u.name}
          </option>
        ))}
    </Select>
  );
}

function useMedia(query: string) {
  const [on, setOn] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const fn = () => setOn(m.matches);
    m.addEventListener('change', fn);
    return () => m.removeEventListener('change', fn);
  }, [query]);
  return on;
}

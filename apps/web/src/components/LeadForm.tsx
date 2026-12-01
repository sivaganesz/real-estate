import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { ChevronDown, Home, Sparkles, UserCheck, UserRound, Wallet, Wand2, X } from 'lucide-react';
import {
  FINANCING_LABEL,
  INTENT_LABEL,
  LEAD_SOURCES,
  LEAD_SOURCE_LABEL,
  PROPERTY_TYPES,
  PROPERTY_TYPE_LABEL,
  SCORE_BAND_LABEL,
  STAGE_META,
  TIMELINE_LABEL,
  leadScore,
  scoreBand,
  type LeadSource,
  type Requirement,
  type Stage,
} from '@estate/shared';
import { ApiError, api } from '../lib/api';
import { useAuth, useUsers } from '../lib/auth';
import { usePlaces } from '../lib/property';
import { Button, Input, Select, Textarea } from './ui';
import { BAND_STYLE, ScoreRing } from './leadBits';
import { useToast } from './toast';

/**
 * The Add lead form, shared by the side sheet (NewLead) and the /leads/new page:
 * three short steps (who, what they want, budget and readiness) with a step bar,
 * an AI paste box on step 1, Back / Next, and Save from any step once the name,
 * mobile number and source are in. Nothing is saved until Save.
 */

export type LeadStep = 0 | 1 | 2;
export type LeadDraft = {
  name: string;
  phone: string;
  email: string;
  source: LeadSource | '';
  /** '' leaves it unassigned, 'auto' gives it to whoever has the fewest open leads. */
  ownerId: string;
  requirement: Partial<Requirement>;
  note: string;
  /** The pasted enquiry, kept with the lead as its first message. */
  pasted: string;
};
/** What "Open as page" carries from the sheet to /leads/new, so nothing typed is lost. */
export type LeadCarry = { draft: LeadDraft; step: LeadStep; aiFields: string[] };

type Existing = { id: string; name: string; stage: string; owner: string | null; mine: boolean };
type Parsed = { contact: { name?: string; phone?: string; email?: string; source?: LeadSource }; requirement: Partial<Requirement>; mode: 'gemini' | 'offline' };

const STEPS = [
  { label: 'Who', icon: UserRound },
  { label: 'What they want', icon: Home },
  { label: 'Budget and readiness', icon: Wallet },
] as const;
const QUICK_SOURCES: LeadSource[] = ['phone', 'walk_in', 'whatsapp', 'website', 'portal', 'referral'];
const HOME_TYPES = ['apartment', 'villa'];
const FACINGS = ['East facing', 'North facing', 'West facing', 'South facing'];
/** Which step each field is on, so Save can open the step with the first problem. */
const STEP_OF: Record<string, LeadStep> = { name: 0, phone: 0, email: 0, source: 0, budget: 2 };

const emptyDraft = (): LeadDraft => ({ name: '', phone: '', email: '', source: '', ownerId: '', requirement: {}, note: '', pasted: '' });
const digitsOf = (s: string) => s.replace(/\D/g, '');

export function useLeadForm({ initial, onSaved }: { initial?: LeadCarry; onSaved: (id: string) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [draft, setDraft] = useState<LeadDraft>(() => initial?.draft ?? emptyDraft());
  const [step, setStep] = useState<LeadStep>(initial?.step ?? 0);
  // Fields the AI filled and nobody has touched since: marked in violet until checked.
  const [aiFields, setAiFields] = useState<Set<string>>(() => new Set(initial?.aiFields ?? []));
  const [tried, setTried] = useState(false);
  const [dirty, setDirty] = useState(!!initial);

  const set = <K extends keyof LeadDraft>(k: K, v: LeadDraft[K]) => {
    setDirty(true);
    setAiFields((s) => (s.has(k) ? new Set([...s].filter((x) => x !== k)) : s));
    setDraft((d) => ({ ...d, [k]: v }));
  };
  const setReq = <K extends keyof Requirement>(k: K, v: Requirement[K] | undefined) => {
    setDirty(true);
    const key = `requirement.${k}`;
    setAiFields((s) => (s.has(key) ? new Set([...s].filter((x) => x !== key)) : s));
    setDraft((d) => {
      const r = { ...d.requirement, [k]: v };
      if (v === undefined || v === null || (Array.isArray(v) && !v.length)) delete r[k];
      return { ...d, requirement: r };
    });
  };

  const errors = useMemo(() => {
    const e: Record<string, string> = {};
    if (draft.name.trim().length < 2) e.name = 'Enter the customer’s name.';
    const n = digitsOf(draft.phone).length;
    if (!n) e.phone = 'Enter a mobile number. Every lead is called and matched by phone.';
    else if (n < 10) e.phone = 'A mobile number has 10 digits.';
    if (draft.email.trim() && !/^[\w.+-]+@[\w-]+(\.[\w-]+)+$/.test(draft.email.trim())) e.email = 'This e-mail doesn’t look right.';
    if (!draft.source) e.source = 'Choose where the lead came from.';
    const r = draft.requirement;
    if (r.budgetMin && r.budgetMax && r.budgetMin > r.budgetMax) e.budget = '“From” is more than “up to”.';
    return e;
  }, [draft]);
  const errorOf = (k: string) => (tried ? errors[k] : undefined);
  const stepHasError = (s: number) => tried && Object.keys(errors).some((k) => STEP_OF[k] === s);

  // A number that is already a customer: their history stays on one record.
  const digits = digitsOf(draft.phone);
  const lookup = useQuery({
    queryKey: ['lead-lookup', digits],
    queryFn: () => api.get<{ existing: Existing | null }>(`/leads/lookup?phone=${digits}`),
    enabled: digits.length >= 10,
  });
  const [conflict, setConflict] = useState<Existing | null>(null);
  const existing = lookup.data?.existing ?? (conflict && digits.length >= 10 ? conflict : null);

  const parse = useMutation({
    mutationFn: () => api.post<Parsed>('/leads/parse-enquiry', { text: draft.pasted }),
    onSuccess: (r) => {
      // Only empty fields are filled: what the user already typed wins.
      const d = draft;
      const filled: string[] = [];
      const next = { ...d, requirement: { ...d.requirement } };
      for (const k of ['name', 'phone', 'email', 'source'] as const) {
        const v = r.contact[k];
        if (v && !d[k]) {
          (next as Record<string, unknown>)[k] = v;
          filled.push(k);
        }
      }
      for (const [k, v] of Object.entries(r.requirement) as [keyof Requirement, unknown][]) {
        const cur = d.requirement[k];
        if (v !== undefined && v !== null && (cur === undefined || cur === null || (Array.isArray(cur) && !cur.length))) {
          (next.requirement as Record<string, unknown>)[k] = v;
          filled.push(`requirement.${k}`);
        }
      }
      setDraft(next);
      setAiFields((s) => new Set([...s, ...filled]));
      setDirty(true);
      toast(filled.length ? `Filled ${filled.length} field${filled.length === 1 ? '' : 's'}. Check them before saving.` : 'Nothing new found in that text.');
    },
    onError: (e) => toast(e instanceof Error ? e.message : 'Could not read that text', 'error'),
  });

  const done = (id: string, message: string) => {
    for (const key of ['leads', 'today', 'team', 'board', 'agenda']) void qc.invalidateQueries({ queryKey: [key] });
    toast(message);
    setDirty(false);
    onSaved(id);
  };
  const create = useMutation({
    mutationFn: () =>
      api.post<{ lead: { id: string; name: string } }>(`/leads${draft.ownerId === 'auto' ? '?autoAssign=true' : ''}`, {
        name: draft.name.trim(),
        phone: draft.phone,
        email: draft.email.trim() || null,
        source: draft.source,
        ownerId: draft.ownerId && draft.ownerId !== 'auto' ? draft.ownerId : null,
        requirement: draft.requirement,
        note: [draft.note.trim(), draft.pasted.trim() && `Enquiry: ${draft.pasted.trim()}`].filter(Boolean).join('\n\n') || null,
      }),
    onSuccess: (r) => done(r.lead.id, `Added ${r.lead.name}`),
    onError: (e) => {
      // Someone added the same number a moment ago: show who, and offer the enquiry instead.
      if (e instanceof ApiError && e.status === 409) {
        setConflict((e.details as { existing?: Existing } | undefined)?.existing ?? null);
        setStep(0);
      }
      toast(e instanceof Error ? e.message : 'Could not add the lead', 'error');
    },
  });
  const enquiry = useMutation({
    mutationFn: () => api.post(`/leads/${existing!.id}/enquiries`, { source: draft.source || 'other', message: [draft.note.trim(), draft.pasted.trim()].filter(Boolean).join('\n\n') || undefined }),
    onSuccess: () => done(existing!.id, `Added a new enquiry to ${existing!.name}`),
    onError: (e) => toast(e instanceof Error ? e.message : 'Could not add the enquiry', 'error'),
  });

  const save = () => {
    setTried(true);
    const keys = Object.keys(errors);
    if (keys.length) {
      setStep(STEP_OF[keys[0]] ?? 0);
      toast(keys.length === 1 ? 'One field needs a look.' : `${keys.length} fields need a look.`, 'error');
      return;
    }
    if (existing) enquiry.mutate();
    else create.mutate();
  };

  return { draft, set, setReq, step, setStep, aiFields, errors, errorOf, stepHasError, existing, parse, save, saving: create.isPending || enquiry.isPending, dirty };
}

export type LeadForm = ReturnType<typeof useLeadForm>;

/* ---------- small building blocks ---------- */

function AiMark({ on }: { on: boolean }) {
  if (!on) return null;
  return (
    <span className="ml-1.5 inline-flex items-center gap-0.5 rounded-full bg-ai-50 px-1.5 text-[0.6667rem] font-medium text-ai-700" title="Filled by AI from the pasted text. Check it.">
      <Sparkles className="h-2.5 w-2.5" aria-hidden /> AI
    </span>
  );
}

/** A labelled row. Chip groups are not wrapped in a <label>, so a click on the label doesn't press the first chip. */
function Row({ label, ai, error, hint, required, children, id }: { label: string; ai?: boolean; error?: string; hint?: string; required?: boolean; children: ReactNode; id?: string }) {
  return (
    <div id={id}>
      <p className="label flex items-center">
        {label}
        {required && <span className="ml-0.5 text-rose-500" aria-hidden>*</span>}
        <AiMark on={!!ai} />
      </p>
      {children}
      {error ? (
        <p className="mt-1 text-xs text-rose-600" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="mt-1 text-xs text-slate-400">{hint}</p>
      ) : null}
    </div>
  );
}

function Chips<T extends string>({ values, value, onChange, labelOf, label, multi, testId }: { values: readonly T[]; value: T | T[] | undefined | null; onChange: (v: T | T[] | undefined) => void; labelOf: (v: T) => string; label: string; multi?: boolean; testId?: string }) {
  const on = (v: T) => (Array.isArray(value) ? value.includes(v) : value === v);
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label={label} data-testid={testId}>
      {values.map((v) => (
        <button
          key={v}
          type="button"
          aria-pressed={on(v)}
          onClick={() => {
            if (multi) {
              const cur = Array.isArray(value) ? value : [];
              onChange(cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]);
            } else onChange(value === v ? undefined : v);
          }}
          className={clsx('rounded-full border px-3 py-1.5 text-sm transition', on(v) ? 'border-brand-600 bg-brand-50 font-medium text-brand-800' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50')}
        >
          {labelOf(v)}
        </button>
      ))}
    </div>
  );
}

function More({ count, label, children }: { count: number; label: string; children: ReactNode }) {
  const [open, setOpen] = useState(count > 0);
  return (
    <div className="rounded-2xl border border-dashed border-slate-200">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center gap-2 rounded-2xl px-3.5 py-2.5 text-left text-sm font-medium text-brand-700 hover:bg-brand-50/40">
        <ChevronDown className={clsx('h-4 w-4 transition', open && 'rotate-180')} aria-hidden />
        {label}
        {count > 0 && <span className="rounded-full bg-brand-50 px-1.5 text-xs tabular-nums">{count}</span>}
      </button>
      {open && <div className="space-y-4 px-3.5 pb-4 pt-1">{children}</div>}
    </div>
  );
}

/** Money typed as people say it: lakhs to buy, rupees a month to rent. Shows what is typed while in use. */
function MoneyInput({ value, onChange, rent, label, id }: { value?: number | null; onChange: (v: number | undefined) => void; rent: boolean; label: string; id: string }) {
  const shown = value ? String(rent ? value : +(value / 100_000).toFixed(2)) : '';
  const [text, setText] = useState<string | null>(null);
  return (
    <Input
      id={id}
      inputMode="decimal"
      aria-label={label}
      value={text ?? shown}
      placeholder={rent ? 'e.g. 25000' : 'e.g. 75'}
      onFocus={() => setText(shown)}
      onBlur={() => setText(null)}
      onChange={(e) => {
        setText(e.target.value);
        const n = Number(e.target.value);
        onChange(e.target.value.trim() === '' || Number.isNaN(n) || n <= 0 ? undefined : rent ? Math.round(n) : Math.round(n * 100_000));
      }}
    />
  );
}

/* ---------- the body ---------- */

export function LeadFormBody({ f }: { f: LeadForm }) {
  const Step = [WhoStep, WantStep, MoneyStep][f.step];
  return (
    <div className="space-y-5">
      <StepBar f={f} />
      <Step f={f} />
    </div>
  );
}

function StepBar({ f }: { f: LeadForm }) {
  return (
    <nav aria-label="Steps">
      <ol className="grid grid-cols-3 gap-2">
        {STEPS.map((s, i) => {
          const bad = f.stepHasError(i);
          return (
            <li key={s.label}>
              <button type="button" onClick={() => f.setStep(i as LeadStep)} aria-current={f.step === i ? 'step' : undefined} className="flex w-full flex-col gap-1.5 rounded-lg p-1 text-left">
                <span className={clsx('h-1.5 rounded-full transition-colors', bad ? 'bg-rose-500' : i <= f.step ? 'bg-brand-600' : 'bg-slate-200')} />
                <span className={clsx('flex items-center gap-1.5 truncate text-xs', f.step === i ? 'font-semibold text-slate-900' : 'text-slate-500')}>
                  <s.icon className="hidden h-3.5 w-3.5 shrink-0 sm:block" aria-hidden />
                  <span className="truncate">
                    {i + 1}. {s.label}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function PasteBox({ f }: { f: LeadForm }) {
  return (
    <div className="rounded-2xl border border-ai-100 bg-gradient-to-br from-ai-50 to-white p-3.5">
      <p className="flex items-center gap-1.5 text-sm font-medium text-slate-900">
        <Sparkles className="h-4 w-4 text-ai-600" aria-hidden /> Paste an enquiry and let AI fill the form
      </p>
      <p className="mt-0.5 text-xs text-slate-500">A WhatsApp message, call notes or a portal enquiry. You check every field before saving.</p>
      <Textarea
        rows={3}
        className="mt-2 bg-white"
        value={f.draft.pasted}
        onChange={(e) => f.set('pasted', e.target.value)}
        placeholder="e.g. Hi, this is Karthik, 98410 55662. Saw your ad on 99acres. Looking for a 3 BHK in Porur, 80-95 lakhs, home loan, moving in 3 months."
        aria-label="Pasted enquiry"
        data-testid="lead-paste"
      />
      <div className="mt-2 flex justify-end">
        <Button size="sm" variant="ai" icon={<Wand2 className="h-3.5 w-3.5" />} disabled={f.draft.pasted.trim().length < 3} loading={f.parse.isPending} onClick={() => f.parse.mutate()}>
          Fill the form
        </Button>
      </div>
    </div>
  );
}

function WhoStep({ f }: { f: LeadForm }) {
  const { can, user } = useAuth();
  const users = useUsers();
  const d = f.draft;
  const ai = (k: string) => f.aiFields.has(k);
  const other = LEAD_SOURCES.filter((s) => !QUICK_SOURCES.includes(s));
  return (
    <div className="space-y-4">
      <PasteBox f={f} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Row label="Name" required ai={ai('name')} error={f.errorOf('name')}>
          <Input value={d.name} onChange={(e) => f.set('name', e.target.value)} aria-label="Name" autoComplete="off" data-testid="lead-name" aria-invalid={!!f.errorOf('name') || undefined} />
        </Row>
        <Row label="Mobile number" required ai={ai('phone')} error={f.errorOf('phone')}>
          <Input inputMode="tel" value={d.phone} onChange={(e) => f.set('phone', e.target.value)} placeholder="98400 12345" aria-label="Mobile number" data-testid="lead-phone" aria-invalid={!!f.errorOf('phone') || undefined} />
        </Row>
        <Row label="E-mail" ai={ai('email')} error={f.errorOf('email')} hint="Optional">
          <Input type="email" value={d.email} onChange={(e) => f.set('email', e.target.value)} aria-label="E-mail" aria-invalid={!!f.errorOf('email') || undefined} />
        </Row>
        <Row label="Owner" hint={can('lead.assign') ? (d.ownerId === 'auto' ? 'Goes to the executive with the fewest open leads.' : !d.ownerId ? 'Waits in the owner queue on Today.' : undefined) : undefined}>
          {can('lead.assign') ? (
            <Select value={d.ownerId} onChange={(e) => f.set('ownerId', e.target.value)} aria-label="Owner" data-testid="lead-owner">
              <option value="">Leave unassigned</option>
              <option value="auto">Whoever has the fewest open leads</option>
              {users.data
                ?.filter((u) => u.role === 'executive' && u.active)
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
            </Select>
          ) : (
            <Input disabled value={`${user?.name ?? 'You'} (you)`} aria-label="Owner" />
          )}
        </Row>
      </div>
      {f.existing && <ExistingNote e={f.existing} />}
      <Row label="Came from" required ai={ai('source')} error={f.errorOf('source')}>
        <div className="space-y-2">
          <Chips values={QUICK_SOURCES} value={d.source || undefined} onChange={(v) => f.set('source', (v as LeadSource) ?? '')} labelOf={(s) => LEAD_SOURCE_LABEL[s]} label="Came from" testId="lead-source" />
          <Select className="sm:w-64" value={d.source && other.includes(d.source) ? d.source : ''} onChange={(e) => f.set('source', e.target.value as LeadSource)} aria-label="Other source">
            <option value="">Something else…</option>
            {other.map((s) => (
              <option key={s} value={s}>
                {LEAD_SOURCE_LABEL[s]}
              </option>
            ))}
          </Select>
        </div>
      </Row>
    </div>
  );
}

function ExistingNote({ e }: { e: Existing }) {
  const { can } = useAuth();
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-sky-200 bg-sky-50 p-3.5 text-sm text-sky-900" role="status" data-testid="lead-existing">
      <UserCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <div>
        <p>
          <b>{e.name}</b> is already a customer ({STAGE_META[e.stage as Stage]?.label ?? e.stage}
          {e.owner ? `, with ${e.mine ? 'you' : e.owner}` : ', unassigned'}).
        </p>
        <p className="mt-0.5 text-xs">
          Their history stays on one record, so saving adds this as a new enquiry to them. {!e.mine && e.owner && !can('lead.viewAll') && 'Ask your manager if they should move to you.'}
        </p>
      </div>
    </div>
  );
}

function WantStep({ f }: { f: LeadForm }) {
  const places = usePlaces();
  const r = f.draft.requirement;
  const ai = (k: keyof Requirement) => f.aiFields.has(`requirement.${k}`);
  const homes = !r.types?.length || r.types.some((t) => HOME_TYPES.includes(t));
  const cities = places.data?.cities ?? [];
  const facing = (r.mustHaves ?? []).filter((m) => FACINGS.includes(m));
  const otherMust = (r.mustHaves ?? []).filter((m) => !FACINGS.includes(m));
  const more = [r.areaMin, facing.length, otherMust.length].filter(Boolean).length;
  return (
    <div className="space-y-4">
      <Row label="Looking to" ai={ai('purpose')}>
        <Chips values={['sale', 'rent', 'lease'] as const} value={r.purpose ?? 'sale'} onChange={(v) => f.setReq('purpose', (v as Requirement['purpose']) ?? 'sale')} labelOf={(v) => ({ sale: 'Buy', rent: 'Rent', lease: 'Lease' })[v]} label="Looking to" />
      </Row>
      <Row label="Property type" ai={ai('types')}>
        <Chips multi values={PROPERTY_TYPES} value={r.types ?? []} onChange={(v) => f.setReq('types', v as Requirement['types'])} labelOf={(t) => PROPERTY_TYPE_LABEL[t]} label="Property type" testId="lead-types" />
      </Row>
      {homes && (
        <Row label="Bedrooms (at least)" ai={ai('bedrooms')}>
          <Chips values={['1', '2', '3', '4', '5'] as const} value={r.bedrooms ? String(Math.min(r.bedrooms, 5)) : undefined} onChange={(v) => f.setReq('bedrooms', v ? Number(v) : undefined)} labelOf={(v) => (v === '5' ? '5+ BHK' : `${v} BHK`)} label="Bedrooms" testId="lead-bhk" />
        </Row>
      )}
      <Row label="City" ai={ai('city')}>
        {cities.length ? (
          <Chips values={cities} value={r.city ?? undefined} onChange={(v) => f.setReq('city', v as string | undefined)} labelOf={(c) => c} label="City" />
        ) : (
          <Input value={r.city ?? ''} onChange={(e) => f.setReq('city', e.target.value || undefined)} aria-label="City" />
        )}
      </Row>
      <Row label="Localities" ai={ai('localities')} hint="Type a locality and press Enter. Suggestions come from your stock.">
        <Places value={r.localities ?? []} onChange={(v) => f.setReq('localities', v)} options={places.data?.localities ?? []} />
      </Row>
      <More count={more} label="More details">
        <div className="grid gap-4 sm:grid-cols-2">
          <Row label="Area, at least (sq.ft)" ai={ai('areaMin')}>
            <Input inputMode="numeric" value={r.areaMin ?? ''} onChange={(e) => f.setReq('areaMin', Number(digitsOf(e.target.value)) || undefined)} aria-label="Area, at least (sq.ft)" />
          </Row>
          <Row label="Buying for" ai={ai('intent')}>
            <Chips values={['own_use', 'investment'] as const} value={r.intent ?? undefined} onChange={(v) => f.setReq('intent', v as Requirement['intent'])} labelOf={(v) => INTENT_LABEL[v]} label="Buying for" />
          </Row>
        </div>
        <Row label="Facing">
          <Chips multi values={FACINGS} value={facing} onChange={(v) => f.setReq('mustHaves', [...otherMust, ...((v as string[]) ?? [])])} labelOf={(v) => v} label="Facing" />
        </Row>
        <Row label="Must-haves" ai={ai('mustHaves')} hint="Comma separated, e.g. Gated community, Near a school">
          <MustHaves value={otherMust} onChange={(v) => f.setReq('mustHaves', [...v, ...facing])} />
        </Row>
      </More>
    </div>
  );
}

/** Chosen localities as chips, plus a box with suggestions to add more. */
function Places({ value, onChange, options }: { value: string[]; onChange: (v: string[]) => void; options: string[] }) {
  const [text, setText] = useState('');
  const add = () => {
    const parts = text.split(',').map((x) => x.trim()).filter(Boolean);
    if (parts.length) onChange([...new Set([...value, ...parts])]);
    setText('');
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-white p-1.5 focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-100">
      {value.map((p) => (
        <span key={p} className="inline-flex items-center gap-1 rounded-full bg-brand-50 py-1 pl-2.5 pr-1 text-sm text-brand-800">
          {p}
          <button type="button" onClick={() => onChange(value.filter((x) => x !== p))} className="rounded-full p-0.5 hover:bg-brand-100" aria-label={`Remove ${p}`}>
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
      <input
        list="lead-form-localities"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ',') {
            e.preventDefault();
            add();
          } else if (e.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1));
        }}
        onBlur={add}
        placeholder={value.length ? 'Add another' : 'e.g. Porur'}
        aria-label="Add a locality"
        className="min-w-[8rem] flex-1 bg-transparent px-1.5 py-1 text-sm outline-none"
        data-testid="lead-locality"
      />
      <datalist id="lead-form-localities">
        {options.filter((o) => !value.includes(o)).map((o) => (
          <option key={o} value={o} />
        ))}
      </datalist>
    </div>
  );
}

function MustHaves({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [text, setText] = useState(value.join(', '));
  useEffect(() => {
    setText(value.join(', '));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-read only when the list changes from outside (the AI fill)
  }, [value.join('|')]);
  return <Input value={text} onChange={(e) => setText(e.target.value)} onBlur={() => onChange(text.split(',').map((x) => x.trim()).filter(Boolean))} aria-label="Must-haves" />;
}

function MoneyStep({ f }: { f: LeadForm }) {
  const r = f.draft.requirement;
  const ai = (k: keyof Requirement) => f.aiFields.has(`requirement.${k}`);
  const rent = r.purpose === 'rent';
  return (
    <div className="space-y-4">
      <Row label={rent ? 'Rent a month (₹)' : 'Budget (lakhs)'} ai={ai('budgetMin') || ai('budgetMax')} error={f.errorOf('budget')} hint={rent ? undefined : 'Type 75 for ₹75 L, 120 for ₹1.2 Cr.'} id="lead-budget">
        <div className="grid grid-cols-2 gap-3">
          <MoneyInput id="lead-budget-min" label={rent ? 'Rent from' : 'Budget from'} value={r.budgetMin} rent={rent} onChange={(v) => f.setReq('budgetMin', v)} />
          <MoneyInput id="lead-budget-max" label={rent ? 'Rent up to' : 'Budget up to'} value={r.budgetMax} rent={rent} onChange={(v) => f.setReq('budgetMax', v)} />
        </div>
      </Row>
      <Row label="When do they want to move?" ai={ai('timeline')}>
        <Chips values={Object.keys(TIMELINE_LABEL) as NonNullable<Requirement['timeline']>[]} value={r.timeline ?? undefined} onChange={(v) => f.setReq('timeline', v as Requirement['timeline'])} labelOf={(v) => TIMELINE_LABEL[v]} label="Timeline" testId="lead-timeline" />
      </Row>
      <Row label="How will they pay?" ai={ai('financing')}>
        <Chips values={Object.keys(FINANCING_LABEL) as NonNullable<Requirement['financing']>[]} value={r.financing ?? undefined} onChange={(v) => f.setReq('financing', v as Requirement['financing'])} labelOf={(v) => FINANCING_LABEL[v]} label="Payment" testId="lead-financing" />
      </Row>
      <ScorePreview r={r} />
      <Row label="First note" hint="Optional. Saved on the lead’s timeline.">
        <Textarea rows={3} value={f.draft.note} onChange={(e) => f.set('note', e.target.value)} placeholder="Anything to remember from the first conversation" aria-label="First note" />
      </Row>
    </div>
  );
}

/** The lead score as it will start (stage New): it fills in as the answers do. */
function ScorePreview({ r }: { r: Partial<Requirement> }) {
  const score = leadScore({ requirement: r, stage: 'new', temperature: 'warm' });
  const band = scoreBand(score, 'new');
  const checks = [
    ['Budget', !!(r.budgetMax || r.budgetMin)],
    ['Where', !!(r.city || r.localities?.length)],
    ['Type', !!r.types?.length],
    ['When', !!r.timeline],
    ['Payment', !!r.financing],
  ] as const;
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-slate-50 p-3.5" aria-live="polite" data-testid="lead-score-preview">
      <ScoreRing score={score} band={band} size="sm" label="Starting lead score" />
      <div className="min-w-0 flex-1">
        <p className={clsx('text-sm font-semibold', BAND_STYLE[band].text)}>{SCORE_BAND_LABEL[band]}</p>
        <div className="mt-1 flex flex-wrap gap-1">
          {checks.map(([label, known]) => (
            <span key={label} className={clsx('rounded-full px-2 py-0.5 text-xs', known ? 'bg-emerald-50 text-emerald-700' : 'bg-white text-slate-400 ring-1 ring-inset ring-slate-200')}>
              {known ? '✓' : '?'} {label}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ---------- footer ---------- */

/** Back / Next and Save. Save works from any step once the required fields are in. */
export function LeadFormFooter({ f, onCancel }: { f: LeadForm; onCancel: () => void }) {
  const ai = f.aiFields.size;
  return (
    <div className="flex w-full flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2">
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        {f.step > 0 && (
          <Button variant="ghost" onClick={() => f.setStep((f.step - 1) as LeadStep)} data-testid="lead-back">
            Back
          </Button>
        )}
      </div>
      <div className="flex items-center gap-2">
        {ai > 0 && (
          <span className="hidden text-xs text-ai-700 sm:inline">
            ✦ {ai} filled by AI
          </span>
        )}
        {f.step < 2 && (
          <Button onClick={() => f.setStep((f.step + 1) as LeadStep)} data-testid="lead-next">
            Next
          </Button>
        )}
        <Button variant="primary" loading={f.saving} onClick={f.save} data-testid="lead-save">
          {f.existing ? 'Add as a new enquiry' : 'Save lead'}
        </Button>
      </div>
    </div>
  );
}

/** Where a saved lead goes: its own page. */
export function useOpenLead() {
  const navigate = useNavigate();
  return (id: string) => navigate(`/leads/${id}`);
}

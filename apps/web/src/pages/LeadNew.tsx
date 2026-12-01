import { useLocation, useNavigate } from 'react-router-dom';
import { PageHeader } from '../components/Layout';
import { LeadFormBody, LeadFormFooter, useLeadForm, useOpenLead, type LeadCarry } from '../components/LeadForm';

/**
 * /leads/new: the same 3-step Add lead form as the side sheet, on its own page.
 * "Open as page" in the sheet brings what was typed and the current step.
 */
export function LeadNew() {
  const navigate = useNavigate();
  const openLead = useOpenLead();
  const carry = (useLocation().state as { leadCarry?: LeadCarry } | null)?.leadCarry;
  const f = useLeadForm({ initial: carry, onSaved: openLead });
  return (
    <div className="mx-auto w-full max-w-3xl" data-testid="lead-new-page">
      <PageHeader title="Add lead" subtitle="Three short steps. Save as soon as the name, number and source are in." />
      <div className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-card sm:p-6">
        <LeadFormBody f={f} />
      </div>
      {/* Above the phone's bottom bar; at the foot of the screen on desktop. */}
      <div className="sticky bottom-[4.5rem] z-10 mt-4 rounded-2xl border border-slate-200/80 bg-white/95 p-3 shadow-pop backdrop-blur lg:bottom-4">
        <LeadFormFooter f={f} onCancel={() => navigate('/leads')} />
      </div>
    </div>
  );
}

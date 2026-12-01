import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Maximize2 } from 'lucide-react';
import { Drawer } from './ui';
import { useConfirm } from './confirm';
import { LeadFormBody, LeadFormFooter, useLeadForm, useOpenLead } from './LeadForm';

/**
 * Add lead as a side sheet over the page: the 3-step form with the AI paste box.
 * Full screen on a phone. Closing with something typed asks first; "Open as page"
 * moves to /leads/new and keeps what was typed and the current step.
 */
export function NewLead({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [dirty, setDirty] = useState(false);
  const ask = useConfirm();
  const close = async () => {
    if (dirty && !(await ask({ title: 'Discard this lead?', body: 'What you typed will be lost.', confirmLabel: 'Discard', danger: true }))) return;
    setDirty(false);
    onClose();
  };
  return (
    <Drawer open={open} onClose={() => void close()} title="Add lead" width="max-w-2xl">
      {/* The body mounts on every opening, so each lead starts clean. */}
      {open && (
        <SheetBody
          onDirty={setDirty}
          onCancel={() => void close()}
          onDone={() => {
            setDirty(false);
            onClose();
          }}
        />
      )}
    </Drawer>
  );
}

function SheetBody({ onDirty, onCancel, onDone }: { onDirty: (d: boolean) => void; onCancel: () => void; onDone: () => void }) {
  const navigate = useNavigate();
  const openLead = useOpenLead();
  const f = useLeadForm({
    onSaved: (id) => {
      onDone();
      openLead(id);
    },
  });
  useEffect(() => {
    onDirty(f.dirty);
  }, [f.dirty, onDirty]);
  return (
    <div className="flex min-h-full flex-col">
      <div className="-mt-1 mb-3 flex items-center justify-between gap-3">
        <p className="text-sm text-slate-500">Three short steps. Save as soon as the name, number and source are in.</p>
        <button
          type="button"
          onClick={() => {
            onDone();
            navigate('/leads/new', { state: { leadCarry: { draft: f.draft, step: f.step, aiFields: [...f.aiFields] } } });
          }}
          className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"
          data-testid="lead-open-page"
        >
          <Maximize2 className="h-3.5 w-3.5" /> Open as page
        </button>
      </div>
      <LeadFormBody f={f} />
      <div className="sticky -bottom-4 z-[1] -mx-5 -mb-4 mt-6 border-t border-slate-100 bg-white/95 px-5 py-3 backdrop-blur">
        <LeadFormFooter f={f} onCancel={onCancel} />
      </div>
    </div>
  );
}

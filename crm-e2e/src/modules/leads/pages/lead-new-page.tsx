/**
 * /leads/new — the same 3-step Add lead form as the side sheet (step bar, AI paste box on step 1, Back / Next, Save from
 * any step once name, phone or e-mail, and source are set), on its own page. "Open as page" in the sheet carries what
 * was already typed and the current step.
 */
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router'
import { paths } from '@/app/paths'
import { PageHeader } from '@/components/shared/page-header'
import { LeadEditorBody, LeadEditorFooter } from '../components/lead-editor'
import { useLeadEditor, type LeadEditorCarry } from '../components/use-lead-editor'

export default function LeadNewPage() {
  const { t } = useTranslation('leads')
  const navigate = useNavigate()
  const carry = (useLocation().state as { leadCarry?: LeadEditorCarry } | null)?.leadCarry
  const ed = useLeadEditor({ initial: carry, onSaved: (id) => navigate(paths.lead(id)) })
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6" data-testid="lead-new-page">
      <PageHeader title={t('add.title')} subtitle={t('add.subtitle')} />
      <div className="rounded-xl border bg-card p-5 shadow-card md:p-6">
        <LeadEditorBody ed={ed} layout="steps" />
      </div>
      <div className="sticky bottom-20 z-10 fab-clear flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-popover/95 p-3 shadow-lg backdrop-blur md:bottom-4">
        <LeadEditorFooter ed={ed} layout="steps" onCancel={() => navigate(paths.leads())} />
      </div>
    </div>
  )
}

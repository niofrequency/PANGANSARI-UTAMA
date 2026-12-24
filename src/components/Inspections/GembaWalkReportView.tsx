import { cn } from '../../utils/cn';
import { useTranslation } from '../../i18n/LanguageContext';
import { Submission } from '../../types';
import { ChevronLeft, Printer } from 'lucide-react';
import { GembaWalkPrintSheet } from './print/GembaWalkPrintSheet';

const EVAL_COLOR: Record<string, string> = {
  Conform: 'bg-psu-green/10 text-psu-green',
  'Not Conform': 'bg-psu-rejected/10 text-psu-rejected',
  'Non Observed': 'bg-psu-warning/10 text-psu-warning',
  'N/A': 'bg-psu-gray/10 text-psu-gray/85',
};

export function GembaWalkReportView({ submission, onBack }: { submission: Submission; onBack: () => void }) {
  const { t } = useTranslation();
  const meta = submission.meta || {};
  const counts = meta.evaluationCounts;
  const score = submission.score;

  return (
    <div className="space-y-6">
      {/* GembaWalkPrintSheet (a plain black-on-white replica of the source
          workbook, not this screen's own card UI) renders here as a sibling
          of the width-capped on-screen content below, not nested inside
          it — so the desktop max-width below never reaches into the print
          output. Only Supervisor/Manager/GM/Admin ever reach this view —
          see InspectionsTab.tsx's header comment — so the Print button
          needs no extra role check of its own. */}
      <div className="hidden print:block">
        <GembaWalkPrintSheet submission={submission} />
      </div>

      {/* On-screen content only (print:hidden) — capped and centered from
          the md breakpoint up so it doesn't stretch edge-to-edge on a wide
          desktop monitor; unchanged below md (mobile is already right). */}
      <div className="space-y-6 md:max-w-3xl md:mx-auto print:hidden">
      <div className="flex items-center justify-between">
        <button onClick={onBack} className="flex items-center gap-2 text-xs font-black text-psu-gray/85 uppercase tracking-widest">
          <ChevronLeft size={16} /> {t('inspection.backToList')}
        </button>
        <button
          onClick={() => window.print()}
          className="flex items-center gap-2 bg-psu-gray/5 text-psu-gray px-3 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest active:scale-95 transition-all"
        >
          <Printer size={14} /> {t('common.printButton')}
        </button>
      </div>

      <div className="card space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-black text-psu-gray">{meta.areaAudited || t('gemba.formTitle')}</h2>
            <p className="text-[10px] text-psu-gray/85 font-black uppercase tracking-widest mt-1">
              {new Date(submission.timestamp).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })} · {meta.inspectorName || submission.userName}
            </p>
            {(meta.project || meta.unit) && (
              <p className="text-[10px] text-psu-gray/85 font-bold mt-1">{[meta.project, meta.unit].filter(Boolean).join(' · ')}</p>
            )}
          </div>
          <div className={cn(
            "w-16 h-16 rounded-2xl flex flex-col items-center justify-center shrink-0",
            score === undefined ? "bg-psu-gray/10 text-psu-gray/85" : score >= 90 ? "bg-psu-green/10 text-psu-green" : score >= 75 ? "bg-psu-blue/10 text-psu-blue" : score >= 50 ? "bg-psu-warning/10 text-psu-warning" : "bg-psu-rejected/10 text-psu-rejected"
          )}>
            <span className="text-lg font-black">{score !== undefined ? `${score}%` : '—'}</span>
            <span className="text-[10px] font-black uppercase tracking-wide">{t('gemba.complianceScore')}</span>
          </div>
        </div>
        {counts && (
          <p className="text-[11px] text-psu-gray/85 font-bold border-t border-psu-gray/5 pt-3">
            {t('gemba.evaluationCounts', { conform: counts.conform, notConform: counts.notConform, nonObserved: counts.nonObserved, na: counts.na })}
          </p>
        )}
      </div>

      {(meta.threeInARowNotes?.positives || meta.threeInARowNotes?.improvements) && (
        <div className="card space-y-3">
          <h3 className="text-[10px] font-black text-psu-gray/85 uppercase tracking-[0.2em]">{t('gemba.threeInARowTitle')}</h3>
          {meta.threeInARowNotes?.positives && (
            <div>
              <p className="text-[11px] font-black text-psu-gray/85 uppercase tracking-widest">{t('gemba.positivesLabel')}</p>
              <p className="text-xs text-psu-gray/85 font-medium mt-1">{meta.threeInARowNotes.positives}</p>
            </div>
          )}
          {meta.threeInARowNotes?.improvements && (
            <div>
              <p className="text-[11px] font-black text-psu-gray/85 uppercase tracking-widest">{t('gemba.improvementsLabel')}</p>
              <p className="text-xs text-psu-gray/85 font-medium mt-1">{meta.threeInARowNotes.improvements}</p>
            </div>
          )}
        </div>
      )}

      <div className="card space-y-1 p-0 divide-y divide-psu-gray/5">
        {submission.items.map(item => (
          <div key={item.id} className="p-5 space-y-2">
            <div className="flex items-start justify-between gap-3">
              <p className="text-xs font-bold text-psu-gray leading-relaxed">{item.question}</p>
              <span className={cn("text-[11px] font-black px-2 py-1 rounded-md shrink-0 whitespace-nowrap", EVAL_COLOR[String(item.answer)] || 'bg-psu-gray/10 text-psu-gray/85')}>
                {String(item.answer)}
              </span>
            </div>
            {item.remarks && <p className="text-[11px] text-psu-gray/85 font-medium italic">{t('gemba.observationLabel')}: {item.remarks}</p>}
            {item.correctiveAction && <p className="text-[11px] text-psu-gray/85 font-medium italic">{t('gemba.correctiveActionLabel')}: {item.correctiveAction}</p>}
            {item.comment && <p className="text-[11px] text-psu-gray/85 font-medium italic">{t('gemba.commentLabel')}: {item.comment}</p>}
            {item.assignedToName && (
              <p className="text-[11px] text-psu-blue font-bold">
                {t('gemba.assignedToDisplay', { name: item.assignedToName })}
                {item.dueDate ? ` · ${t('gemba.dueDateDisplay', { date: item.dueDate })}` : ''}
              </p>
            )}
          </div>
        ))}
      </div>
      </div>
    </div>
  );
}

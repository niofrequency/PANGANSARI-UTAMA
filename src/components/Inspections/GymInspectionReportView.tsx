import { cn } from '../../utils/cn';
import { useTranslation } from '../../i18n/LanguageContext';
import { Submission } from '../../types';
import { ChevronLeft, Printer } from 'lucide-react';

const GYM_ANSWER_COLOR: Record<string, string> = {
  C: 'bg-psu-green/10 text-psu-green',
  NC: 'bg-psu-rejected/10 text-psu-rejected',
  NA: 'bg-psu-gray/10 text-psu-gray/85',
};

// No dedicated black-and-white print replica (unlike GembaWalkReportView/
// InspectionReportView) — the source workbook's own print layout is
// simple enough that a plain browser print of this on-screen view covers
// it; a PrintSheet can be added later if someone actually needs the exact
// paper layout.
export function GymInspectionReportView({ submission, onBack }: { submission: Submission; onBack: () => void }) {
  const { t } = useTranslation();
  const meta = submission.meta || {};
  const score = submission.score;

  return (
    <div className="space-y-6 md:max-w-3xl md:mx-auto">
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
            <h2 className="text-lg font-black text-psu-gray">{meta.areaAudited || t('gymInspection.formTitle')}</h2>
            <p className="text-[10px] text-psu-gray/85 font-black uppercase tracking-widest mt-1">
              {new Date(submission.timestamp).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })} · {meta.inspectorName || submission.userName}
            </p>
            {(meta.areaOwner || meta.shift) && (
              <p className="text-[10px] text-psu-gray/85 font-bold mt-1">
                {[meta.areaOwner, meta.shift ? (meta.shift === 'day' ? t('gymInspection.shiftDay') : t('gymInspection.shiftNight')) : undefined].filter(Boolean).join(' · ')}
              </p>
            )}
          </div>
          <div className={cn(
            "w-16 h-16 rounded-2xl flex flex-col items-center justify-center shrink-0",
            score === undefined ? "bg-psu-gray/10 text-psu-gray/85" : score >= 95 ? "bg-psu-green/10 text-psu-green" : score >= 85 ? "bg-psu-blue/10 text-psu-blue" : score >= 70 ? "bg-psu-warning/10 text-psu-warning" : "bg-psu-rejected/10 text-psu-rejected"
          )}>
            <span className="text-lg font-black">{score !== undefined ? `${score}%` : '—'}</span>
            <span className="text-[10px] font-black uppercase tracking-wide">{t('gymInspection.complianceScore')}</span>
          </div>
        </div>
        {meta.categoryStatus && <p className="text-xs font-bold text-psu-gray/85 border-t border-psu-gray/5 pt-3">{meta.categoryStatus}</p>}
      </div>

      {meta.sectionScores && meta.sectionScores.length > 0 && (
        <div className="card space-y-3">
          <h3 className="text-[10px] font-black text-psu-gray/85 uppercase tracking-[0.2em]">{t('inspection.sectionBreakdown')}</h3>
          <div className="space-y-2">
            {meta.sectionScores.map(s => (
              <div key={s.key} className="flex items-center justify-between gap-3">
                <span className="text-xs font-bold text-psu-gray/85 truncate">{s.titleEn}</span>
                <div className="flex items-center gap-2 shrink-0 w-32">
                  <div className="flex-1 h-1.5 bg-psu-gray/10 rounded-full overflow-hidden">
                    <div
                      className={cn("h-full rounded-full", s.scorePct >= 95 ? "bg-psu-green" : s.scorePct >= 85 ? "bg-psu-blue" : s.scorePct >= 70 ? "bg-psu-warning" : "bg-psu-rejected")}
                      style={{ width: `${s.scorePct}%` }}
                    />
                  </div>
                  <span className="text-[10px] font-black text-psu-gray/85 w-8 text-right">{s.scorePct}%</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="card space-y-1 p-0 divide-y divide-psu-gray/5">
        {submission.items.map(item => (
          <div key={item.id} className="p-5 space-y-2">
            <div className="flex items-start justify-between gap-3">
              <p className="text-xs font-bold text-psu-gray leading-relaxed">{item.question}</p>
              <span className={cn("text-[11px] font-black px-2 py-1 rounded-md shrink-0 whitespace-nowrap", GYM_ANSWER_COLOR[String(item.answer)] || 'bg-psu-gray/10 text-psu-gray/85')}>
                {String(item.answer)}
              </span>
            </div>
            {item.remarks && <p className="text-[11px] text-psu-gray/85 font-medium italic">{item.remarks}</p>}
            {item.correctiveAction && <p className="text-[11px] text-psu-gray/85 font-medium italic">{t('gymInspection.correctiveActionLabel')}: {item.correctiveAction}</p>}
            {item.assignedToName && (
              <p className="text-[11px] text-psu-blue font-bold">
                {t('gymInspection.assignedToDisplay', { name: item.assignedToName })}
                {item.dueDate ? ` · ${t('gymInspection.dueDateDisplay', { date: item.dueDate })}` : ''}
              </p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

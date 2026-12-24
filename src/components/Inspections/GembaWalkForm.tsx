import { ReactNode, useMemo, useRef, useState } from 'react';
import { PaperPrintButton } from '../OpsLogs/print/PaperPrintButton';
import { motion, AnimatePresence } from 'motion/react';
import { ChevronDown, ClipboardCheck, Clock, XCircle } from 'lucide-react';
import { cn } from '../../utils/cn';
import { useTranslation } from '../../i18n/LanguageContext';
import {
  GEMBA_SECTIONS,
  GembaEvaluation,
  GEMBA_EVALUATION_OPTIONS,
  THREE_IN_A_ROW_TITLE,
  THREE_IN_A_ROW_ROLES,
  THREE_IN_A_ROW_PROMPTS,
  THREE_IN_A_ROW_STEPS,
} from '../../data/gembaWalkData';
import { scoreGembaEvaluations } from '../../data/gembaWalkScoring';
import { Submission, User } from '../../types';
import { ResubmitNotice } from '../OpsLogs/opsHelpers';

const EVAL_KEY: Record<GembaEvaluation, string> = {
  Conform: 'evalConform',
  'Not Conform': 'evalNotConform',
  'Non Observed': 'evalNonObserved',
  'N/A': 'evalNA',
};

const EVAL_STYLE: Record<GembaEvaluation, string> = {
  Conform: 'bg-psu-green text-white border-psu-green',
  'Not Conform': 'bg-psu-rejected text-white border-psu-rejected',
  'Non Observed': 'bg-psu-warning text-white border-psu-warning',
  'N/A': 'bg-psu-gray/10 text-psu-gray/85 border-psu-gray/10',
};

type Payload = Omit<Submission, 'id' | 'userId' | 'userName' | 'role' | 'siteId' | 'siteName' | 'timestamp' | 'status'>;

interface Props {
  onSubmit: (payload: Payload) => void;
  // Paper-replica sheet for the form as currently filled in (Print form).
  renderPrint?: (payload: Payload) => ReactNode;
  onCancel: () => void;
  inspectorName: string;
  // Which sections this walk covers — Food Safety Supervisor does both A
  // (Health & Safety) and B (Food Safety Rules); Housekeeping Supervisor's
  // walk is Section A only, since B is food-production-specific and isn't
  // theirs to assess. Section C ("3 in a Row") is a reference/discussion
  // guide, not a scored section, so it's unaffected and always shown.
  sections: ('A' | 'B')[];
  // Set only when reopening a REJECTED walk to fix and resubmit — every
  // field pre-fills from it directly (items/meta already carry everything
  // needed, no lossy reconstruction like some Ops Log forms need). See
  // InspectionsTab.tsx's "Fix & Resubmit" button.
  editingSubmission?: Submission;
  // Who a Not Conform item's corrective action can be assigned to —
  // computed once by InspectionsTab.tsx (site + department scoped, same
  // rule as CorrectiveActionsTab's own assignableUsers).
  assignableUsers: User[];
}

export function GembaWalkForm({ onSubmit, renderPrint, onCancel, inspectorName, sections, editingSubmission, assignableUsers }: Props) {
  const { t, language } = useTranslation();
  const [project, setProject] = useState(editingSubmission?.meta?.project || '');
  const [unit, setUnit] = useState(editingSubmission?.meta?.unit || '');
  const [areaAudited, setAreaAudited] = useState(editingSubmission?.meta?.areaAudited || '');
  const [auditors, setAuditors] = useState(inspectorName);
  const [answers, setAnswers] = useState<Record<string, GembaEvaluation>>(() => {
    const initial: Record<string, GembaEvaluation> = {};
    editingSubmission?.items.forEach(i => { if (i.answer) initial[i.id] = i.answer as GembaEvaluation; });
    return initial;
  });
  const [observations, setObservations] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    editingSubmission?.items.forEach(i => { if (i.remarks) initial[i.id] = i.remarks; });
    return initial;
  });
  const [correctiveActions, setCorrectiveActions] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    editingSubmission?.items.forEach(i => { if (i.correctiveAction) initial[i.id] = i.correctiveAction; });
    return initial;
  });
  const [comments, setComments] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    editingSubmission?.items.forEach(i => { if (i.comment) initial[i.id] = i.comment; });
    return initial;
  });
  // Non-conformity assignment — who's fixing a Not Conform item's
  // corrective action, and by when. See types.ts's item.assignedToId/
  // dueDate comment for why this also spawns a real CorrectiveAction.
  const [assignees, setAssignees] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    editingSubmission?.items.forEach(i => { if (i.assignedToId) initial[i.id] = i.assignedToId; });
    return initial;
  });
  const [dueDates, setDueDates] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    editingSubmission?.items.forEach(i => { if (i.dueDate) initial[i.id] = i.dueDate; });
    return initial;
  });
  const [positives, setPositives] = useState(editingSubmission?.meta?.threeInARowNotes?.positives || '');
  const [improvements, setImprovements] = useState(editingSubmission?.meta?.threeInARowNotes?.improvements || '');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({ 'A-1': true });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showValidation, setShowValidation] = useState(false);
  // Same reasoning as the Food Safety Inspection Checklist form — 59
  // items across 16 categories is enough that a generic "complete all"
  // banner leaves you hunting for the one you missed. Jump to it instead.
  const categoryRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const areaFieldRef = useRef<HTMLInputElement>(null);

  const visibleSections = useMemo(() => GEMBA_SECTIONS.filter(s => sections.includes(s.key)), [sections]);
  const allItems = useMemo(() => visibleSections.flatMap(s => s.categories.flatMap(c => c.items)), [visibleSections]);
  const totalItems = allItems.length;

  const categoryStats = useMemo(() => {
    const map: Record<string, { answered: number; total: number }> = {};
    for (const section of visibleSections) {
      for (const cat of section.categories) {
        const codes = cat.items.map(i => answers[i.id]);
        map[cat.key] = { answered: codes.filter(Boolean).length, total: cat.items.length };
      }
    }
    return map;
  }, [answers, visibleSections]);

  const overall = scoreGembaEvaluations(allItems.map(i => answers[i.id]));
  const canSubmit = overall.answered === totalItems && areaAudited.trim().length > 0;

  const toggleCategory = (key: string) => setExpanded(p => ({ ...p, [key]: !p[key] }));

  // The payload this form submits — also what Print shows while the
  // form is still being filled in (renderPrint below).
  const buildPayload = (): Payload => {
    const items = allItems.map(item => ({
      id: item.id,
      question: item.descEn,
      answer: answers[item.id],
      remarks: observations[item.id]?.trim() || undefined,
      correctiveAction: correctiveActions[item.id]?.trim() || undefined,
      comment: comments[item.id]?.trim() || undefined,
      assignedToId: assignees[item.id] || undefined,
      assignedToName: assignees[item.id] ? assignableUsers.find(u => u.id === assignees[item.id])?.name : undefined,
      dueDate: dueDates[item.id] || undefined,
    }));

    return {
      type: 'GEMBA_WALK',
      items,
      score: overall.compliancePct !== null ? Math.round(overall.compliancePct) : undefined,
      meta: {
        areaAudited,
        inspectorName: auditors,
        project: project.trim() || undefined,
        unit: unit.trim() || undefined,
        evaluationCounts: {
          conform: overall.conform,
          notConform: overall.notConform,
          nonObserved: overall.nonObserved,
          na: overall.na,
        },
        threeInARowNotes: {
          positives: positives.trim() || undefined,
          improvements: improvements.trim() || undefined,
        },
      },
    };
  };

  const handleSubmit = async () => {
    if (!canSubmit) {
      setShowValidation(true);
      if (areaAudited.trim().length === 0) {
        areaFieldRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        areaFieldRef.current?.focus();
      } else {
        const firstIncompleteKey = Object.keys(categoryStats).find(key => categoryStats[key].answered < categoryStats[key].total);
        if (firstIncompleteKey) {
          setExpanded(p => ({ ...p, [firstIncompleteKey]: true }));
          requestAnimationFrame(() => {
            categoryRefs.current[firstIncompleteKey]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          });
        }
      }
      return;
    }
    setIsSubmitting(true);
    await new Promise(r => setTimeout(r, 400));

    onSubmit(buildPayload());
    setIsSubmitting(false);
  };

  return (
    <div className="space-y-6">
      {editingSubmission && <ResubmitNotice />}
      <div className="card space-y-1">
        <h2 className="text-lg font-black text-psu-gray">{t('gemba.formTitle')}</h2>
        <p className="text-xs text-psu-gray/85 font-medium">{t('gemba.formSubtitle')}</p>
        <p className="text-[10px] text-psu-gray/85 font-black uppercase tracking-widest pt-1">{t('gemba.docRef')}</p>
        {renderPrint && <div className="flex justify-end pt-2"><PaperPrintButton renderSheet={() => renderPrint(buildPayload())} /></div>}
      </div>

      <div className="card space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-[10px] font-black text-psu-gray/85 uppercase tracking-widest mb-2">{t('gemba.projectLabel')}</label>
            <input value={project} onChange={e => setProject(e.target.value)} placeholder={t('gemba.projectPlaceholder')} className="input-field" />
          </div>
          <div>
            <label className="block text-[10px] font-black text-psu-gray/85 uppercase tracking-widest mb-2">{t('gemba.unitLabel')}</label>
            <input value={unit} onChange={e => setUnit(e.target.value)} placeholder={t('gemba.unitPlaceholder')} className="input-field" />
          </div>
        </div>
        <div>
          <label className="block text-[10px] font-black text-psu-gray/85 uppercase tracking-widest mb-2">{t('gemba.areaLabel')}</label>
          <input
            ref={areaFieldRef}
            value={areaAudited}
            onChange={e => setAreaAudited(e.target.value)}
            placeholder={t('gemba.areaPlaceholder')}
            className={cn("input-field", showValidation && areaAudited.trim().length === 0 && "ring-2 ring-psu-rejected/40")}
          />
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-[10px] font-black text-psu-gray/85 uppercase tracking-widest mb-2">{t('gemba.auditorsLabel')}</label>
            <input value={auditors} onChange={e => setAuditors(e.target.value)} placeholder={t('gemba.auditorsPlaceholder')} className="input-field" />
          </div>
          <div>
            <label className="block text-[10px] font-black text-psu-gray/85 uppercase tracking-widest mb-2">{t('gemba.dateLabel')}</label>
            <div className="input-field bg-psu-gray/5 text-psu-gray/85">{new Date().toLocaleDateString(language === 'id' ? 'id-ID' : undefined, { day: 'numeric', month: 'short', year: 'numeric' })}</div>
          </div>
        </div>
        <p className="text-[11px] text-psu-gray/85 font-medium leading-relaxed border-t border-psu-gray/5 pt-4">{t('gemba.instructionNote')}</p>
        {sections.length === 1 && (
          <p className="text-[11px] text-psu-blue font-bold bg-psu-blue/5 rounded-xl px-3 py-2">{t('gemba.sectionAOnlyNote')}</p>
        )}
      </div>

      {/* Sticky progress/score summary */}
      <div className="card flex items-center justify-between gap-4 sticky top-2 z-10 shadow-lg">
        <div>
          <p className="text-[11px] font-black text-psu-gray/85 uppercase tracking-widest">{t('gemba.overallProgress')}</p>
          <p className="text-sm font-black text-psu-gray">{overall.answered}/{totalItems}</p>
        </div>
        <div className="h-8 w-px bg-psu-gray/10" />
        <div className="text-right">
          <p className="text-[11px] font-black text-psu-gray/85 uppercase tracking-widest">{t('gemba.complianceScore')}</p>
          <p className="text-sm font-black text-psu-gray">{overall.compliancePct !== null ? `${Math.round(overall.compliancePct)}%` : '—'}</p>
        </div>
      </div>

      {visibleSections.map(section => (
        <div key={section.key} className="space-y-3">
          <h3 className="text-[11px] font-black text-psu-gray/85 uppercase tracking-[0.15em] px-2">
            {t(`gemba.section${section.key}`)}
          </h3>
          {section.categories.map(cat => {
            const stats = categoryStats[cat.key];
            const isOpen = !!expanded[cat.key];
            const isIncomplete = showValidation && stats.answered < stats.total;
            return (
              <div
                key={cat.key}
                ref={el => { categoryRefs.current[cat.key] = el; }}
                className={cn("card p-0 overflow-hidden", isIncomplete && "ring-2 ring-psu-rejected/40")}
              >
                <button onClick={() => toggleCategory(cat.key)} className="w-full flex items-center justify-between gap-3 p-5 text-left">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 shrink-0 rounded-xl bg-psu-blue/10 text-psu-blue flex items-center justify-center text-[11px] font-black">
                      {cat.num}
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-sm font-bold text-psu-gray truncate">{language === 'id' ? cat.titleId : cat.titleEn}</h4>
                      <p className="text-[10px] text-psu-gray/85 font-black uppercase tracking-widest">
                        {t('gemba.sectionProgress', { answered: stats.answered, total: stats.total })}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {stats.answered === stats.total && <span className="w-2 h-2 rounded-full bg-psu-green" />}
                    <ChevronDown size={18} className={cn("text-psu-gray/85 transition-transform", isOpen && "rotate-180")} />
                  </div>
                </button>

                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      className="overflow-hidden"
                    >
                      <div className="border-t border-psu-gray/5 divide-y divide-psu-gray/5">
                        {cat.items.map(item => {
                          const code = answers[item.id];
                          const missing = showValidation && !code;
                          return (
                            <div key={item.id} className={cn("p-5 space-y-3", missing && "bg-psu-rejected/5")}>
                              <div>
                                <p className="text-xs text-psu-gray/85 font-medium leading-relaxed">
                                  {language === 'id' ? item.descId : item.descEn}
                                </p>
                              </div>

                              <div className="flex gap-2 flex-wrap">
                                {GEMBA_EVALUATION_OPTIONS.map(opt => (
                                  <button
                                    key={opt}
                                    onClick={() => setAnswers(p => ({ ...p, [item.id]: opt }))}
                                    className={cn(
                                      "flex-1 min-w-[70px] py-2.5 rounded-xl text-[10px] font-black border-2 transition-all active:scale-95",
                                      code === opt ? EVAL_STYLE[opt] : "bg-psu-bg border-psu-gray/10 text-psu-gray/85"
                                    )}
                                  >
                                    {t(`gemba.${EVAL_KEY[opt]}`)}
                                  </button>
                                ))}
                              </div>

                              {code === 'Not Conform' && (
                                <div className="space-y-2 pt-1">
                                  <input
                                    value={observations[item.id] || ''}
                                    onChange={e => setObservations(p => ({ ...p, [item.id]: e.target.value }))}
                                    placeholder={t('gemba.observationPlaceholder')}
                                    className="w-full p-3 bg-psu-bg border border-psu-gray/10 rounded-xl text-xs font-medium focus:outline-none focus:ring-2 focus:ring-psu-blue/20"
                                  />
                                  <input
                                    value={correctiveActions[item.id] || ''}
                                    onChange={e => setCorrectiveActions(p => ({ ...p, [item.id]: e.target.value }))}
                                    placeholder={t('gemba.correctiveActionPlaceholder')}
                                    className="w-full p-3 bg-psu-bg border border-psu-gray/10 rounded-xl text-xs font-medium focus:outline-none focus:ring-2 focus:ring-psu-blue/20"
                                  />
                                  <div className="grid grid-cols-2 gap-2">
                                    <select
                                      value={assignees[item.id] || ''}
                                      onChange={e => setAssignees(p => ({ ...p, [item.id]: e.target.value }))}
                                      className="w-full p-3 bg-psu-bg border border-psu-gray/10 rounded-xl text-xs font-medium focus:outline-none focus:ring-2 focus:ring-psu-blue/20"
                                    >
                                      <option value="">{t('gemba.assigneePlaceholder')}</option>
                                      {assignableUsers.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
                                    </select>
                                    <div>
                                      <label className="block text-[10px] font-black text-psu-gray/85 uppercase tracking-widest mb-1">{t('gemba.dueDateLabel')}</label>
                                      <input
                                        type="date"
                                        value={dueDates[item.id] || ''}
                                        onChange={e => setDueDates(p => ({ ...p, [item.id]: e.target.value }))}
                                        className="w-full p-3 bg-psu-bg border border-psu-gray/10 rounded-xl text-xs font-medium focus:outline-none focus:ring-2 focus:ring-psu-blue/20"
                                      />
                                    </div>
                                  </div>
                                </div>
                              )}
                              <input
                                value={comments[item.id] || ''}
                                onChange={e => setComments(p => ({ ...p, [item.id]: e.target.value }))}
                                placeholder={t('gemba.commentPlaceholder')}
                                className="w-full p-3 bg-psu-bg border border-psu-gray/10 rounded-xl text-xs font-medium focus:outline-none focus:ring-2 focus:ring-psu-blue/20"
                              />
                            </div>
                          );
                        })}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </div>
      ))}

      {/* Section C — reference / discussion guide, not scored */}
      <div className="card space-y-5">
        <h3 className="text-[11px] font-black text-psu-gray/85 uppercase tracking-[0.15em]">{t('gemba.threeInARowTitle')}</h3>
        <p className="text-xs text-psu-gray/85 font-medium">{language === 'id' ? THREE_IN_A_ROW_TITLE.id : THREE_IN_A_ROW_TITLE.en}</p>

        <div className="overflow-x-auto -mx-1">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-[11px] font-black text-psu-gray/85 uppercase tracking-widest text-left">
                <th className="p-2">{t('gemba.levelHeader')}</th>
                <th className="p-2">{t('gemba.positionHeader')}</th>
              </tr>
            </thead>
            <tbody>
              {THREE_IN_A_ROW_ROLES.map(role => (
                <tr key={role.level} className="border-t border-psu-gray/5">
                  <td className="p-2 font-bold text-psu-gray">{role.level}</td>
                  <td className="p-2 text-psu-gray/85">{role.position}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="space-y-2 border-t border-psu-gray/5 pt-4">
          <h4 className="text-[10px] font-black text-psu-gray/85 uppercase tracking-widest">{t('gemba.stepsToFollowTitle')}</h4>
          <div className="flex flex-wrap gap-2">
            {THREE_IN_A_ROW_STEPS.map(step => (
              <div key={step.num} className="flex items-center gap-2 bg-psu-bg border border-psu-gray/10 rounded-xl px-3 py-2">
                <span className="w-5 h-5 rounded-full bg-psu-blue text-white text-[10px] font-black flex items-center justify-center shrink-0">{step.num}</span>
                <span className="text-[11px] font-bold text-psu-gray">{language === 'id' ? step.id : step.en}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-2 border-t border-psu-gray/5 pt-4">
          <h4 className="text-[10px] font-black text-psu-gray/85 uppercase tracking-widest">{t('gemba.pointsToLookOutTitle')}</h4>
          {THREE_IN_A_ROW_PROMPTS.map((p, i) => (
            <p key={i} className="text-[11px] text-psu-gray/85 font-medium leading-relaxed">
              • {language === 'id' ? p.id : p.en}
            </p>
          ))}
        </div>

        <div>
          <label className="block text-[10px] font-black text-psu-gray/85 uppercase tracking-widest mb-2">{t('gemba.positivesLabel')}</label>
          <textarea value={positives} onChange={e => setPositives(e.target.value)} placeholder={t('gemba.positivesPlaceholder')} className="w-full p-4 bg-psu-bg border border-psu-gray/10 rounded-xl text-sm font-medium focus:outline-none focus:ring-2 focus:ring-psu-blue/20 h-20" />
        </div>
        <div>
          <label className="block text-[10px] font-black text-psu-gray/85 uppercase tracking-widest mb-2">{t('gemba.improvementsLabel')}</label>
          <textarea value={improvements} onChange={e => setImprovements(e.target.value)} placeholder={t('gemba.improvementsPlaceholder')} className="w-full p-4 bg-psu-bg border border-psu-gray/10 rounded-xl text-sm font-medium focus:outline-none focus:ring-2 focus:ring-psu-blue/20 h-20" />
        </div>
      </div>

      {showValidation && !canSubmit && (
        <div className="bg-psu-rejected/10 border border-psu-rejected/20 text-psu-rejected text-xs font-bold p-4 rounded-2xl flex items-center gap-2">
          <XCircle size={16} className="shrink-0" />
          {t('gemba.completeAllFirst')}
        </div>
      )}

      <div className="flex gap-4 pb-4">
        <button onClick={onCancel} className="flex-1 py-4 text-psu-gray/85 font-black text-xs uppercase tracking-widest">
          {t('gemba.cancel')}
        </button>
        <button
          onClick={handleSubmit}
          disabled={isSubmitting}
          className="flex-[2] py-4 bg-psu-blue rounded-2xl font-black text-xs uppercase tracking-[0.2em] text-white shadow-xl shadow-psu-blue/20 active:scale-95 transition-all flex items-center justify-center gap-2"
        >
          {isSubmitting ? <Clock className="animate-spin" size={16} /> : <ClipboardCheck size={16} />}
          {isSubmitting ? t('gemba.submitting') : t('gemba.submitButton')}
        </button>
      </div>
    </div>
  );
}

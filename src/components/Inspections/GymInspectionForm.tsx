import { useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { ChevronDown, ClipboardCheck, Clock, XCircle } from 'lucide-react';
import { cn } from '../../utils/cn';
import { useTranslation } from '../../i18n/LanguageContext';
import { GYM_INSPECTION_CATEGORIES } from '../../data/gymInspectionData';
import { GymConformityCode, scoreGymItems, getGymRating } from '../../data/gymInspectionScoring';
import { Submission, User } from '../../types';
import { ResubmitNotice } from '../OpsLogs/opsHelpers';

const GYM_CONFORMITY_CODES: GymConformityCode[] = ['C', 'NC', 'NA'];

const GYM_CONFORMITY_STYLE: Record<GymConformityCode, string> = {
  C: 'bg-psu-green text-white border-psu-green',
  NC: 'bg-psu-rejected text-white border-psu-rejected',
  NA: 'bg-psu-gray/10 text-psu-gray/85 border-psu-gray/10',
};

interface Props {
  onSubmit: (payload: Omit<Submission, 'id' | 'userId' | 'userName' | 'role' | 'siteId' | 'siteName' | 'timestamp' | 'status'>) => void;
  onCancel: () => void;
  inspectorName: string;
  // Set only when reopening a REJECTED (or already-approved) Gym
  // Inspection to fix and resubmit — same "Edit & Resubmit" button as
  // Gemba Walk, since this is also a PENDING-reviewed audit, not an
  // instant-APPROVED one like Food Safety Inspection/Daily Food Handler.
  editingSubmission?: Submission;
  // Who an NC item's corrective action can be assigned to — computed
  // once by InspectionsTab.tsx (site + department scoped).
  assignableUsers: User[];
}

export function GymInspectionForm({ onSubmit, onCancel, inspectorName, editingSubmission, assignableUsers }: Props) {
  const { t } = useTranslation();
  const [facility, setFacility] = useState(editingSubmission?.meta?.areaAudited || '');
  const [location, setLocation] = useState(editingSubmission?.meta?.areaOwner || '');
  const [shift, setShift] = useState<'day' | 'night' | undefined>(editingSubmission?.meta?.shift);
  const [answers, setAnswers] = useState<Record<string, GymConformityCode>>(() => {
    const initial: Record<string, GymConformityCode> = {};
    editingSubmission?.items.forEach(i => { if (i.answer) initial[i.id] = i.answer as GymConformityCode; });
    return initial;
  });
  const [remarks, setRemarks] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    editingSubmission?.items.forEach(i => { if (i.remarks) initial[i.id] = i.remarks; });
    return initial;
  });
  // Non-conformity assignment (NC items only) — corrective action text
  // plus who's fixing it and by when. See types.ts's item.assignedToId/
  // dueDate comment for why this also spawns a real CorrectiveAction.
  const [correctiveActions, setCorrectiveActions] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    editingSubmission?.items.forEach(i => { if (i.correctiveAction) initial[i.id] = i.correctiveAction; });
    return initial;
  });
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
  const [expanded, setExpanded] = useState<Record<string, boolean>>({ [GYM_INSPECTION_CATEGORIES[0].key]: true });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showValidation, setShowValidation] = useState(false);

  const allItems = useMemo(() => GYM_INSPECTION_CATEGORIES.flatMap(c => c.items), []);
  const totalItems = allItems.length;

  const categoryStats = useMemo(() => {
    return GYM_INSPECTION_CATEGORIES.map(cat => {
      const codes = cat.items.map(i => answers[i.id]);
      const { scorePct, answered } = scoreGymItems(codes);
      return { key: cat.key, answered, total: cat.items.length, scorePct };
    });
  }, [answers]);

  const overall = useMemo(() => scoreGymItems(allItems.map(i => answers[i.id])), [allItems, answers]);
  const rating = getGymRating(overall.scorePct);
  const canSubmit = overall.answered === totalItems && facility.trim().length > 0;

  const toggleCategory = (key: string) => setExpanded(p => ({ ...p, [key]: !p[key] }));

  const handleSubmit = async () => {
    if (!canSubmit) {
      setShowValidation(true);
      return;
    }
    setIsSubmitting(true);
    await new Promise(r => setTimeout(r, 400));

    const items = allItems.map(item => ({
      id: item.id,
      question: `${item.no}. ${item.desc}`,
      answer: answers[item.id],
      remarks: remarks[item.id]?.trim() || undefined,
      correctiveAction: correctiveActions[item.id]?.trim() || undefined,
      assignedToId: assignees[item.id] || undefined,
      assignedToName: assignees[item.id] ? assignableUsers.find(u => u.id === assignees[item.id])?.name : undefined,
      dueDate: dueDates[item.id] || undefined,
    }));

    onSubmit({
      type: 'GYM_INSPECTION',
      items,
      score: Math.round(overall.scorePct),
      meta: {
        areaAudited: facility,
        areaOwner: location.trim() || undefined,
        inspectorName,
        categoryStatus: rating.status,
        shift,
        sectionScores: categoryStats.map(s => {
          const cat = GYM_INSPECTION_CATEGORIES.find(c => c.key === s.key)!;
          return { key: cat.key, titleId: cat.title, titleEn: cat.title, scorePct: Math.round(s.scorePct) };
        }),
      },
    });
    setIsSubmitting(false);
  };

  return (
    <div className="space-y-6">
      {editingSubmission && <ResubmitNotice />}
      <div className="card space-y-1">
        <h2 className="text-lg font-black text-psu-gray">{t('gymInspection.formTitle')}</h2>
        <p className="text-xs text-psu-gray/85 font-medium">{t('gymInspection.formSubtitle')}</p>
        <p className="text-[10px] text-psu-gray/85 font-black uppercase tracking-widest pt-1">{t('gymInspection.docRef')}</p>
      </div>

      <div className="card space-y-4">
        <div>
          <label className="block text-[10px] font-black text-psu-gray/85 uppercase tracking-widest mb-2">{t('gymInspection.facilityLabel')}</label>
          <input
            value={facility}
            onChange={e => setFacility(e.target.value)}
            placeholder={t('gymInspection.facilityPlaceholder')}
            className={cn("input-field", showValidation && facility.trim().length === 0 && "ring-2 ring-psu-rejected/40")}
          />
        </div>
        <div>
          <label className="block text-[10px] font-black text-psu-gray/85 uppercase tracking-widest mb-2">{t('gymInspection.locationLabel')}</label>
          <input
            value={location}
            onChange={e => setLocation(e.target.value)}
            placeholder={t('gymInspection.locationPlaceholder')}
            className="input-field"
          />
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-[10px] font-black text-psu-gray/85 uppercase tracking-widest mb-2">{t('gymInspection.inspectorLabel')}</label>
            <div className="input-field bg-psu-gray/5 text-psu-gray/85">{inspectorName}</div>
          </div>
          <div>
            <label className="block text-[10px] font-black text-psu-gray/85 uppercase tracking-widest mb-2">{t('gymInspection.dateLabel')}</label>
            <div className="input-field bg-psu-gray/5 text-psu-gray/85">{new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}</div>
          </div>
        </div>
        <div>
          <label className="block text-[10px] font-black text-psu-gray/85 uppercase tracking-widest mb-2">{t('gymInspection.shiftLabel')}</label>
          <div className="flex gap-2">
            {(['day', 'night'] as const).map(s => (
              <button
                key={s}
                onClick={() => setShift(s)}
                className={cn(
                  "flex-1 py-2.5 rounded-xl text-[11px] font-black uppercase tracking-widest border-2 transition-all active:scale-95",
                  shift === s ? "bg-psu-blue text-white border-psu-blue" : "bg-psu-bg border-psu-gray/10 text-psu-gray/85"
                )}
              >
                {s === 'day' ? t('gymInspection.shiftDay') : t('gymInspection.shiftNight')}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Sticky progress/score summary */}
      <div className="card flex items-center justify-between gap-4 sticky top-2 z-10 shadow-lg">
        <div>
          <p className="text-[11px] font-black text-psu-gray/85 uppercase tracking-widest">{t('gymInspection.overallProgress')}</p>
          <p className="text-sm font-black text-psu-gray">{overall.answered}/{totalItems}</p>
        </div>
        <div className="h-8 w-px bg-psu-gray/10" />
        <div>
          <p className="text-[11px] font-black text-psu-gray/85 uppercase tracking-widest">{t('gymInspection.complianceScore')}</p>
          <p className="text-sm font-black text-psu-gray">{overall.scored > 0 ? `${Math.round(overall.scorePct)}%` : '—'}</p>
        </div>
        <div className="h-8 w-px bg-psu-gray/10" />
        <div className="text-right">
          <p className="text-[11px] font-black text-psu-gray/85 uppercase tracking-widest">{t('gymInspection.rating')}</p>
          <p className="text-sm font-black text-psu-gray">{overall.scored > 0 ? rating.status : '—'}</p>
        </div>
      </div>

      {/* Categories */}
      <div className="space-y-3">
        {GYM_INSPECTION_CATEGORIES.map((cat, idx) => {
          const stats = categoryStats[idx];
          const isOpen = !!expanded[cat.key];
          const isIncomplete = showValidation && stats.answered < stats.total;
          return (
            <div
              key={cat.key}
              className={cn("card p-0 overflow-hidden", isIncomplete && "ring-2 ring-psu-rejected/40")}
            >
              <button
                onClick={() => toggleCategory(cat.key)}
                className="w-full flex items-center justify-between gap-3 p-5 text-left"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 shrink-0 rounded-xl bg-psu-blue/10 text-psu-blue flex items-center justify-center text-[11px] font-black">
                    {idx + 1}
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-psu-gray truncate">{cat.title}</h3>
                    <p className="text-[10px] text-psu-gray/85 font-black uppercase tracking-widest">
                      {t('gymInspection.sectionProgress', { answered: stats.answered, total: stats.total })}
                      {stats.answered > 0 ? ` · ${Math.round(stats.scorePct)}%` : ''}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {stats.answered === stats.total && (
                    <span className="w-2 h-2 rounded-full bg-psu-green" />
                  )}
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
                            <div className="min-w-0">
                              <span className="text-[11px] font-black text-psu-blue/70 uppercase tracking-widest">#{item.no}</span>
                              <p className="text-xs text-psu-gray/85 font-medium leading-relaxed mt-1">{item.desc}</p>
                            </div>

                            <div className="flex gap-2">
                              {GYM_CONFORMITY_CODES.map(c => (
                                <button
                                  key={c}
                                  onClick={() => setAnswers(p => ({ ...p, [item.id]: c }))}
                                  className={cn(
                                    "flex-1 py-2.5 rounded-xl text-[11px] font-black border-2 transition-all active:scale-95",
                                    code === c ? GYM_CONFORMITY_STYLE[c] : "bg-psu-bg border-psu-gray/10 text-psu-gray/85"
                                  )}
                                >
                                  {c}
                                </button>
                              ))}
                            </div>

                            <input
                              value={remarks[item.id] || ''}
                              onChange={e => setRemarks(p => ({ ...p, [item.id]: e.target.value }))}
                              placeholder={t('gymInspection.remarksPlaceholder')}
                              className="w-full p-3 bg-psu-bg border border-psu-gray/10 rounded-xl text-xs font-medium focus:outline-none focus:ring-2 focus:ring-psu-blue/20"
                            />

                            {code === 'NC' && (
                              <div className="space-y-2 pt-1">
                                <input
                                  value={correctiveActions[item.id] || ''}
                                  onChange={e => setCorrectiveActions(p => ({ ...p, [item.id]: e.target.value }))}
                                  placeholder={t('gymInspection.correctiveActionPlaceholder')}
                                  className="w-full p-3 bg-psu-bg border border-psu-gray/10 rounded-xl text-xs font-medium focus:outline-none focus:ring-2 focus:ring-psu-blue/20"
                                />
                                <div className="grid grid-cols-2 gap-2">
                                  <select
                                    value={assignees[item.id] || ''}
                                    onChange={e => setAssignees(p => ({ ...p, [item.id]: e.target.value }))}
                                    className="w-full p-3 bg-psu-bg border border-psu-gray/10 rounded-xl text-xs font-medium focus:outline-none focus:ring-2 focus:ring-psu-blue/20"
                                  >
                                    <option value="">{t('gymInspection.assigneePlaceholder')}</option>
                                    {assignableUsers.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
                                  </select>
                                  <div>
                                    <label className="block text-[10px] font-black text-psu-gray/85 uppercase tracking-widest mb-1">{t('gymInspection.dueDateLabel')}</label>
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

      {showValidation && !canSubmit && (
        <div className="bg-psu-rejected/10 border border-psu-rejected/20 text-psu-rejected text-xs font-bold p-4 rounded-2xl flex items-center gap-2">
          <XCircle size={16} className="shrink-0" />
          {t('gymInspection.completeAllFirst')}
        </div>
      )}

      <div className="flex gap-4 pb-4">
        <button onClick={onCancel} className="flex-1 py-4 text-psu-gray/85 font-black text-xs uppercase tracking-widest">
          {t('gymInspection.cancel')}
        </button>
        <button
          onClick={handleSubmit}
          disabled={isSubmitting}
          className="flex-[2] py-4 bg-psu-blue rounded-2xl font-black text-xs uppercase tracking-[0.2em] text-white shadow-xl shadow-psu-blue/20 active:scale-95 transition-all flex items-center justify-center gap-2"
        >
          {isSubmitting ? <Clock className="animate-spin" size={16} /> : <ClipboardCheck size={16} />}
          {isSubmitting ? t('gymInspection.submitting') : t('gymInspection.submitButton')}
        </button>
      </div>
    </div>
  );
}

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useBadgedIcon, useOpenTabSignal } from '../BadgedIcon';
import { Undo2 as RejectedIcon } from 'lucide-react';
import { RejectedLogsTab, useRejectedCount } from './RejectedLogsTab';
import { useFixEditor } from '../../lib/fixEditors';
import { useAppStore } from '../../store/useAppStore';
import { PhotoCapture } from '../PhotoCapture';
import { TrainingsTab } from '../TrainingsTab';
import { ClipboardCheck, History, GraduationCap, CheckCircle2, Clock, XCircle, AlertTriangle, MapPin, Check, X, Pencil, Trash2, MessageCircle } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { cn } from '../../utils/cn';
import { useTranslation } from '../../i18n/LanguageContext';
import { DAILY_FOOD_HANDLER_GROUPS, DAILY_FOOD_HANDLER_ALL_CRITERIA } from '../../data/dailyFoodHandlerData';
import { computeReadyToWork, countMarked, isGoodMark } from '../../data/dailyFoodHandlerScoring';
import { DeepLinkJob, parseDeepLinkFromUrl } from '../../lib/deepLink';
import { ScanJobButton } from '../QrScanner';
import { useWorkingSite } from '../../hooks/useWorkingSite';
import { ReportIssueButton } from '../FieldReports/ReportIssueButton';
import { MyFieldReports } from '../FieldReports/MyFieldReports';
import { MyActionItems } from '../CorrectiveActions/MyActionItems';
import { ResubmitNotice, ChecklistRow, PortalHeaderRow } from '../OpsLogs/opsHelpers';
import { Submission } from '../../types';
import { SubmissionHistoryList } from '../SubmissionHistoryList';
import { ConfirmDeleteModal } from '../ConfirmDeleteModal';
import { TempControlForm } from '../OpsLogs/TempControlForm';
import { DishwashForm } from '../OpsLogs/DishwashForm';
import { logTitle } from '../../data/opsLogsCatalog';
import { Thermometer, Droplets, ChevronRight } from 'lucide-react';
import { PaperPrintButton, draftSubmission } from '../OpsLogs/print/PaperPrintButton';
import { FoodSafetyDailyLogPrintSheet } from '../OpsLogs/print/FoodSafetyDailyLogPrintSheet';
import { ChatTab, useChatTab, useOpenChatSignal } from '../Chat/ChatTab';
import { SiteOptions } from '../SiteOptions';
import { MyChecklists } from '../Checklists/MyChecklists';

type DeepLinkStartAt = 'fridge' | 'core' | 'clean' | 'wellness';

const GROUP_LABEL_KEY: Record<string, string> = {
  wellness: 'dfh.groupWellness',
  personalHygiene: 'dfh.groupPersonalHygiene',
  ppe: 'dfh.groupPpe',
};

// A generous sanity range, not an official PSU SOP threshold — this app
// isn't the authority on what's food-safe, it just catches the kind of
// input that's obviously not a real reading (an empty field left at
// whatever the last person typed, a stray extra digit, a sign flip) so it
// isn't recorded as-is with nothing questioning it. Covers a chest freezer
// on the cold end through a deep fryer on the hot end.
const MIN_PLAUSIBLE_TEMP_C = -30;
const MAX_PLAUSIBLE_TEMP_C = 200;

function isPlausibleTemp(value: string): boolean {
  const n = Number(value);
  return value.trim() !== '' && Number.isFinite(n) && n >= MIN_PLAUSIBLE_TEMP_C && n <= MAX_PLAUSIBLE_TEMP_C;
}

interface TechnicianPortalProps {
  store: ReturnType<typeof useAppStore>;
  // Scan-to-Job (deepLink.ts): which section to jump to and highlight when
  // this technician arrived via a job QR, and a callback to clear the
  // pending job once it's actually been submitted. The QR carries no site
  // (see deepLink.ts's file header) — this log is always for whichever
  // site is set on this technician's own account, resolved below by
  // hooks/useWorkingSite.ts exactly as if they'd opened the app directly.
  startAt?: DeepLinkStartAt;
  onDeepLinkHandled?: () => void;
  onScanJob?: (job: DeepLinkJob) => void;
}

type PortalTab = 'TASKS' | 'HISTORY' | 'REJECTED' | 'CHAT' | 'TRAINING';

export function TechnicianPortal({ store, startAt, onDeepLinkHandled, onScanJob }: TechnicianPortalProps) {
  const { t, language } = useTranslation();
  const { currentUser, submissions, addSubmission, trainings, completeTraining, warnings, sites } = store;
  const [activeTab, setActiveTab] = useState<PortalTab>('TASKS');
  const rejectedCount = useRejectedCount(store);
  // Open action items assigned to me live at the bottom of History.
  const historyIcon = useBadgedIcon(History, store.myOpenActionsCount);
  useOpenTabSignal('actions', () => setActiveTab('HISTORY'));
  const chatTab = useChatTab(store);
  useOpenChatSignal(() => setActiveTab('CHAT'));
  // Additional Checks (PSU_Paper_Speed_Forms_PRD.md) — UF.10000/UN.00.51
  // were restored as their own month-sheet forms, not folded into the
  // daily fridge/core log above. Same tile-then-form pattern OpsLogsTab
  // uses for its own pickable forms, just nested inside this portal's
  // TASKS tab instead of swapping the whole screen (History/Training
  // stay one tap away while one of these is open).
  const [openType, setOpenType] = useState<'TEMP_CONTROL' | 'DISHWASH_TEMP' | null>(null);
  // A Temperature Control / Dishwashing sheet of mine being edited from
  // History (or Fix now): that form opens on that exact sheet.
  const [opsEditing, setOpsEditing] = useState<Submission | null>(null);
  const closeOpsForm = () => { setOpenType(null); setOpsEditing(null); };
  // Edit any of my own logs — opens the right form for its type.
  const editMine = (s: Submission) => {
    if (s.type === 'TEMP_CONTROL' || s.type === 'DISHWASH_TEMP') {
      setEditingId(null);
      setOpsEditing(s);
      setOpenType(s.type);
      setActiveTab('TASKS');
    } else {
      setEditingId(s.id);
    }
  };
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showValidation, setShowValidation] = useState(false);
  const [highlightSection, setHighlightSection] = useState<DeepLinkStartAt | null>(null);
  // Which site this daily log is for — a single, fixed site for most
  // accounts (Home Site only, no picker); once an Admin gives this
  // Technician Site Access to more than one, a picker on the card below
  // lets them choose. See hooks/useWorkingSite.ts.
  const { workingSiteId, workingSiteName: currentSiteName, setWorkingSiteId, availableSites, needsPicker } = useWorkingSite(currentUser, sites);
  const fridgeRef = useRef<HTMLDivElement>(null);
  const coreRef = useRef<HTMLDivElement>(null);
  const cleanRef = useRef<HTMLDivElement>(null);
  const wellnessRef = useRef<HTMLDivElement>(null);
  const [formData, setFormData] = useState({
    fridgeTemp: '4',
    cookingTemp: '75',
    areaClean: false,
    photo: null as string | null
  });
  // Personal wellness / hygiene / PPE self-check — same 19 criteria and the
  // same "all GOOD = Ready to Work" rule as the Supervisor/Manager roster
  // tool under Inspections, just answered by one person about themselves
  // rather than a supervisor walking the whole crew. See that tool's data
  // files for the source citation and the "computed, not sourced" note on
  // Ready to Work.
  const [wellnessMarks, setWellnessMarks] = useState<Record<string, string>>({});

  const myHistory = submissions.filter(s => s.userId === currentUser?.id);
  const myWarnings = warnings.filter(w => w.technicianId === currentUser?.id);
  // Reopening any of this Technician's own History entries to edit and
  // resubmit — see the History tab's "Edit" button, available regardless
  // of status, and the sync effect below. Restarts the sign-off chain
  // from the Supervisor's step (resubmitAfterRejection in useAppStore.ts),
  // same as every other merged-in submission type.
  const [editingId, setEditingId] = useState<string | null>(null);
  const editingSubmission = editingId ? myHistory.find(s => s.id === editingId) : undefined;
  useFixEditor((s) => ['FOOD_SAFETY', 'TEMP_CONTROL', 'DISHWASH_TEMP'].includes(s.type) && s.userId === currentUser?.id, (s) => editMine(s));
  // "Type DELETE to confirm" fail-safe (ConfirmDeleteModal) in front of
  // permanently removing one of their own History entries — see
  // deleteSubmission in useAppStore.ts.
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);

  const totalCriteria = DAILY_FOOD_HANDLER_ALL_CRITERIA.length;
  const markedCount = countMarked(wellnessMarks);
  const allMarked = markedCount === totalCriteria;
  const readyToWork = useMemo(() => computeReadyToWork(wellnessMarks), [wellnessMarks]);
  const fridgeTempValid = isPlausibleTemp(formData.fridgeTemp);
  const coreTempValid = isPlausibleTemp(formData.cookingTemp);
  const canSubmit = allMarked && fridgeTempValid && coreTempValid;

  const setMark = (criterionId: string, mark: string) => {
    setWellnessMarks(p => ({ ...p, [criterionId]: mark }));
  };

  // Scanning a job QR jumps here on the exact section it's for — force the
  // Tasks tab open and scroll/highlight it. Doesn't touch canSubmit: the
  // rest of today's log still has to be filled in before submitting (see
  // PRD "Scanning fridge still requires the full current technician log").
  useEffect(() => {
    if (!startAt) return;
    setActiveTab('TASKS');
    setHighlightSection(startAt);
    const refs: Record<DeepLinkStartAt, React.RefObject<HTMLDivElement>> = {
      fridge: fridgeRef,
      core: coreRef,
      clean: cleanRef,
      wellness: wellnessRef,
    };
    const target = refs[startAt].current;
    if (target) {
      const timer = setTimeout(() => target.scrollIntoView({ behavior: 'smooth', block: 'center' }), 150);
      const clearHighlight = setTimeout(() => setHighlightSection(null), 3000);
      return () => {
        clearTimeout(timer);
        clearTimeout(clearHighlight);
      };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startAt]);

  // Pre-fills the form from the rejected entry the instant editingId is
  // set — a useState initializer only runs once at mount, so this can't
  // just be a default value; it has to react to entering edit mode. The
  // reconstruction is lossless: fridge/core/clean map straight onto
  // stored fields, and wellness marks collapse to exactly 'v'/'x' either
  // way (Check/X buttons only), so `answer ? 'v' : 'x'` round-trips.
  useEffect(() => {
    if (!editingSubmission) return;
    const fridge = editingSubmission.items.find(i => i.id === '1');
    const core = editingSubmission.items.find(i => i.id === '2');
    const clean = editingSubmission.items.find(i => i.id === '3');
    setFormData({
      fridgeTemp: fridge ? String(fridge.answer) : '4',
      cookingTemp: core ? String(core.answer) : '75',
      areaClean: Boolean(clean?.answer),
      photo: clean?.photoUrl || null,
    });
    const marks: Record<string, string> = {};
    editingSubmission.items.forEach(i => {
      if (DAILY_FOOD_HANDLER_ALL_CRITERIA.some(c => c.id === i.id)) marks[i.id] = i.answer ? 'v' : 'x';
    });
    setWellnessMarks(marks);
    setActiveTab('TASKS');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingId]);

  const highlightClass = (section: DeepLinkStartAt) =>
    highlightSection === section ? 'ring-4 ring-psu-blue/30 rounded-2xl' : '';

  const handleScanned = (rawValue: string) => {
    const job = parseDeepLinkFromUrl(rawValue);
    if (job) onScanJob?.(job);
  };

  const handleSubmit = async () => {
    if (!canSubmit) {
      setShowValidation(true);
      return;
    }
    setIsSubmitting(true);
    await new Promise(r => setTimeout(r, 1000));

    const wellnessItems = DAILY_FOOD_HANDLER_ALL_CRITERIA.map(c => ({
      id: c.id,
      question: c.labelEn || c.labelId,
      answer: isGoodMark(wellnessMarks[c.id]),
    }));
    const goodCount = wellnessItems.filter(i => i.answer).length;
    const items = [
      { id: '1', question: t('technician.fridgeTemp'), answer: formData.fridgeTemp },
      { id: '2', question: t('technician.coreTemp'), answer: formData.cookingTemp },
      { id: '3', question: t('technician.areaClean'), answer: formData.areaClean, photoUrl: formData.photo || undefined },
      ...wellnessItems,
    ];
    const score = Math.round((goodCount / totalCriteria) * 100);

    if (editingSubmission) {
      store.resubmitAfterRejection(editingSubmission.id, { items, score });
      setEditingId(null);
    } else {
      addSubmission({
        userId: currentUser!.id,
        userName: currentUser!.name,
        role: currentUser!.role,
        siteId: workingSiteId,
        siteName: currentSiteName,
        timestamp: new Date().toISOString(),
        type: 'FOOD_SAFETY',
        status: 'PENDING',
        items,
        score,
        ...(startAt ? { meta: { source: 'qr' as const, qrAction: startAt } } : {}),
      });
    }

    setFormData({ fridgeTemp: '4', cookingTemp: '75', areaClean: false, photo: null });
    setWellnessMarks({});
    setShowValidation(false);
    setIsSubmitting(false);
    setActiveTab('HISTORY');
    if (startAt) onDeepLinkHandled?.();
  };

  return (
    <div className="space-y-6">
      {/* Warning Alert if any */}
      {myWarnings.length > 0 && (activeTab === 'TASKS') && (
        <motion.div 
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-psu-warning/10 border-2 border-psu-warning/30 p-5 rounded-2xl flex gap-4 items-center shadow-lg shadow-psu-warning/5"
        >
          <AlertTriangle className="text-psu-warning shrink-0" size={28} />
          <div>
            <p className="text-sm font-black text-psu-warning uppercase tracking-widest">{t('common.warning')}</p>
            <p className="text-[11px] text-psu-gray/85 font-medium">{t('technician.warningAlert', { count: myWarnings.length })}</p>
          </div>
        </motion.div>
      )}

      {/* Tab Navigation */}
      <div className="flex bg-white rounded-2xl p-1.5 shadow-sm border border-psu-gray/5 md:max-w-3xl md:mx-auto">
        {[
          { id: 'TASKS', icon: ClipboardCheck, label: t('technician.tabChecks') },
          { id: 'HISTORY', icon: historyIcon, label: t('technician.tabHistory') },
          { id: 'REJECTED', icon: RejectedIcon, label: t('rejectedTab.tab') },
          { id: 'CHAT', icon: chatTab.icon, label: chatTab.label },
          { id: 'TRAINING', icon: GraduationCap, label: t('technician.tabTraining') },
        ].map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as PortalTab)}
            className={cn(
              "flex-1 flex flex-col items-center justify-center gap-1 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all",
              activeTab === tab.id 
                ? "bg-psu-blue text-white shadow-md shadow-psu-blue/20" 
                : "text-psu-gray/85 hover:text-psu-gray"
            )}
          >
            <span className="relative">
              <tab.icon size={18} />
              {tab.id === 'REJECTED' && rejectedCount > 0 && (
                <span className="absolute -top-1.5 -right-2.5 min-w-4 h-4 px-1 rounded-full bg-psu-rejected text-white text-[11px] leading-4 text-center">{rejectedCount}</span>
              )}
            </span>
            {tab.label}
          </button>
        ))}
      </div>

      <AnimatePresence mode="wait">
        {activeTab === 'TASKS' && (
          <motion.div
            key="tasks"
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            // Capped on desktop so the form doesn't stretch across a
            // whole monitor — a frontline portal gets no sidebar (see
            // PSU_Desktop_PC_Layout_PRD.md), just a readable form width.
            className="space-y-6 md:max-w-3xl md:mx-auto"
          >
            <MyChecklists store={store} />
            {openType ? (
              openType === 'TEMP_CONTROL' ? (
                <div key={opsEditing?.id || 'new'}><TempControlForm store={store} editingSubmission={opsEditing || undefined} onCancel={closeOpsForm} onSubmitted={() => { closeOpsForm(); setActiveTab('HISTORY'); }} /></div>
              ) : (
                <div key={opsEditing?.id || 'new'}><DishwashForm store={store} editingSubmission={opsEditing || undefined} onCancel={closeOpsForm} onSubmitted={() => { closeOpsForm(); setActiveTab('HISTORY'); }} /></div>
              )
            ) : (
            <>
            {/* Additional Checks — UF.10000/UN.00.51, restored as their
                own standing-sheet forms (see the openType comment above).
                Tiles only, same shape as OpsLogsTab's own fillable-forms
                grid, so opening one doesn't disturb the daily log below. */}
            <div className="space-y-3">
              <h3 className="text-[10px] font-black text-psu-gray/85 uppercase tracking-[0.2em] px-2">{t('technician.additionalChecksTitle')}</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button" onClick={() => setOpenType('TEMP_CONTROL')}
                  className="card text-left flex items-center gap-3 hover:border-psu-blue/20 transition-all active:scale-98"
                >
                  <div className="w-11 h-11 rounded-2xl bg-psu-blue/10 text-psu-blue flex items-center justify-center shrink-0">
                    <Thermometer size={20} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h4 className="text-sm font-bold text-psu-gray truncate">{t('ops.tempControl.title')}</h4>
                    <p className="text-[11px] font-black text-psu-gray/85 uppercase tracking-widest mt-0.5">UF.10000</p>
                  </div>
                  <ChevronRight size={16} className="text-psu-gray/20 shrink-0" />
                </button>
                <button
                  type="button" onClick={() => setOpenType('DISHWASH_TEMP')}
                  className="card text-left flex items-center gap-3 hover:border-psu-blue/20 transition-all active:scale-98"
                >
                  <div className="w-11 h-11 rounded-2xl bg-psu-blue/10 text-psu-blue flex items-center justify-center shrink-0">
                    <Droplets size={20} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h4 className="text-sm font-bold text-psu-gray truncate">{t('ops.dishwash.title')}</h4>
                    <p className="text-[11px] font-black text-psu-gray/85 uppercase tracking-widest mt-0.5">UN.00.51</p>
                  </div>
                  <ChevronRight size={16} className="text-psu-gray/20 shrink-0" />
                </button>
              </div>
            </div>

            {editingSubmission && <ResubmitNotice />}
            <PortalHeaderRow
              title={t('technician.dailyLogTitle')}
              controls={<>
                {needsPicker ? (
                  <div className="flex items-center gap-1 text-[10px] font-black text-psu-gray/85 uppercase tracking-widest">
                    <MapPin size={12} className="shrink-0" />
                    <select
                      value={workingSiteId}
                      onChange={(e) => setWorkingSiteId(e.target.value)}
                      className="bg-white border border-psu-gray/10 rounded-lg px-1.5 py-1 outline-none focus:ring-2 focus:ring-psu-blue/20"
                    >
                      <SiteOptions sites={availableSites} />
                    </select>
                  </div>
                ) : (
                  <div className="flex items-center gap-1 text-[10px] font-black text-psu-gray/85 uppercase tracking-widest">
                    <MapPin size={12} /> {currentSiteName}
                  </div>
                )}
                <PaperPrintButton renderSheet={() => (
                  <FoodSafetyDailyLogPrintSheet submission={draftSubmission({
                    user: currentUser, type: 'FOOD_SAFETY', siteId: workingSiteId, siteName: currentSiteName, base: editingSubmission,
                    items: [
                      { id: '1', question: t('technician.fridgeTemp'), answer: formData.fridgeTemp },
                      { id: '2', question: t('technician.coreTemp'), answer: formData.cookingTemp },
                      { id: '3', question: t('technician.areaClean'), answer: formData.areaClean },
                      ...DAILY_FOOD_HANDLER_ALL_CRITERIA.filter(c => wellnessMarks[c.id]).map(c => ({ id: c.id, question: c.labelEn || c.labelId, answer: isGoodMark(wellnessMarks[c.id]) })),
                    ],
                  })} />
                )} />
                <ReportIssueButton
                  store={store}
                  siteId={workingSiteId}
                  siteName={currentSiteName}
                  department="FOOD_SAFETY"
                  className="w-9 h-9 rounded-xl bg-white border border-psu-gray/10 text-psu-gray/85 flex items-center justify-center active:scale-95 transition-all"
                />
                <ScanJobButton
                  onScanned={handleScanned}
                  label={t('technician.scanJobButton')}
                  iconOnly
                  className="w-9 h-9 rounded-xl bg-white border border-psu-gray/10 text-psu-gray/85 flex items-center justify-center active:scale-95 transition-all"
                />
              </>}
            />

            <div className="card space-y-8">
              <h4 className="text-[10px] font-black text-psu-gray/85 uppercase tracking-[0.2em] border-b border-psu-gray/5 pb-2 -mb-2">{t('technician.sectionOperations')}</h4>
              <div className="grid grid-cols-2 gap-4">
                <div ref={fridgeRef} className={cn("p-2 -m-2 transition-all", highlightClass('fridge'))}>
                  <label className="block text-[10px] font-black text-psu-gray/85 uppercase tracking-widest mb-2">{t('technician.fridgeTemp')}</label>
                  <input
                    type="number"
                    required
                    value={formData.fridgeTemp}
                    onChange={(e) => setFormData(p => ({ ...p, fridgeTemp: e.target.value }))}
                    className={cn(
                      "w-full bg-psu-bg border rounded-xl p-4 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-psu-blue/20",
                      showValidation && !fridgeTempValid ? "border-psu-rejected" : "border-psu-gray/10"
                    )}
                  />
                  {showValidation && !fridgeTempValid && (
                    <p className="text-[10px] text-psu-rejected font-bold mt-1.5">{t('technician.tempInvalid')}</p>
                  )}
                </div>
                <div ref={coreRef} className={cn("p-2 -m-2 transition-all", highlightClass('core'))}>
                  <label className="block text-[10px] font-black text-psu-gray/85 uppercase tracking-widest mb-2">{t('technician.coreTemp')}</label>
                  <input
                    type="number"
                    required
                    value={formData.cookingTemp}
                    onChange={(e) => setFormData(p => ({ ...p, cookingTemp: e.target.value }))}
                    className={cn(
                      "w-full bg-psu-bg border rounded-xl p-4 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-psu-blue/20",
                      showValidation && !coreTempValid ? "border-psu-rejected" : "border-psu-gray/10"
                    )}
                  />
                  {showValidation && !coreTempValid && (
                    <p className="text-[10px] text-psu-rejected font-bold mt-1.5">{t('technician.tempInvalid')}</p>
                  )}
                </div>
              </div>

              <div ref={cleanRef} className={cn("space-y-3 p-2 -m-2 transition-all", highlightClass('clean'))}>
                <label className="flex items-center justify-between p-4 bg-psu-bg/50 border border-psu-gray/5 rounded-2xl cursor-pointer hover:bg-psu-bg transition-colors">
                  <span className="text-sm font-bold text-psu-gray">{t('technician.areaClean')}</span>
                  <div className="relative inline-flex items-center cursor-pointer">
                    <input
                      type="checkbox"
                      className="sr-only peer"
                      checked={formData.areaClean}
                      onChange={(e) => setFormData(p => ({ ...p, areaClean: e.target.checked }))}
                    />
                    <div className="w-12 h-6 bg-psu-gray/10 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-psu-blue"></div>
                  </div>
                </label>
              </div>

              <div ref={wellnessRef} className={cn("space-y-5 pt-2 p-2 -m-2 transition-all", highlightClass('wellness'))}>
                <div className="flex items-center justify-between border-b border-psu-gray/5 pb-2">
                  <h4 className="text-[10px] font-black text-psu-gray/85 uppercase tracking-[0.2em]">{t('technician.sectionPersonalCheck')}</h4>
                  {allMarked && (
                    <span className={cn("text-[11px] font-black uppercase tracking-widest px-2 py-1 rounded-md", readyToWork ? "bg-psu-green/10 text-psu-green" : "bg-psu-rejected/10 text-psu-rejected")}>
                      {t('dfh.readyToWork')}: {readyToWork ? t('dfh.readyYes') : t('dfh.readyNo')}
                    </span>
                  )}
                </div>

                {DAILY_FOOD_HANDLER_GROUPS.map(group => (
                  <div key={group.key} className="space-y-2">
                    <h5 className="text-[11px] font-black text-psu-gray/85 uppercase tracking-widest">{t(GROUP_LABEL_KEY[group.key])}</h5>
                    <div className="space-y-1.5">
                      {group.criteria.map(criterion => {
                        const mark = wellnessMarks[criterion.id];
                        const missing = showValidation && !mark;
                        return (
                          <ChecklistRow
                            key={criterion.id}
                            missing={missing}
                            className="py-1.5"
                            label={criterion.labelEn ? (
                              <>
                                <span className="font-bold text-psu-gray">{criterion.labelEn}</span>{' '}
                                <span className="text-psu-gray/85 italic font-normal">({criterion.labelId})</span>
                              </>
                            ) : (
                              <span className="font-bold text-psu-gray">{criterion.labelId}</span>
                            )}
                            actions={<>
                              <button
                                type="button"
                                onClick={() => setMark(criterion.id, 'v')}
                                aria-label={t('technician.markGood')}
                                aria-pressed={isGoodMark(mark)}
                                className={cn(
                                  "w-9 h-9 rounded-xl flex items-center justify-center border-2 transition-all active:scale-95",
                                  isGoodMark(mark)
                                    ? "bg-psu-green border-psu-green text-white shadow-sm shadow-psu-green/30"
                                    : "bg-psu-bg border-psu-gray/10 text-psu-gray/85 hover:border-psu-green/40 hover:text-psu-green"
                                )}
                              >
                                <Check size={16} strokeWidth={3} />
                              </button>
                              <button
                                type="button"
                                onClick={() => setMark(criterion.id, 'x')}
                                aria-label={t('technician.markNotGood')}
                                aria-pressed={mark === 'x'}
                                className={cn(
                                  "w-9 h-9 rounded-xl flex items-center justify-center border-2 transition-all active:scale-95",
                                  mark === 'x'
                                    ? "bg-psu-rejected border-psu-rejected text-white shadow-sm shadow-psu-rejected/30"
                                    : "bg-psu-bg border-psu-gray/10 text-psu-gray/85 hover:border-psu-rejected/40 hover:text-psu-rejected"
                                )}
                              >
                                <X size={16} strokeWidth={3} />
                              </button>
                            </>}
                          />
                        );
                      })}
                    </div>
                  </div>
                ))}

                {allMarked && !readyToWork && (
                  <div className="bg-psu-rejected/10 border border-psu-rejected/20 text-psu-rejected text-xs font-bold p-4 rounded-2xl flex items-center gap-2">
                    <AlertTriangle size={16} className="shrink-0" />
                    {t('technician.notReadyBanner')}
                  </div>
                )}
                {showValidation && !allMarked && (
                  <div className="bg-psu-rejected/10 border border-psu-rejected/20 text-psu-rejected text-xs font-bold p-4 rounded-2xl flex items-center gap-2">
                    <XCircle size={16} className="shrink-0" />
                    {t('technician.completeAllFirst')}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[10px] font-black text-psu-gray/85 uppercase tracking-widest mb-3">{t('technician.photoLabel')}</label>
                <PhotoCapture uid={currentUser?.id} onCapture={(url) => setFormData(p => ({ ...p, photo: url }))} />
              </div>

              <button 
                onClick={handleSubmit}
                disabled={isSubmitting}
                className="w-full py-5 bg-psu-blue rounded-2xl font-black text-xs uppercase tracking-[0.2em] text-white shadow-xl shadow-psu-blue/20 active:scale-95 transition-all flex items-center justify-center gap-2"
              >
                {isSubmitting ? <Clock className="animate-spin" /> : <CheckCircle2 size={18} />}
                {isSubmitting ? t('technician.submitting') : t('technician.submitButton')}
              </button>
            </div>
            </>
            )}
          </motion.div>
        )}

        {activeTab === 'REJECTED' && (

          <motion.div key="rejected" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.98 }}>

            <RejectedLogsTab store={store} />

          </motion.div>

        )}

        {activeTab === 'HISTORY' && (
          <motion.div
            key="history"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="space-y-4 md:max-w-3xl md:mx-auto"
          >
            <h2 className="text-lg font-black text-psu-gray">{t('technician.historyTitle')}</h2>
            <SubmissionHistoryList
              submissions={myHistory}
              emptyIcon={<ClipboardCheck size={48} className="mx-auto" />}
              emptyLabel={t('common.noData')}
              renderRow={(s) => (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-4 min-w-0">
                      <div className={cn(
                        "w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 transition-all",
                        s.status === 'APPROVED' ? "bg-psu-green/10 text-psu-green" :
                        s.status === 'REJECTED' ? "bg-psu-rejected/10 text-psu-rejected" :
                        "bg-psu-blue/10 text-psu-blue"
                      )}>
                        {s.status === 'APPROVED' ? <CheckCircle2 size={20} /> :
                         s.status === 'REJECTED' ? <XCircle size={20} /> :
                         <Clock size={20} />}
                      </div>
                      <div className="min-w-0">
                        <h4 className="text-sm font-bold text-psu-gray truncate">{new Date(s.timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</h4>
                        <p className="text-[10px] text-psu-gray/85 font-black uppercase tracking-widest mt-0.5 truncate">{logTitle(s, t, language)} • ID {s.id.slice(-6)}</p>
                      </div>
                    </div>
                    <span className={cn(
                      "text-[11px] font-black uppercase tracking-tighter px-2 py-1 rounded-md shrink-0 ml-2",
                      s.status === 'APPROVED' ? "bg-psu-green/10 text-psu-green" :
                      s.status === 'REJECTED' ? "bg-psu-rejected/10 text-psu-rejected" :
                      "bg-psu-blue/10 text-psu-blue"
                    )}>
                      {s.status === 'APPROVED' ? t('common.approved') : s.status === 'REJECTED' ? t('common.rejected') : t('common.pending')}
                    </span>
                  </div>
                  {/* Edit and Delete are both always available on the
                      filer's own entries, any status — not just
                      REJECTED. Editing restarts the sign-off chain (see
                      resubmitAfterRejection's comment in useAppStore.ts);
                      deleting is gated behind ConfirmDeleteModal's "type
                      DELETE" fail-safe. */}
                  <div className="pt-3 border-t border-psu-gray/5 space-y-2">
                    {s.status === 'REJECTED' && s.rejectionReason && (
                      <p className="text-xs text-psu-gray/85 font-medium">{s.rejectionReason}</p>
                    )}
                    <div className="flex gap-2">
                      <button
                        onClick={() => editMine(s)}
                        className="flex-1 flex items-center justify-center gap-2 py-3 bg-psu-blue text-white rounded-xl font-black text-[10px] uppercase tracking-widest active:scale-95 transition-all"
                      >
                        <Pencil size={14} /> {t('ops.signoff.editAndResubmit')}
                      </button>
                      <button
                        onClick={() => setDeleteTargetId(s.id)}
                        aria-label={t('confirmDelete.removeButton')}
                        className="px-4 py-3 bg-psu-rejected/10 text-psu-rejected rounded-xl active:scale-95 transition-all"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              )}
            />
            <MyFieldReports store={store} />
            <MyActionItems store={store} />
          </motion.div>
        )}

        {activeTab === 'CHAT' && (

          <motion.div key="chat" initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 10 }} className="md:max-w-3xl md:mx-auto">

            <ChatTab store={store} />

          </motion.div>

        )}


        {activeTab === 'TRAINING' && (
          <motion.div
            key="training"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="md:max-w-3xl md:mx-auto"
          >
            <h2 className="text-lg font-black text-psu-gray mb-4">{t('technician.trainingTitle')}</h2>
            <TrainingsTab
              trainings={trainings} 
              userId={currentUser?.id || ''} 
              onComplete={(id) => completeTraining(currentUser?.id || '', id)} 
            />
          </motion.div>
        )}
      </AnimatePresence>

      <ConfirmDeleteModal
        open={Boolean(deleteTargetId)}
        onCancel={() => setDeleteTargetId(null)}
        onConfirm={() => {
          if (deleteTargetId) store.deleteSubmission(deleteTargetId);
          setDeleteTargetId(null);
        }}
      />
    </div>
  );
}

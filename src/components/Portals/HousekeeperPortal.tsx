import React, { useEffect, useMemo, useState } from 'react';
import { useBadgedIcon, useOpenTabSignal } from '../BadgedIcon';
import { Undo2 as RejectedIcon } from 'lucide-react';
import { RejectedLogsTab, useRejectedCount } from './RejectedLogsTab';
import { useFixEditor } from '../../lib/fixEditors';
import { useAppStore } from '../../store/useAppStore';
import { PhotoCapture } from '../PhotoCapture';
import { TrainingsTab } from '../TrainingsTab';
import {
  ClipboardList, History, GraduationCap, CheckCircle2, Clock, XCircle, MapPin, MapPinOff,
  Check, Sparkles, BedDouble, Bath, Sofa, UtensilsCrossed, Shirt, Pencil, Trash2, MessageCircle } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { cn } from '../../utils/cn';
import { useTranslation } from '../../i18n/LanguageContext';
import {
  ROOM_CLEANING_GROUPS, ROOM_CLEANING_ITEMS, itemsForGroup,
  TIDAK_DIKERJAKAN_REASONS, RoomCleaningGroupKey, RoomCleaningItem, TidakDikerjakanReason,
} from '../../data/roomCleaningData';
import { wasDoneWithinDays, wasDoneThisCalendarMonth } from '../../data/roomCleaningCadence';
import { DeepLinkJob, parseDeepLinkFromUrl } from '../../lib/deepLink';
import { ScanJobButton } from '../QrScanner';
import { userCanSeeSite } from '../../lib/siteScope';
import { useWorkingSite } from '../../hooks/useWorkingSite';
import { ReportIssueButton } from '../FieldReports/ReportIssueButton';
import { MyFieldReports } from '../FieldReports/MyFieldReports';
import { MyActionItems } from '../CorrectiveActions/MyActionItems';
import { ResubmitNotice, ChecklistRow, PortalHeaderRow } from '../OpsLogs/opsHelpers';
import { SubmissionHistoryList } from '../SubmissionHistoryList';
import { ConfirmDeleteModal } from '../ConfirmDeleteModal';
import { PaperPrintButton, draftSubmission } from '../OpsLogs/print/PaperPrintButton';
import { RoomCleaningPrintSheet } from '../OpsLogs/print/RoomCleaningPrintSheet';
import { ChatTab, useChatTab, useOpenChatSignal } from '../Chat/ChatTab';
import { SiteOptions } from '../SiteOptions';
import { MyChecklists } from '../Checklists/MyChecklists';

const GROUP_ICON: Record<RoomCleaningGroupKey, typeof Sparkles> = {
  '1': Sparkles,
  '2': BedDouble,
  '3': Bath,
  '4': Sofa,
  '5': UtensilsCrossed,
  '6': Shirt,
};

interface ItemState {
  checked: boolean;
  reason?: TidakDikerjakanReason;
}

interface HousekeeperPortalProps {
  store: ReturnType<typeof useAppStore>;
  // Scan-to-Job (deepLink.ts): prefills BARAK + NO. KAMAR from the scanned
  // room QR, and the site it was scanned at (blocks the form if it doesn't
  // match this housekeeper's own site — same "Lokasi salah" pattern as
  // TechnicianPortal.tsx).
  startBarak?: string;
  startRoom?: string;
  expectedSite?: string;
  onDeepLinkHandled?: () => void;
  onScanJob?: (job: DeepLinkJob) => void;
}

type PortalTab = 'TASKS' | 'HISTORY' | 'REJECTED' | 'CHAT' | 'TRAINING';

export function HousekeeperPortal({ store, startBarak, startRoom, expectedSite, onDeepLinkHandled, onScanJob }: HousekeeperPortalProps) {
  const { t, language } = useTranslation();
  const { currentUser, submissions, addSubmission, trainings, completeTraining, sites } = store;
  const [activeTab, setActiveTab] = useState<PortalTab>('TASKS');
  const rejectedCount = useRejectedCount(store);
  // Open action items assigned to me live at the bottom of History.
  const historyIcon = useBadgedIcon(History, store.myOpenActionsCount);
  useOpenTabSignal('actions', () => setActiveTab('HISTORY'));
  const chatTab = useChatTab(store);
  useOpenChatSignal(() => setActiveTab('CHAT'));
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showValidation, setShowValidation] = useState(false);
  // Which site this room-cleaning submission is for — see
  // hooks/useWorkingSite.ts. A single-site account gets no picker at
  // all, same as before Site Access existed.
  const { workingSiteId, workingSiteName: currentSiteName, setWorkingSiteId, availableSites, needsPicker } = useWorkingSite(currentUser, sites, expectedSite);
  const siteMismatch = Boolean(expectedSite && currentUser && !userCanSeeSite(currentUser, expectedSite));

  const [barak, setBarak] = useState(startBarak || '');
  const [roomId, setRoomId] = useState(startRoom || '');
  const [checklistState, setChecklistState] = useState<Record<string, ItemState>>({});
  // One proof photo for the whole submission, not per section.
  const [photo, setPhoto] = useState<string | null>(null);

  // A job QR always wins over whatever was typed before it was scanned —
  // this is the whole point of scanning the door sticker.
  useEffect(() => {
    if (startBarak !== undefined) setBarak(startBarak);
    if (startRoom !== undefined) setRoomId(startRoom);
  }, [startBarak, startRoom]);

  const cameFromQr = startBarak !== undefined || startRoom !== undefined;

  const myHistory = submissions.filter(s => s.userId === currentUser?.id);

  // Reopening any of this Housekeeper's own History entries to edit and
  // resubmit — see the History tab's "Edit" button, available regardless
  // of status (not just REJECTED). Restarts the sign-off chain from the
  // Supervisor's step (resubmitAfterRejection in useAppStore.ts).
  const [editingId, setEditingId] = useState<string | null>(null);
  const editingSubmission = editingId ? myHistory.find(s => s.id === editingId) : undefined;
  useFixEditor((s) => s.type === 'HOUSEKEEPING' && s.userId === currentUser?.id, (s) => setEditingId(s.id));
  // "Type DELETE to confirm" fail-safe (ConfirmDeleteModal) in front of
  // permanently removing one of their own History entries — see
  // deleteSubmission in useAppStore.ts.
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);

  useEffect(() => {
    if (!editingSubmission) return;
    setBarak(editingSubmission.meta?.barak || '');
    setRoomId(editingSubmission.meta?.roomId || '');
    setChecklistState(editingSubmission.meta?.checklistState || {});
    setPhoto(editingSubmission.meta?.photoUrl || null);
    setActiveTab('TASKS');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingId]);

  // Cadence: daily items are always due; 6.1 (weekly) is due unless this
  // exact room has had a successful 6.1 in the last 7 days; 1.7/1.8/3.6/6.2
  // (monthly) are due unless done this calendar month for this room. With
  // no room identity typed yet there's nothing to check history against,
  // so a non-daily item shows as due by default rather than silently
  // skippable.
  const isRequiredToday = (item: RoomCleaningItem): boolean => {
    if (item.cadence === 'daily') return true;
    const b = barak.trim();
    const r = roomId.trim();
    if (!b || !r) return true;
    if (item.cadence === 'weekly') return !wasDoneWithinDays(submissions, b, r, item.id, 7);
    return !wasDoneThisCalendarMonth(submissions, b, r, item.id);
  };

  const isAnswered = (itemId: string) => Boolean(checklistState[itemId]?.checked || checklistState[itemId]?.reason);

  const toggleChecked = (itemId: string) => {
    setChecklistState(prev => {
      const wasChecked = prev[itemId]?.checked;
      return { ...prev, [itemId]: { checked: !wasChecked, reason: undefined } };
    });
  };

  const setReason = (itemId: string, reason: TidakDikerjakanReason) => {
    setChecklistState(prev => ({ ...prev, [itemId]: { checked: false, reason } }));
  };

  const dailyItems = useMemo(() => ROOM_CLEANING_ITEMS.filter(i => i.cadence === 'daily'), []);
  const dueNonDailyItems = useMemo(
    () => ROOM_CLEANING_ITEMS.filter(i => i.cadence !== 'daily' && isRequiredToday(i)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [barak, roomId, submissions]
  );

  const barakFilled = barak.trim().length > 0;
  const roomFilled = roomId.trim().length > 0;
  const allDailyAnswered = dailyItems.every(i => checklistState[i.id]?.checked);
  const allDueAnswered = dueNonDailyItems.every(i => isAnswered(i.id));
  const photoPresent = Boolean(photo);
  const canSubmit = barakFilled && roomFilled && allDailyAnswered && allDueAnswered && photoPresent;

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
    await new Promise(r => setTimeout(r, 800));

    const requiredToday = [...dailyItems, ...dueNonDailyItems];
    const checkedRequiredCount = requiredToday.filter(i => checklistState[i.id]?.checked).length;
    const score = requiredToday.length > 0 ? Math.round((checkedRequiredCount / requiredToday.length) * 100) : 100;

    const items = ROOM_CLEANING_ITEMS.map(item => {
      const state = checklistState[item.id];
      return {
        id: item.id,
        question: `${item.labelId} (${item.labelEn})`,
        answer: Boolean(state?.checked),
        remarks: state?.reason ? t(`housekeeper.reason.${state.reason}`) : undefined,
      };
    });

    if (editingSubmission) {
      store.resubmitAfterRejection(editingSubmission.id, {
        items,
        score,
        meta: {
          ...editingSubmission.meta,
          barak: barak.trim(),
          roomId: roomId.trim(),
          photoUrl: photo || undefined,
          checklistState,
        },
      });
      setEditingId(null);
    } else {
      addSubmission({
        userId: currentUser!.id,
        userName: currentUser!.name,
        role: currentUser!.role,
        siteId: workingSiteId,
        siteName: currentSiteName,
        timestamp: new Date().toISOString(),
        type: 'HOUSEKEEPING',
        status: 'PENDING',
        items,
        score,
        meta: {
          formId: 'UN.00.65',
          barak: barak.trim(),
          roomId: roomId.trim(),
          photoUrl: photo || undefined,
          checklistState,
          ...(cameFromQr ? { source: 'qr' as const, qrAction: 'room' as const, qrRoomId: startRoom } : {}),
        },
      });
    }

    setChecklistState({});
    setPhoto(null);
    setShowValidation(false);
    setIsSubmitting(false);
    setActiveTab('HISTORY');
    if (cameFromQr) onDeepLinkHandled?.();
  };

  if (siteMismatch) {
    const scannedSiteName = sites.find(s => s.id === expectedSite)?.name || expectedSite;
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] p-8 text-center">
        <div className="w-16 h-16 bg-psu-rejected/10 rounded-2xl flex items-center justify-center text-psu-rejected mb-4">
          <MapPinOff size={28} />
        </div>
        <h2 className="text-lg font-bold text-psu-gray">{t('deepLink.wrongLocationTitle')}</h2>
        <p className="mt-2 text-sm text-psu-gray/85 max-w-xs">
          {t('deepLink.wrongLocationBody', { site: scannedSiteName || '', mySite: currentSiteName })}
        </p>
        <button
          onClick={() => onDeepLinkHandled?.()}
          className="mt-6 px-6 py-3 bg-psu-gray text-white rounded-2xl font-black text-[10px] uppercase tracking-widest"
        >
          {t('deepLink.continueToMyPortal')}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Tab Navigation */}
      <div className="flex bg-white rounded-2xl p-1.5 shadow-sm border border-psu-gray/5 md:max-w-3xl md:mx-auto">
        {[
          { id: 'TASKS', icon: ClipboardList, label: t('housekeeper.tabTasks') },
          { id: 'HISTORY', icon: historyIcon, label: t('housekeeper.tabHistory') },
          { id: 'REJECTED', icon: RejectedIcon, label: t('rejectedTab.tab') },
          { id: 'CHAT', icon: chatTab.icon, label: chatTab.label },
          { id: 'TRAINING', icon: GraduationCap, label: t('housekeeper.tabTraining') },
        ].map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as PortalTab)}
            className={cn(
              "flex-1 flex flex-col items-center justify-center gap-1 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all",
              activeTab === tab.id
                ? "bg-psu-green text-white shadow-md shadow-psu-green/20"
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
            exit={{ opacity: 0, scale: 0.98 }}
            // Capped on desktop so the form doesn't stretch across a
            // whole monitor — a frontline portal gets no sidebar (see
            // PSU_Desktop_PC_Layout_PRD.md), just a readable form width.
            className="space-y-6 md:max-w-3xl md:mx-auto"
          >
            <MyChecklists store={store} />
            {editingSubmission && <ResubmitNotice />}
            <PortalHeaderRow
              title={t('housekeeper.today')}
              controls={<>
                {needsPicker ? (
                  <div className="flex items-center gap-1 text-[10px] font-black text-psu-gray/85 uppercase tracking-widest">
                    <MapPin size={12} className="shrink-0" />
                    <select
                      value={workingSiteId}
                      onChange={(e) => setWorkingSiteId(e.target.value)}
                      className="bg-white border border-psu-gray/10 rounded-lg px-1.5 py-1 outline-none focus:ring-2 focus:ring-psu-green/20"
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
                  <RoomCleaningPrintSheet submission={draftSubmission({
                    user: currentUser, type: 'HOUSEKEEPING', siteId: workingSiteId, siteName: currentSiteName, base: editingSubmission,
                    items: ROOM_CLEANING_ITEMS.map(item => ({
                      id: item.id, question: `${item.labelId} (${item.labelEn})`, answer: Boolean(checklistState[item.id]?.checked),
                      remarks: checklistState[item.id]?.reason ? t(`housekeeper.reason.${checklistState[item.id]!.reason}`) : undefined,
                    })),
                    meta: { formId: 'UN.00.65', barak: barak.trim(), roomId: roomId.trim(), checklistState },
                  })} />
                )} />
                <ReportIssueButton
                  store={store}
                  siteId={workingSiteId}
                  siteName={currentSiteName}
                  department="HOUSEKEEPING"
                  className="w-9 h-9 rounded-xl bg-white border border-psu-gray/10 text-psu-gray/85 flex items-center justify-center active:scale-95 transition-all"
                />
                <ScanJobButton
                  onScanned={handleScanned}
                  label={t('housekeeper.scanJobButton')}
                  iconOnly
                  className="w-9 h-9 rounded-xl bg-white border border-psu-gray/10 text-psu-gray/85 flex items-center justify-center active:scale-95 transition-all"
                />
              </>}
            />

            {/* BARAK + NO. KAMAR */}
            <div className="card grid grid-cols-2 gap-4">
              <div>
                <label className="block text-[10px] font-black text-psu-gray/85 uppercase tracking-widest mb-2">{t('housekeeper.barakLabel')}</label>
                <input
                  type="text"
                  value={barak}
                  onChange={(e) => setBarak(e.target.value)}
                  placeholder={t('housekeeper.barakPlaceholder')}
                  className={cn(
                    "w-full text-center text-2xl font-black py-3 bg-psu-bg border-2 rounded-2xl focus:outline-none focus:ring-2 focus:ring-psu-green/20 transition-all",
                    showValidation && !barakFilled ? "border-psu-rejected" : "border-psu-gray/10"
                  )}
                />
              </div>
              <div>
                <label className="block text-[10px] font-black text-psu-gray/85 uppercase tracking-widest mb-2">{t('housekeeper.roomLabel')}</label>
                <input
                  type="text"
                  value={roomId}
                  onChange={(e) => setRoomId(e.target.value)}
                  placeholder={t('housekeeper.roomPlaceholder')}
                  className={cn(
                    "w-full text-center text-2xl font-black py-3 bg-psu-bg border-2 rounded-2xl focus:outline-none focus:ring-2 focus:ring-psu-green/20 transition-all",
                    showValidation && !roomFilled ? "border-psu-rejected" : "border-psu-gray/10"
                  )}
                />
              </div>
            </div>

            {/* One flat, continuous checklist — same shape as the paper
                form itself (a single numbered list with section labels),
                not a set of tap-to-open tiles. */}
            <div className="card space-y-7">
              {ROOM_CLEANING_GROUPS.map(group => {
                const Icon = GROUP_ICON[group.key];
                return (
                  <div key={group.key} className="space-y-3">
                    <h4 className="flex items-center gap-2 text-[10px] font-black text-psu-gray/85 uppercase tracking-[0.2em] border-b border-psu-gray/5 pb-2">
                      <Icon size={14} className="text-psu-gray/25" />
                      {group.key}. {language === 'id' ? group.titleId : group.titleEn}
                    </h4>

                    {itemsForGroup(group.key).map(item => {
                      const due = isRequiredToday(item);
                      const state = checklistState[item.id];
                      const missing = showValidation && ((item.cadence === 'daily' && !state?.checked) || (item.cadence !== 'daily' && due && !isAnswered(item.id)));
                      return (
                        <div key={item.id} className={cn("p-3 -mx-1 rounded-2xl transition-all", missing && "bg-psu-rejected/5")}>
                          <ChecklistRow
                            label={item.labelId}
                            sublabel={item.labelEn}
                            extra={item.cadence !== 'daily' && (
                              <span className={cn(
                                "inline-block mt-1.5 text-[11px] font-black uppercase tracking-widest px-2 py-0.5 rounded-md",
                                due ? "bg-psu-warning/10 text-psu-warning" : "bg-psu-gray/5 text-psu-gray/85"
                              )}>
                                {item.cadence === 'weekly' ? t('housekeeper.cadenceWeekly') : t('housekeeper.cadenceMonthly')}
                                {' · '}
                                {due ? t('housekeeper.due') : t('housekeeper.notDue')}
                              </span>
                            )}
                            actions={
                              <button
                                type="button"
                                onClick={() => toggleChecked(item.id)}
                                className={cn(
                                  "w-11 h-11 rounded-2xl flex items-center justify-center border-2 shrink-0 transition-all active:scale-95",
                                  state?.checked ? "bg-psu-green border-psu-green text-white" : "bg-psu-bg border-psu-gray/10 text-psu-gray/20"
                                )}
                              >
                                {state?.checked && <Check size={20} strokeWidth={3} />}
                              </button>
                            }
                          />

                          {item.cadence !== 'daily' && due && !state?.checked && (
                            <div className="flex flex-wrap gap-2 mt-3">
                              <span className="text-[11px] font-black text-psu-gray/85 uppercase tracking-widest w-full">
                                {t('housekeeper.notDoneLabel')}
                              </span>
                              {TIDAK_DIKERJAKAN_REASONS.map(reason => (
                                <button
                                  key={reason}
                                  type="button"
                                  onClick={() => setReason(item.id, reason)}
                                  className={cn(
                                    "px-3 py-2 rounded-xl text-[10px] font-bold transition-all",
                                    state?.reason === reason
                                      ? "bg-psu-gray text-white"
                                      : "bg-psu-bg text-psu-gray/85 border border-psu-gray/10"
                                  )}
                                >
                                  {t(`housekeeper.reason.${reason}`)}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>

            {/* One proof photo for the whole submission, not per section. */}
            <div className="card">
              <label className="block text-[10px] font-black text-psu-gray/85 uppercase tracking-widest mb-2">
                {t('housekeeper.groupPhotoLabel')}
              </label>
              <PhotoCapture uid={currentUser?.id} onCapture={(url) => setPhoto(url)} />
              {showValidation && !photo && (
                <p className="text-[10px] text-psu-rejected font-bold mt-2">{t('housekeeper.photoRequired')}</p>
              )}
            </div>

            <button
              onClick={handleSubmit}
              disabled={isSubmitting}
              className={cn(
                "w-full py-5 rounded-2xl font-black text-xs uppercase tracking-[0.2em] text-white shadow-xl transition-all active:scale-95 flex items-center justify-center gap-2",
                canSubmit ? "bg-psu-green shadow-psu-green/20" : "bg-psu-gray/20 cursor-not-allowed text-psu-gray/85"
              )}
            >
              {isSubmitting ? <Clock className="animate-spin" /> : <CheckCircle2 size={18} />}
              {isSubmitting ? t('housekeeper.submitting') : t('housekeeper.submitButton')}
            </button>
            {showValidation && !canSubmit && (
              <p className="text-center text-[10px] text-psu-rejected font-bold uppercase tracking-widest">
                {t('housekeeper.completeAllFirst')}
              </p>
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
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="space-y-4 md:max-w-3xl md:mx-auto"
          >
            <h2 className="text-xl font-bold tracking-tight text-psu-gray">{t('housekeeper.historyTitle')}</h2>
            <SubmissionHistoryList
              submissions={myHistory}
              emptyIcon={<ClipboardList size={48} className="mx-auto" />}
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
                        <p className="text-[10px] text-psu-gray/85 font-black uppercase tracking-widest mt-0.5 truncate">
                          {s.meta?.barak && s.meta?.roomId ? `${s.meta.barak} · ${s.meta.roomId} · ` : ''}{s.type} • ID {s.id.slice(-6)}
                        </p>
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
                        onClick={() => setEditingId(s.id)}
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
            initial={{ opacity: 0, x: -10 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 10 }}
            className="md:max-w-3xl md:mx-auto"
          >
            <h2 className="text-lg font-black text-psu-gray mb-4">{t('housekeeper.trainingTitle')}</h2>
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

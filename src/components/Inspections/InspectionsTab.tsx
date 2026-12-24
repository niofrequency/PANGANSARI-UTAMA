import { useEffect, useState } from 'react';
import { useFixEditor } from '../../lib/fixEditors';
import { ClipboardList, Plus, ChevronRight, ClipboardCheck, Footprints, Users, Pencil, Trash2, Dumbbell } from 'lucide-react';
import { cn } from '../../utils/cn';
import { useTranslation } from '../../i18n/LanguageContext';
import { useAppStore } from '../../store/useAppStore';
import { Submission } from '../../types';
import { FoodSafetyInspectionForm } from './FoodSafetyInspectionForm';
import { InspectionReportView } from './InspectionReportView';
import { GembaWalkForm } from './GembaWalkForm';
import { GembaWalkReportView } from './GembaWalkReportView';
import { DailyFoodHandlerForm } from './DailyFoodHandlerForm';
import { DailyFoodHandlerReportView } from './DailyFoodHandlerReportView';
import { GymInspectionForm } from './GymInspectionForm';
import { GymInspectionReportView } from './GymInspectionReportView';
import { userCanSeeSite } from '../../lib/siteScope';
import { HOUSEKEEPING_GEMBA_ROLES } from '../../data/opsLogsCatalog';
import { SubmissionHistoryList } from '../SubmissionHistoryList';
import { ConfirmDeleteModal } from '../ConfirmDeleteModal';
import { draftSubmission } from '../OpsLogs/print/PaperPrintButton';
import { InspectionPrintSheet } from './print/InspectionPrintSheet';
import { GembaWalkPrintSheet } from './print/GembaWalkPrintSheet';
import { DailyFoodHandlerPrintSheet } from './print/DailyFoodHandlerPrintSheet';
import { ownStore } from '../../store/useStore';

type AuditType = 'FOOD_SAFETY_INSPECTION' | 'GEMBA_WALK' | 'DAILY_FOOD_HANDLER' | 'GYM_INSPECTION';

const CATEGORY_COLOR: Record<string, string> = {
  A: 'text-psu-green bg-psu-green/10',
  B: 'text-psu-blue bg-psu-blue/10',
  C: 'text-psu-warning bg-psu-warning/10',
  D: 'text-psu-rejected bg-psu-rejected/10',
};

function scoreColor(score?: number) {
  if (score === undefined) return 'text-psu-gray/85 bg-psu-gray/10';
  if (score >= 90) return 'text-psu-green bg-psu-green/10';
  if (score >= 75) return 'text-psu-blue bg-psu-blue/10';
  if (score >= 50) return 'text-psu-warning bg-psu-warning/10';
  return 'text-psu-rejected bg-psu-rejected/10';
}

// Shared by SupervisorPortal (both departments) and ManagerPortal
// (FOOD_SAFETY_MANAGER/GENERAL_MANAGER). Food Safety Inspection and Daily
// Food Handler are self-contained records — there's no separate reviewer,
// so each is stored as APPROVED the moment the inspector submits it
// (mirrors how the paper forms work: once filled in and scored, it *is*
// the record). Gemba Walk is the exception: it's stored PENDING and shows
// up in the Manager/Assistant Manager's Ops Logs review queue for
// approval (OpsLogsTab.tsx), same as a daily Housekeeping/Food Safety
// submission — and can come back REJECTED, fixed in place here, and
// resubmitted (see editingSubmission below).
// Same department-derivation rule as CorrectiveActionsTab's own local copy
// — kept duplicated rather than shared since it's a 3-line role-prefix
// check, not real logic worth a shared import for.
function departmentOfRole(role: string): 'HOUSEKEEPING' | 'FOOD_SAFETY' | 'SPORT_RECREATION' | null {
  if (role.startsWith('HOUSEKEEPING')) return 'HOUSEKEEPING';
  if (role.startsWith('FOOD_SAFETY')) return 'FOOD_SAFETY';
  if (role.startsWith('SPORT')) return 'SPORT_RECREATION';
  return null;
}

// openEditId: a portal that registers its own fix editor (so "Edit &
// resend" works from any tab) passes the log to open here.
function InspectionsTabView({ store, department, openEditId, onOpenEditHandled }: { store: ReturnType<typeof useAppStore>; department: 'HOUSEKEEPING' | 'FOOD_SAFETY' | 'SPORT_RECREATION'; openEditId?: { id: string; type: string } | null; onOpenEditHandled?: () => void }) {
  const { t } = useTranslation();
  const { currentUser, users, submissions, addSubmission, addCorrectiveAction, resubmitAfterRejection, sites } = store;

  // Who a Gemba Walk / Food Safety Inspection non-conformity's corrective
  // action can be assigned to — same site + department scoping rule as
  // CorrectiveActionsTab's own assignableUsers, so an assignment made
  // here behaves exactly like one made by hand in that tab.
  const assignableUsers = users.filter(u =>
    u.id !== currentUser?.id
    && u.isActive
    && userCanSeeSite(currentUser, u.site)
    && departmentOfRole(u.role) === department
  );

  const [view, setView] = useState<'LIST' | 'PICKER' | 'NEW_FSI' | 'NEW_GEMBA' | 'NEW_DFH' | 'NEW_GYM'>('LIST');
  const [selected, setSelected] = useState<Submission | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  // "Type DELETE to confirm" fail-safe (ConfirmDeleteModal) in front of
  // permanently removing one of this inspector's own filed audits — see
  // deleteSubmission in useAppStore.ts. Works the same for all three
  // audit types, unlike Edit below (Gemba Walk only, since it's the only
  // one of the three with an actual review step to redo).
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const currentSite = sites.find(s => s.id === currentUser?.site);
  const currentSiteName = currentSite?.name || currentUser?.site || '';
  const gembaSections: ('A' | 'B')[] = department === 'HOUSEKEEPING' ? ['A'] : ['A', 'B'];

  // Turns every non-conformity item that actually got a corrective
  // action + assignee + due date filled in (both forms leave these
  // optional — an inspector can still just describe the finding without
  // assigning it) into a real, trackable CorrectiveAction record. Fires
  // only on a fresh submit, not on Gemba's resubmit-after-rejection path,
  // so fixing and resubmitting a rejected walk never double-creates
  // actions for findings already turned into one the first time.
  const createCorrectiveActionsForFlaggedItems = (items: Submission['items']) => {
    if (!currentUser) return;
    for (const item of items) {
      if (!item.correctiveAction?.trim() || !item.assignedToId || !item.dueDate) continue;
      const assignee = assignableUsers.find(u => u.id === item.assignedToId);
      if (!assignee) continue;
      addCorrectiveAction({
        comment: item.comment?.trim() || item.remarks?.trim() || item.question,
        action: item.correctiveAction.trim(),
        assignedToId: assignee.id,
        assignedToName: assignee.name,
        createdById: currentUser.id,
        createdByName: currentUser.name,
        siteId: currentUser.site,
        siteName: currentSiteName,
        department,
        dueDate: item.dueDate,
        sourceType: 'SUBMISSION',
      });
    }
  };

  // Site-scoped per lib/siteScope.ts — Home Site by default, 'ALL' for
  // GENERAL_MANAGER unless the Admin overrides it, or wider still if the
  // Admin gave this Supervisor/Manager a Site Access override. Gemba Walk
  // is also filtered by department (see HOUSEKEEPING_GEMBA_ROLES above) —
  // FSI and DFH need no such filter since only Food Safety roles can ever
  // create one. Gym Inspection gets the same explicit department gate as
  // Gemba, rather than relying on "only Sport roles ever create one": this
  // component is shared by every department's portal, so without it a
  // Gym Inspection would also leak into Housekeeping/Food Safety's own
  // audit list the moment any of them shares a site with Sport & Rec.
  const myAudits = submissions
    .filter((s): s is Submission & { type: AuditType } =>
      (s.type === 'FOOD_SAFETY_INSPECTION' || s.type === 'GEMBA_WALK' || s.type === 'DAILY_FOOD_HANDLER' || s.type === 'GYM_INSPECTION')
      && userCanSeeSite(currentUser, s.siteId)
      && (s.type !== 'GEMBA_WALK' || HOUSEKEEPING_GEMBA_ROLES.includes(s.role) === (department === 'HOUSEKEEPING'))
      && (s.type !== 'GYM_INSPECTION' || department === 'SPORT_RECREATION')
    )
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  // Reopening one of this inspector's own Gemba Walk or Gym Inspection to
  // edit and resubmit — see the "Edit" button below, available regardless
  // of status (not just REJECTED). FSI/DFH are always instant APPROVED
  // with no reviewer at all (see this function's header comment) and
  // neither form has editingSubmission wiring, so this only ever matters
  // for the two types that actually go through review.
  const editingSubmission = editingId ? myAudits.find(s => s.id === editingId) : undefined;
  useEffect(() => {
    if (!openEditId) return;
    setEditingId(openEditId.id);
    setView(openEditId.type === 'GYM_INSPECTION' ? 'NEW_GYM' : 'NEW_GEMBA');
    onOpenEditHandled?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openEditId]);
  useFixEditor((s) => (s.type === 'GEMBA_WALK' || s.type === 'GYM_INSPECTION') && s.userId === currentUser?.id, (s) => { setEditingId(s.id); setView(s.type === 'GYM_INSPECTION' ? 'NEW_GYM' : 'NEW_GEMBA'); });

  const commonSubmissionFields = (type: AuditType) => ({
    userId: currentUser!.id,
    userName: currentUser!.name,
    role: currentUser!.role,
    siteId: currentUser!.site,
    siteName: currentSiteName,
    timestamp: new Date().toISOString(),
    // A Gemba Walk or Gym Inspection needs Supervisor sign-off before
    // it's final (the paper form's own "Supervisor Review" line, in Gym
    // Inspection's case); Food Safety Inspection and Daily Food Handler
    // don't (see this function's header comment).
    status: (type === 'GEMBA_WALK' || type === 'GYM_INSPECTION') ? 'PENDING' as const : 'APPROVED' as const,
  });

  // Print while filling in: the form's current answers as a draft
  // submission, rendered on the same paper sheet as a submitted report.
  const draftFor = (type: AuditType, payload: Pick<Submission, 'items' | 'score' | 'meta'>, base?: Submission): Submission => ({
    ...draftSubmission({
      user: currentUser, type, siteId: currentUser?.site || '', siteName: currentSiteName,
      items: payload.items, meta: payload.meta, base,
    }),
    score: payload.score,
  });

  if (selected) {
    if (selected.type === 'GEMBA_WALK') return <GembaWalkReportView submission={selected} onBack={() => setSelected(null)} />;
    if (selected.type === 'DAILY_FOOD_HANDLER') return <DailyFoodHandlerReportView submission={selected} onBack={() => setSelected(null)} />;
    if (selected.type === 'GYM_INSPECTION') return <GymInspectionReportView submission={selected} onBack={() => setSelected(null)} />;
    return <InspectionReportView submission={selected} onBack={() => setSelected(null)} />;
  }

  if (view === 'NEW_FSI') {
    return (
      <FoodSafetyInspectionForm
        inspectorName={currentUser?.name || ''}
        assignableUsers={assignableUsers}
        onCancel={() => setView('LIST')}
        renderPrint={(payload) => <InspectionPrintSheet submission={draftFor('FOOD_SAFETY_INSPECTION', payload)} />}
        onSubmit={(payload) => {
          addSubmission({ ...payload, ...commonSubmissionFields('FOOD_SAFETY_INSPECTION') });
          createCorrectiveActionsForFlaggedItems(payload.items);
          setView('LIST');
        }}
      />
    );
  }

  if (view === 'NEW_GEMBA') {
    return (
      <GembaWalkForm
        inspectorName={editingSubmission?.meta?.inspectorName || currentUser?.name || ''}
        sections={gembaSections}
        editingSubmission={editingSubmission}
        assignableUsers={assignableUsers}
        onCancel={() => { setView('LIST'); setEditingId(null); }}
        renderPrint={(payload) => <GembaWalkPrintSheet submission={draftFor('GEMBA_WALK', payload, editingSubmission)} />}
        onSubmit={(payload) => {
          if (editingSubmission) {
            resubmitAfterRejection(editingSubmission.id, payload);
          } else {
            addSubmission({ ...payload, ...commonSubmissionFields('GEMBA_WALK') });
            createCorrectiveActionsForFlaggedItems(payload.items);
          }
          setView('LIST');
          setEditingId(null);
        }}
      />
    );
  }

  if (view === 'NEW_DFH') {
    return (
      <DailyFoodHandlerForm
        siteName={currentSiteName}
        onCancel={() => setView('LIST')}
        renderPrint={(payload) => <DailyFoodHandlerPrintSheet submission={draftFor('DAILY_FOOD_HANDLER', payload)} />}
        onSubmit={(payload) => {
          addSubmission({ ...payload, ...commonSubmissionFields('DAILY_FOOD_HANDLER') });
          setView('LIST');
        }}
      />
    );
  }

  if (view === 'NEW_GYM') {
    return (
      <GymInspectionForm
        inspectorName={editingSubmission?.meta?.inspectorName || currentUser?.name || ''}
        editingSubmission={editingSubmission}
        assignableUsers={assignableUsers}
        onCancel={() => { setView('LIST'); setEditingId(null); }}
        onSubmit={(payload) => {
          if (editingSubmission) {
            resubmitAfterRejection(editingSubmission.id, payload);
          } else {
            addSubmission({ ...payload, ...commonSubmissionFields('GYM_INSPECTION') });
            createCorrectiveActionsForFlaggedItems(payload.items);
          }
          setView('LIST');
          setEditingId(null);
        }}
      />
    );
  }

  if (view === 'PICKER') {
    const options: { view: 'NEW_FSI' | 'NEW_GEMBA' | 'NEW_DFH'; icon: typeof ClipboardCheck; color: string; title: string; desc: string }[] = [
      { view: 'NEW_FSI', icon: ClipboardCheck, color: 'bg-psu-blue/10 text-psu-blue', title: t('inspection.pickerFsi'), desc: t('inspection.pickerFsiDesc') },
      { view: 'NEW_GEMBA', icon: Footprints, color: 'bg-psu-green/10 text-psu-green', title: t('inspection.pickerGemba'), desc: t('inspection.pickerGembaDesc') },
      { view: 'NEW_DFH', icon: Users, color: 'bg-psu-warning/10 text-psu-warning', title: t('inspection.pickerDfh'), desc: t('inspection.pickerDfhDesc') },
    ];
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between px-2">
          <div>
            <h2 className="text-xl font-bold tracking-tight text-psu-gray">{t('inspection.pickerTitle')}</h2>
            <p className="text-xs text-psu-gray/85 font-medium mt-0.5">{t('inspection.pickerSubtitle')}</p>
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {options.map(opt => (
            <button key={opt.view} onClick={() => setView(opt.view)} className="card text-left flex items-start gap-4 hover:border-psu-blue/20 transition-all active:scale-98">
              <div className={cn("w-12 h-12 rounded-2xl flex items-center justify-center shrink-0", opt.color)}>
                <opt.icon size={22} />
              </div>
              <div>
                <h4 className="text-sm font-bold text-psu-gray">{opt.title}</h4>
                <p className="text-xs text-psu-gray/85 font-medium mt-1">{opt.desc}</p>
              </div>
            </button>
          ))}
        </div>
        <button onClick={() => setView('LIST')} className="w-full py-3 text-psu-gray/85 font-black text-xs uppercase tracking-widest">
          {t('inspection.cancel')}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between px-2 md:justify-end">
        {/* On desktop this is reached through Supervisor/Manager
            Portal's DesktopShell, which already shows "Inspections" as
            the page title — this would just repeat it. */}
        <h2 className="text-xl font-bold tracking-tight text-psu-gray md:hidden">{t('inspection.historyTitle')}</h2>
        <button
          // Housekeeping only ever does Gemba Walk here, and Sport & Rec
          // only ever does Gym Inspection — both skip straight to their one
          // option instead of making them choose from a picker.
          onClick={() => setView(department === 'HOUSEKEEPING' ? 'NEW_GEMBA' : department === 'SPORT_RECREATION' ? 'NEW_GYM' : 'PICKER')}
          className="flex items-center gap-2 bg-psu-blue text-white px-4 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest shadow-lg shadow-psu-blue/20 active:scale-95 transition-all"
        >
          <Plus size={14} /> {t('inspection.newButton')}
        </button>
      </div>

      <SubmissionHistoryList
        submissions={myAudits}
        emptyIcon={<ClipboardList size={56} className="mx-auto" />}
        emptyLabel={t('inspection.noInspectionsYet')}
        renderRow={(s) => {
          const category = s.meta?.category || 'D';
          const icon = s.type === 'GEMBA_WALK' ? Footprints : s.type === 'DAILY_FOOD_HANDLER' ? Users : s.type === 'GYM_INSPECTION' ? Dumbbell : null;
          const typeLabel = s.type === 'GEMBA_WALK' ? t('inspection.pickerGemba') : s.type === 'DAILY_FOOD_HANDLER' ? t('inspection.pickerDfh') : s.type === 'GYM_INSPECTION' ? t('inspection.pickerGym') : t('inspection.pickerFsi');
          const defaultTitle = s.type === 'GEMBA_WALK' ? t('gemba.formTitle') : s.type === 'DAILY_FOOD_HANDLER' ? t('dfh.formTitle') : s.type === 'GYM_INSPECTION' ? t('gymInspection.formTitle') : t('inspection.formTitle');
          const scoreText = s.score !== undefined ? `${Math.round(s.score)}%` : '—';
          return (
            <div className="space-y-3">
              <div onClick={() => setSelected(s)} className="flex items-center justify-between cursor-pointer group">
                <div className="flex items-center gap-4 min-w-0">
                  <div className={cn(
                    "w-11 h-11 rounded-2xl flex items-center justify-center text-sm font-black shrink-0",
                    icon ? scoreColor(s.score) : CATEGORY_COLOR[category]
                  )}>
                    {icon ? (icon === Footprints ? <Footprints size={20} /> : icon === Dumbbell ? <Dumbbell size={20} /> : <Users size={20} />) : category}
                  </div>
                  <div className="min-w-0">
                    <h4 className="text-sm font-bold text-psu-gray truncate">{s.meta?.areaAudited || defaultTitle}</h4>
                    <p className="text-[10px] text-psu-gray/85 font-black uppercase tracking-widest mt-0.5">
                      {new Date(s.timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })} · {scoreText} · {typeLabel}
                      {/* Site shown once this view can span more than one
                          site — GENERAL_MANAGER by default, or anyone the
                          Admin gave a Site Access override to. */}
                      {(currentUser?.role === 'GENERAL_MANAGER' || currentUser?.assignedSites) && s.siteName ? ` · ${s.siteName}` : ''}
                    </p>
                    {/* Gemba Walk and Gym Inspection are the two types that
                        go through review — see this file's header comment —
                        so these are the only ones where a status badge is
                        worth showing here. */}
                    {(s.type === 'GEMBA_WALK' || s.type === 'GYM_INSPECTION') && s.status !== 'APPROVED' && (
                      <span className={cn(
                        "inline-block mt-1.5 text-[11px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full",
                        s.status === 'REJECTED' ? "text-psu-rejected bg-psu-rejected/10" : "text-psu-warning bg-psu-warning/10"
                      )}>
                        {s.status === 'REJECTED' ? t('common.rejected') : t('common.pending')}
                      </span>
                    )}
                    {s.wasApprovedBeforeEdit && (
                      <span className="inline-flex items-center gap-1 mt-1.5 ml-1.5 text-[11px] font-black uppercase tracking-widest text-psu-rejected bg-psu-rejected/10 px-2 py-0.5 rounded-full">
                        <Pencil size={10} /> {t('ops.signoff.editedAfterApproval')}
                      </span>
                    )}
                  </div>
                </div>
                <ChevronRight size={18} className="text-psu-gray/20 group-hover:text-psu-blue transition-colors shrink-0" />
              </div>
              {/* Delete is available on any of this inspector's own
                  filed audits, any type or status. Edit is Gemba Walk
                  only (see editingSubmission's comment above) and, like
                  every other portal's History tab, no longer gated to
                  REJECTED — editing an already-APPROVED Gemba Walk just
                  restarts its sign-off chain, same as a rejection-fix
                  always did. */}
              {s.userId === currentUser?.id && (
                <div className="pt-3 border-t border-psu-gray/5 space-y-2">
                  {s.status === 'REJECTED' && s.rejectionReason && (
                    <p className="text-xs text-psu-gray/85 font-medium">{s.rejectionReason}</p>
                  )}
                  <div className="flex gap-2">
                    {(s.type === 'GEMBA_WALK' || s.type === 'GYM_INSPECTION') && (
                      <button
                        onClick={(e) => { e.stopPropagation(); setEditingId(s.id); setView(s.type === 'GEMBA_WALK' ? 'NEW_GEMBA' : 'NEW_GYM'); }}
                        className="flex-1 flex items-center justify-center gap-2 py-3 bg-psu-blue text-white rounded-xl font-black text-[10px] uppercase tracking-widest active:scale-95 transition-all"
                      >
                        <Pencil size={14} /> {t('ops.signoff.editAndResubmit')}
                      </button>
                    )}
                    <button
                      onClick={(e) => { e.stopPropagation(); setDeleteTargetId(s.id); }}
                      aria-label={t('confirmDelete.removeButton')}
                      className="px-4 py-3 bg-psu-rejected/10 text-psu-rejected rounded-xl active:scale-95 transition-all"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        }}
      />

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

// Subscribes to the store itself (store/useStore.tsx): redrawn only when
// the fields it shows change.
export const InspectionsTab = ownStore(InspectionsTabView);

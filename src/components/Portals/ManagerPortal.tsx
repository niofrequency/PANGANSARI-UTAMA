import React, { useState } from 'react';
import { useBadgedIcon, useOpenOpsLogsSignal, useOpenTabSignal } from '../BadgedIcon';
import { useAppStore } from '../../store/useAppStore';
import { OpsDashboard } from '../Dashboard/OpsDashboard';
import { LayoutDashboard, ClipboardCheck, ClipboardList, History, ListTodo, Users, MessageCircle, MessageSquareWarning } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { cn } from '../../utils/cn';
import { useTranslation } from '../../i18n/LanguageContext';
import { InspectionsTab } from '../Inspections/InspectionsTab';
import { OpsLogsTab } from '../OpsLogs/OpsLogsTab';
import { CorrectiveActionsTab } from '../CorrectiveActions/CorrectiveActionsTab';
import { userCanSeeSite } from '../../lib/siteScope';
import { DesktopShell } from '../DesktopShell';
import { UserManagementPanel } from '../Admin/UserManagementPanel';
import { FieldReportsTab } from '../FieldReports/FieldReportsTab';
import { ChatTab, useChatTab, useOpenChatSignal } from '../Chat/ChatTab';
import { ChecksTab, MissedChecksBanner, useOpenChecksSignal } from '../Checks/ChecksTab';
import { ExportPanel } from '../Export/ExportPanel';
import { TrendsPanel } from '../Dashboard/TrendsPanel';
import { AlarmClock, ListChecks } from 'lucide-react';
import { ChecklistsTab } from '../Checklists/ChecklistsTab';

// The daily Housekeeping/Food Safety Escalations queue used to live here
// as its own tab with a single Approve/Deny action, separate from Ops
// Logs' named sign-off chains. It's been merged into Ops Logs (see
// OpsLogsTab.tsx / opsLogsCatalog.ts's SIGNOFF_CHAINS): every submission
// — including Gemba Walk — now goes through a chain, with the same
// Stamp/Reject actions in one place, instead of two review screens for
// what a Manager experiences as the same job. OpsLogsTab already handles
// GENERAL_MANAGER seeing both departments (below), so nothing else here
// needed to change to absorb Escalations' old scope.
type PortalTab = 'DASHBOARD' | 'OPS_LOGS' | 'HISTORY' | 'ACTIONS' | 'INSPECTIONS' | 'USERS' | 'ISSUES' | 'CHAT' | 'CHECKS' | 'CHECKLISTS';

export function ManagerPortal({ store }: { store: ReturnType<typeof useAppStore> }) {
  const { t } = useTranslation();
  const { currentUser, submissions, warnings, sites, users } = store;
  // GENERAL_MANAGER is site-wide leadership (GM, Deputy GM, HR & GA, COC,
  // SPCS, etc.) — it sits above both departments rather than inside one,
  // so it gets the Food Safety Manager's Inspections access *and* both
  // departments' Ops Logs queue, below.
  const isGeneralManager = currentUser?.role === 'GENERAL_MANAGER';
  const isFoodSafety = currentUser?.role === 'FOOD_SAFETY_MANAGER' || isGeneralManager;
  const [activeTab, setActiveTab] = useState<PortalTab>('DASHBOARD');
  const chatTab = useChatTab(store);
  useOpenChatSignal(() => setActiveTab('CHAT'));
  useOpenChecksSignal(() => setActiveTab('CHECKS'));
  useOpenOpsLogsSignal(() => setActiveTab('OPS_LOGS'));
  useOpenTabSignal('reports', () => setActiveTab('ISSUES'));
  useOpenTabSignal('actions', () => setActiveTab('ACTIONS'));
  const reportsIcon = useBadgedIcon(MessageSquareWarning, store.openReportsCount);
  const actionsIcon = useBadgedIcon(ListTodo, store.actionsToVerifyCount);
  const opsLogsIcon = useBadgedIcon(ClipboardList, store.reviewQueueCount);
  // GM covers both departments; the department Managers only see their own.
  const checksDepartment = isGeneralManager ? undefined : currentUser?.role === 'FOOD_SAFETY_MANAGER' ? 'FOOD_SAFETY' as const : 'HOUSEKEEPING' as const;

  // The Dashboard tab used to get the raw, unfiltered store data — every
  // site's submissions, blended together, regardless of who was looking at
  // it. That meant a Housekeeping Manager at one site saw every other
  // site's scores too, not just their own, even though the review queue
  // was already correctly site-scoped. Same site scope, minus the
  // department filter (the Dashboard's whole point is one combined score,
  // not split by department yet — see the note in the system-map
  // artifact).
  const dashboardSubmissions = submissions.filter(s => userCanSeeSite(currentUser, s.siteId));
  const dashboardSites = sites.filter(s => userCanSeeSite(currentUser, s.id));
  // Warning has no siteId of its own (see types.ts) — it's tied to a
  // technician, so their site has to be looked up via the user list
  // instead of read straight off the warning.
  const dashboardWarnings = warnings.filter(w => userCanSeeSite(currentUser, users.find(u => u.id === w.technicianId)?.site));

  const tabs = [
    { id: 'DASHBOARD' as const, icon: LayoutDashboard, label: t('manager.tabAnalytics') },
    { id: 'OPS_LOGS' as const, icon: opsLogsIcon, label: t('ops.tabTitle') },
    { id: 'CHECKS' as const, icon: AlarmClock, label: t('checks.tabTitle') },
    // Custom checklists for their teams — made by hand or drafted by the
    // AI assistant (Checklists/ChecklistsTab.tsx).
    { id: 'CHECKLISTS' as const, icon: ListChecks, label: t('checklists.tabTitle') },
    { id: 'HISTORY' as const, icon: History, label: t('ops.historySectionTitle') },
    { id: 'ACTIONS' as const, icon: actionsIcon, label: t('correctiveAction.tabTitle') },
    // Issues reported from the wrench icon (ReportIssueButton) — the same
    // queue Supervisors work, so Managers see every reported problem too.
    { id: 'ISSUES' as const, icon: reportsIcon, label: t('fieldReport.tabTitle') },
    { id: 'CHAT' as const, icon: chatTab.icon, label: chatTab.label },
    ...(isFoodSafety ? [{ id: 'INSPECTIONS' as const, icon: ClipboardCheck, label: t('inspection.tabTitle') }] : []),
    // Personnel management — same tool as the Admin Portal's Personnel
    // tab, minus anything touching ADMIN accounts (see
    // UserManagementPanel's canManageAdmins).
    { id: 'USERS' as const, icon: Users, label: t('manager.tabUsers') },
  ];

  const activeTabLabel = tabs.find(tab => tab.id === activeTab)?.label ?? '';

  return (
    <div className="space-y-6">
      {/* Mobile pill tab bar — unchanged, just hidden once the sidebar
          below takes over at md+. */}
      <div className="hidden">
        {tabs.map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as PortalTab)}
            className={cn(
              "flex-1 min-w-[72px] shrink-0 flex flex-col items-center justify-center gap-1 py-3 px-1 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all",
              activeTab === tab.id 
                ? "bg-psu-gray text-white shadow-md shadow-psu-gray/20" 
                : "text-psu-gray/85 hover:text-psu-gray"
            )}
          >
            <tab.icon size={18} />
            {tab.label}
          </button>
        ))}
      </div>

      <DesktopShell navItems={tabs} activeId={activeTab} onNav={(id) => setActiveTab(id as PortalTab)} title={activeTabLabel}>
      <AnimatePresence mode="wait">
        {activeTab === 'DASHBOARD' && (
          <motion.div
            key="dashboard"
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.98 }}
          >
            {/* This used to sit next to a gear-icon "Settings" button that
                had no onClick at all — dead decoration left over from an
                early scaffold, not a feature anyone could ever open.
                There's no dashboard-level settings concept anywhere else
                in the app to wire it to (language/account/logout already
                live in the header — see Layout.tsx), so it's removed
                rather than left to silently do nothing when tapped. */}
            {/* DesktopShell already shows a page title at md+ (from the
                nav item's own label) — this mobile-only title would
                otherwise double up with it. */}
            <div className="mb-6"><MissedChecksBanner store={store} department={checksDepartment} onOpen={() => setActiveTab('CHECKS')} /></div>
            <OpsDashboard store={store} onNavigate={(to) => setActiveTab(
              to === 'opslogs' ? 'OPS_LOGS' : to === 'history' ? 'HISTORY' : to === 'checks' ? 'CHECKS' : to === 'reports' ? 'ISSUES' : 'ACTIONS')} />
            <div className="mt-8"><TrendsPanel store={store} department={checksDepartment} /></div>
          </motion.div>
        )}

        {activeTab === 'CHECKLISTS' && (
          <motion.div key="checklists" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }}>
            <ChecklistsTab store={store} />
          </motion.div>
        )}

        {activeTab === 'CHECKS' && (
          <motion.div key="checks" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }}>
            <ChecksTab store={store} department={checksDepartment} canEdit />
          </motion.div>
        )}

        {activeTab === 'INSPECTIONS' && isFoodSafety && (
          <motion.div
            key="inspections"
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.98 }}
            className="space-y-8"
          >
            <InspectionsTab store={store} department="FOOD_SAFETY" />
            {/* Gym Inspection never reaches a manager-tier queue on its own
                — it's a single-step Supervisor review, with no Sport
                Manager role to escalate to (see types.ts's UserRole
                comment) — so without this, GENERAL_MANAGER would have no
                visibility into it at all despite otherwise sitting above
                every department. FOOD_SAFETY_MANAGER doesn't get this: a
                department Manager still only sees their own department. */}
            {isGeneralManager && (
              <div className="space-y-3">
                <h3 className="text-[10px] font-black text-psu-gray/85 uppercase tracking-[0.2em] px-2">{t('roles.SPORT_SUPERVISOR')}</h3>
                <InspectionsTab store={store} department="SPORT_RECREATION" />
              </div>
            )}
          </motion.div>
        )}

        {activeTab === 'OPS_LOGS' && (
          <motion.div
            key="ops-logs"
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.98 }}
            className="space-y-8"
          >
            {/* GENERAL_MANAGER sits above both departments (same exception
                as Escalations/Dashboard above) — sees both departments'
                ops logs, not just one. HOUSEKEEPING_MANAGER and
                FOOD_SAFETY_MANAGER each only see their own. */}
            {(isGeneralManager || !isFoodSafety) && (
              <div className="space-y-3">
                {isGeneralManager && <h3 className="text-[10px] font-black text-psu-gray/85 uppercase tracking-[0.2em] px-2">{t('roles.HOUSEKEEPING_MANAGER')}</h3>}
                <OpsLogsTab store={store} department="HOUSEKEEPING" tier="manager" mode="queueOnly" />
              </div>
            )}
            {isFoodSafety && (
              <div className="space-y-3">
                {isGeneralManager && <h3 className="text-[10px] font-black text-psu-gray/85 uppercase tracking-[0.2em] px-2">{t('roles.FOOD_SAFETY_MANAGER')}</h3>}
                <OpsLogsTab store={store} department="FOOD_SAFETY" tier="manager" mode="queueOnly" />
              </div>
            )}
          </motion.div>
        )}

        {activeTab === 'HISTORY' && (
          <motion.div
            key="history"
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.98 }}
            className="space-y-8"
          >
            <ExportPanel store={store} department={checksDepartment} />
            {/* Same department split as Ops Logs above — a General
                Manager gets both departments' History, one below the
                other; a department Manager only gets their own. */}
            {(isGeneralManager || !isFoodSafety) && (
              <div className="space-y-3">
                {isGeneralManager && <h3 className="text-[10px] font-black text-psu-gray/85 uppercase tracking-[0.2em] px-2">{t('roles.HOUSEKEEPING_MANAGER')}</h3>}
                <OpsLogsTab store={store} department="HOUSEKEEPING" tier="manager" mode="historyOnly" />
              </div>
            )}
            {isFoodSafety && (
              <div className="space-y-3">
                {isGeneralManager && <h3 className="text-[10px] font-black text-psu-gray/85 uppercase tracking-[0.2em] px-2">{t('roles.FOOD_SAFETY_MANAGER')}</h3>}
                <OpsLogsTab store={store} department="FOOD_SAFETY" tier="manager" mode="historyOnly" />
              </div>
            )}
          </motion.div>
        )}

        {activeTab === 'ACTIONS' && (
          <motion.div
            key="actions"
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.98 }}
          >
            <CorrectiveActionsTab store={store} department={isFoodSafety ? 'FOOD_SAFETY' : 'HOUSEKEEPING'} isGeneralManager={isGeneralManager} />
          </motion.div>
        )}

        {activeTab === 'ISSUES' && (
          <motion.div
            key="issues"
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.98 }}
            className="space-y-8"
          >
            {(isGeneralManager || !isFoodSafety) && (
              <div className="space-y-3">
                {isGeneralManager && <h3 className="text-[10px] font-black text-psu-gray/85 uppercase tracking-[0.2em] px-2">{t('roles.HOUSEKEEPING_MANAGER')}</h3>}
                <FieldReportsTab store={store} department="HOUSEKEEPING" />
              </div>
            )}
            {isFoodSafety && (
              <div className="space-y-3">
                {isGeneralManager && <h3 className="text-[10px] font-black text-psu-gray/85 uppercase tracking-[0.2em] px-2">{t('roles.FOOD_SAFETY_MANAGER')}</h3>}
                <FieldReportsTab store={store} department="FOOD_SAFETY" />
              </div>
            )}
          </motion.div>
        )}

        {activeTab === 'CHAT' && (
          <motion.div key="chat" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.98 }}>
            <ChatTab store={store} />
          </motion.div>
        )}

        {activeTab === 'USERS' && (
          <motion.div
            key="users"
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.98 }}
          >
            <UserManagementPanel store={store} canManageAdmins={false} />
          </motion.div>
        )}
      </AnimatePresence>
      </DesktopShell>
    </div>
  );
}

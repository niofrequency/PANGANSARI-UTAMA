import React, { useState, useEffect } from 'react';
import type { Warning } from '../../types';
import { LayoutDashboard } from 'lucide-react';
import { OpsDashboard } from '../Dashboard/OpsDashboard';
import { useBadgedIcon, useOpenOpsLogsSignal, useOpenTabSignal } from '../BadgedIcon';
import { useAppStore } from '../../store/useAppStore';
import { AlertTriangle, ClipboardCheck, History, ListChecks, ListTodo, MessageSquareWarning, MessageCircle } from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import { cn } from '../../utils/cn';
import { useTranslation } from '../../i18n/LanguageContext';
import { InspectionsTab } from '../Inspections/InspectionsTab';
import { MyChecklists } from '../Checklists/MyChecklists';
import { OpsLogsTab } from '../OpsLogs/OpsLogsTab';
import { FieldReportsTab } from '../FieldReports/FieldReportsTab';
import { ChatTab, useChatTab, useOpenChatSignal } from '../Chat/ChatTab';
import { ChecksTab, MissedChecksBanner, useOpenChecksSignal } from '../Checks/ChecksTab';
import { ExportPanel } from '../Export/ExportPanel';
import { AlarmClock } from 'lucide-react';
import { CorrectiveActionsTab } from '../CorrectiveActions/CorrectiveActionsTab';
import { Modal } from '../Modal';
import { DesktopShell } from '../DesktopShell';

interface SupervisorPortalProps {
  store: ReturnType<typeof useAppStore>;
  // Scan-to-Job (deepLink.ts): a Food Safety Supervisor's "ops_logs" QR
  // just needs to land them on the Ops Logs tab — see PSU_QR_JobDeepLink_
  // PRD.md's Users table. The QR carries no site (see deepLink.ts's file
  // header), so there's nothing to block on; onDeepLinkHandled clears the
  // pending job once they've landed (there's no single form submit to
  // wait for — the whole tab is the destination).
  startTab?: 'OPS_LOGS';
  onDeepLinkHandled?: () => void;
}

// The daily Housekeeping/Food Safety Field Queue used to live here as its
// own tab with a single Approve/Reject action, separate from Ops Logs'
// named sign-off chains. It's been merged into Ops Logs (see
// OpsLogsTab.tsx / opsLogsCatalog.ts's SIGNOFF_CHAINS): every submission
// now goes through a chain — some are just one step long — with the same
// Stamp/Reject actions in one place, instead of two different review
// screens for what a Supervisor experiences as the same job.
type PortalTab = 'OPS_LOGS' | 'DASHBOARD' | 'HISTORY' | 'REPORTS' | 'ACTIONS' | 'INSPECTIONS' | 'CHAT' | 'CHECKS';

export function SupervisorPortal({ store, startTab, onDeepLinkHandled }: SupervisorPortalProps) {
  const { t } = useTranslation();
  const { currentUser, addWarning, users } = store;
  const isFoodSafety = currentUser?.role === 'FOOD_SAFETY_SUPERVISOR' || currentUser?.role === 'FOOD_SAFETY_LEADHAND';
  // Leadhands share this portal for the "Checked by" step but don't do
  // inspections, action items or warnings — those stay with Supervisors.
  const isLeadhand = currentUser?.role === 'HOUSEKEEPING_LEADHAND' || currentUser?.role === 'FOOD_SAFETY_LEADHAND';
  // Sport & Recreation has no Ops Log form of its own and no "something's
  // broken" Field Reports wiring yet — just Gym Inspection (Inspections
  // tab) and the Corrective Actions it can spawn on a non-conformity, so
  // its tab set is trimmed to those two instead of the full set below.
  const isSport = currentUser?.role === 'SPORT_SUPERVISOR';
  const department = isSport ? 'SPORT_RECREATION' as const : isFoodSafety ? 'FOOD_SAFETY' as const : 'HOUSEKEEPING' as const;
  const [activeTab, setActiveTab] = useState<PortalTab>(startTab ?? (isSport ? 'INSPECTIONS' : 'OPS_LOGS'));
  const chatTab = useChatTab(store);
  useOpenChatSignal(() => setActiveTab('CHAT'));
  useOpenChecksSignal(() => setActiveTab('CHECKS'));
  // Sport has no Ops Logs tab: its review queue sits on Inspections.
  useOpenOpsLogsSignal(() => setActiveTab(isSport ? 'INSPECTIONS' : 'OPS_LOGS'));
  useOpenTabSignal('reports', () => setActiveTab('REPORTS'));
  useOpenTabSignal('actions', () => setActiveTab(isLeadhand ? 'OPS_LOGS' : 'ACTIONS'));
  const inspectionsIcon = useBadgedIcon(ClipboardCheck, isSport ? store.reviewQueueCount : 0);
  const reportsIcon = useBadgedIcon(MessageSquareWarning, store.openReportsCount);
  const actionsIcon = useBadgedIcon(ListTodo, store.actionsToVerifyCount);
  const opsLogsIcon = useBadgedIcon(ListChecks, store.reviewQueueCount);
  const [showWarningDialog, setShowWarningDialog] = useState(false);
  const [warningData, setWarningData] = useState({ userId: '', reason: '', severity: 'LOW' as Warning['severity'] });

  // A QR only ever gets someone to the right tab — once they're here, the
  // job is done. There's no discrete submit event to wait for, unlike the
  // Technician's fridge/core entries.
  useEffect(() => {
    if (startTab === 'OPS_LOGS') {
      setActiveTab('OPS_LOGS');
      onDeepLinkHandled?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startTab]);

  const handleIssueWarning = () => {
    // .trim() matters here specifically because this reason becomes a
    // permanent mark on someone's record.
    if (!warningData.userId || !warningData.reason.trim()) return;
    const tech = users.find(u => u.id === warningData.userId);
    addWarning({
      technicianId: warningData.userId,
      technicianName: tech?.name || 'Unknown',
      supervisorId: currentUser!.id,
      reason: warningData.reason.trim(),
      severity: warningData.severity,
      timestamp: new Date().toISOString()
    });
    setShowWarningDialog(false);
    setWarningData({ userId: '', reason: '', severity: 'LOW' });
  };

  const tabs = isSport
    ? [
        { id: 'INSPECTIONS' as const, icon: inspectionsIcon, label: t('inspection.tabTitle') },
        { id: 'ACTIONS' as const, icon: actionsIcon, label: t('correctiveAction.tabTitle') },
        { id: 'CHAT' as const, icon: chatTab.icon, label: chatTab.label },
      ]
    : [
        { id: 'OPS_LOGS' as const, icon: opsLogsIcon, label: t('ops.tabTitle') },
        { id: 'DASHBOARD' as const, icon: LayoutDashboard, label: t('dash.tab') },
        { id: 'HISTORY' as const, icon: History, label: t('ops.historySectionTitle') },
        { id: 'CHECKS' as const, icon: AlarmClock, label: t('checks.tabTitle') },
        { id: 'REPORTS' as const, icon: reportsIcon, label: t('fieldReport.tabTitle') },
        ...(isLeadhand ? [] : [
          { id: 'ACTIONS' as const, icon: actionsIcon, label: t('correctiveAction.tabTitle') },
          // Housekeeping Supervisor gets this too now, restricted to Gemba
          // Walk's Section A only — see InspectionsTab.tsx.
          { id: 'INSPECTIONS' as const, icon: ClipboardCheck, label: t('inspection.tabTitle') },
        ]),
        { id: 'CHAT' as const, icon: chatTab.icon, label: chatTab.label },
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
            onClick={() => setActiveTab(tab.id)}
            className={cn(
              "flex-1 min-w-[72px] shrink-0 flex flex-col items-center justify-center gap-1 py-3 px-1 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all",
              activeTab === tab.id
                ? "bg-psu-blue text-white shadow-md shadow-psu-blue/20"
                : "text-psu-gray/85 hover:text-psu-gray"
            )}
          >
            <tab.icon size={18} />
            {tab.label}
          </button>
        ))}
      </div>

      <DesktopShell navItems={tabs} activeId={activeTab} onNav={(id) => setActiveTab(id as PortalTab)} title={activeTabLabel}>
      {activeTab === 'INSPECTIONS' && !isLeadhand && (
        isSport ? (
          // Sport has no fillable Ops Log form and no Sport Manager tier
          // to escalate to (see this file's header comment), so Gym
          // Inspection's one-step "Supervisor reviews" chain is stamped
          // right here — stacked above the Attendant/Supervisor's own
          // Inspections browse-and-fill list — instead of under a
          // separate "Ops Logs" tab that would otherwise have nothing
          // else in it. See opsLogsCatalog.ts's GYM_INSPECTION chain.
          <div className="space-y-8">
            <OpsLogsTab store={store} department="SPORT_RECREATION" tier="supervisor" mode="queueOnly" />
            <ExportPanel store={store} department="SPORT_RECREATION" />
            <InspectionsTab store={store} department={department} />
          </div>
        ) : (
          <InspectionsTab store={store} department={department} />
        )
      )}

      {activeTab === 'DASHBOARD' && (
        <OpsDashboard store={store} onNavigate={(to) => setActiveTab(
          to === 'opslogs' ? 'OPS_LOGS' : to === 'history' ? 'HISTORY' : to === 'checks' ? 'CHECKS' : to === 'reports' ? 'REPORTS' : isLeadhand ? 'OPS_LOGS' : 'ACTIONS')} />
      )}

      {activeTab === 'OPS_LOGS' && (
        <div className="space-y-6">
          {/* Sport has no scheduled-check (OPS_LOG_DEFS) forms at all, so
              its tabs array above never includes OPS_LOGS/HISTORY/CHECKS —
              this branch is unreachable for a Sport Supervisor, hence the
              narrower cast these three Missed-Checks/Export components
              still expect. */}
          <MissedChecksBanner store={store} department={department as 'HOUSEKEEPING' | 'FOOD_SAFETY'} onOpen={() => setActiveTab('CHECKS')} />
          <MyChecklists store={store} />
          <OpsLogsTab store={store} department={department} tier="supervisor" mode="queueOnly" />
        </div>
      )}

      {activeTab === 'CHECKS' && <ChecksTab store={store} department={department as 'HOUSEKEEPING' | 'FOOD_SAFETY'} canEdit={false} />}

      {activeTab === 'HISTORY' && (
        <div className="space-y-6">
          <ExportPanel store={store} department={department} />
          <OpsLogsTab store={store} department={department} tier="supervisor" mode="historyOnly" />
        </div>
      )}

      {activeTab === 'REPORTS' && (
        <FieldReportsTab store={store} department={department} />
      )}

      {activeTab === 'CHAT' && <ChatTab store={store} />}

      {activeTab === 'ACTIONS' && !isLeadhand && (
        <CorrectiveActionsTab store={store} department={department} />
      )}

      {/* Not tied to any one tab — a Food Safety Supervisor can flag a
          Technician's pattern of bad behavior any time, independent of
          reviewing today's submissions. */}
      {isFoodSafety && !isLeadhand && (
        <button
          onClick={() => setShowWarningDialog(true)}
          className="w-full flex items-center justify-center gap-3 py-4 border-2 border-dashed border-psu-warning/30 text-psu-warning rounded-2xl font-black text-xs uppercase tracking-widest hover:bg-psu-warning/5 transition-all"
        >
          <AlertTriangle size={18} />
          {t('supervisorHK.issueWarning')}
        </button>
      )}
      </DesktopShell>

      {/* Warning Dialog */}
      <AnimatePresence>
        {showWarningDialog && (
          <Modal size="sm" backdropClassName="bg-black/60 backdrop-blur-sm p-4" boxClassName="rounded-3xl p-6">
              <h3 className="text-lg font-black text-psu-gray mb-4 flex items-center gap-2">
                <AlertTriangle className="text-psu-warning" size={20} />
                {t('supervisorHK.warningDialogTitle')}
              </h3>

              <div className="space-y-4">
                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase mb-1 tracking-widest">{t('supervisorHK.selectPerson')}</label>
                  <select
                    value={warningData.userId}
                    onChange={(e) => setWarningData(p => ({ ...p, userId: e.target.value }))}
                    className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold"
                  >
                    <option value="">{t('supervisorHK.choosePerson')}</option>
                    {/* Per the brief, only a Food Safety Supervisor warns, and only a technician — this dialog only renders for isFoodSafety, so this list is Food Safety Technicians alone, not Housekeepers. */}
                    {users.filter(u => u.role === 'FOOD_SAFETY_TECHNICIAN').map(u => (
                      <option key={u.id} value={u.id}>{u.name} ({u.role})</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase mb-1 tracking-widest">{t('supervisorHK.severity')}</label>
                  <div className="flex gap-2">
                    {[
                      { level: 'LOW', label: t('supervisorHK.severityLow') },
                      { level: 'MEDIUM', label: t('supervisorHK.severityMedium') },
                      { level: 'HIGH', label: t('supervisorHK.severityHigh') },
                    ].map(({ level, label }) => (
                      <button
                        key={level}
                        onClick={() => setWarningData(p => ({ ...p, severity: level as Warning['severity'] }))}
                        className={cn(
                          "flex-1 py-2 rounded-lg text-[10px] font-black transition-all",
                          warningData.severity === level ? "bg-psu-warning text-white" : "bg-slate-100 text-slate-400"
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase mb-1 tracking-widest">{t('supervisorHK.reasonLabel')}</label>
                  <textarea
                    value={warningData.reason}
                    onChange={(e) => setWarningData(p => ({ ...p, reason: e.target.value }))}
                    className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-sm h-20"
                    placeholder={t('supervisorHK.reasonPlaceholder')}
                  />
                </div>

                <div className="flex gap-3 pt-2">
                  <button onClick={() => setShowWarningDialog(false)} className="flex-1 py-3 text-slate-400 font-bold text-xs">{t('common.cancel')}</button>
                  <button
                    onClick={handleIssueWarning}
                    disabled={!warningData.userId || !warningData.reason.trim()}
                    className="flex-1 py-3 bg-psu-warning text-white rounded-xl font-black text-xs disabled:opacity-50"
                  >
                    {t('supervisorHK.issueWarning')}
                  </button>
                </div>
              </div>
          </Modal>
        )}
      </AnimatePresence>
    </div>
  );
}

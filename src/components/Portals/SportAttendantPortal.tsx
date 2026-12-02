import { useState } from 'react';
import { useAppStore } from '../../store/useAppStore';
import { TrainingsTab } from '../TrainingsTab';
import { ClipboardList, GraduationCap, ListTodo, Undo2 as RejectedIcon } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { cn } from '../../utils/cn';
import { useTranslation } from '../../i18n/LanguageContext';
import { InspectionsTab } from '../Inspections/InspectionsTab';
import { CorrectiveActionsTab } from '../CorrectiveActions/CorrectiveActionsTab';
import { RejectedLogsTab, useRejectedCount } from './RejectedLogsTab';
import { ChatTab, useChatTab, useOpenChatSignal } from '../Chat/ChatTab';
import { useBadgedIcon, useOpenTabSignal } from '../BadgedIcon';
import { useFixEditor } from '../../lib/fixEditors';

interface SportAttendantPortalProps {
  store: ReturnType<typeof useAppStore>;
}

type Tab = 'TASKS' | 'REJECTED' | 'ACTIONS' | 'CHAT' | 'TRAINING';

// Sport & Recreation's frontline portal. The Camp Gym Inspection lives in
// InspectionsTab (new inspection + this Attendant's own history, Edit &
// resend, Delete). Same tab set as the other frontline portals:
//   • Sent back — inspections the Supervisor returned, with the comment;
//   • Action items — assigned to me, plus the ones I raised from a
//     non-conformity (I verify those once they are marked done);
//   • Chat — with my Sport Supervisor (lib/chatPolicy.ts);
//   • Training.
export function SportAttendantPortal({ store }: SportAttendantPortalProps) {
  const { t } = useTranslation();
  const { currentUser, trainings, completeTraining } = store;
  const [activeTab, setActiveTab] = useState<Tab>('TASKS');
  // "Edit & resend" from the fix page / Sent back tab works from any tab:
  // switch to the inspections and open that one.
  const [openEdit, setOpenEdit] = useState<{ id: string; type: string } | null>(null);
  useFixEditor(
    (s) => s.type === 'GYM_INSPECTION' && s.userId === currentUser?.id,
    (s) => { setActiveTab('TASKS'); setOpenEdit({ id: s.id, type: s.type }); },
  );
  const rejectedCount = useRejectedCount(store);
  const rejectedIcon = useBadgedIcon(RejectedIcon, rejectedCount);
  const actionsIcon = useBadgedIcon(ListTodo, store.myOpenActionsCount + store.actionsToVerifyCount);
  useOpenTabSignal('actions', () => setActiveTab('ACTIONS'));
  const chatTab = useChatTab(store);
  useOpenChatSignal(() => setActiveTab('CHAT'));

  const tabs = [
    { id: 'TASKS' as const, icon: ClipboardList, label: t('housekeeper.tabTasks') },
    { id: 'REJECTED' as const, icon: rejectedIcon, label: t('rejectedTab.tab') },
    { id: 'ACTIONS' as const, icon: actionsIcon, label: t('correctiveAction.tabTitle') },
    { id: 'CHAT' as const, icon: chatTab.icon, label: chatTab.label },
    { id: 'TRAINING' as const, icon: GraduationCap, label: t('housekeeper.tabTraining') },
  ];

  return (
    <div className="space-y-6">
      <div className="flex overflow-x-auto no-scrollbar bg-white rounded-2xl p-1.5 shadow-sm border border-psu-gray/5 md:max-w-3xl md:mx-auto">
        {tabs.map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={cn(
              "flex-1 min-w-[64px] flex flex-col items-center justify-center gap-1 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all",
              activeTab === tab.id ? "bg-psu-green text-white shadow-md shadow-psu-green/20" : "text-psu-gray/40 hover:text-psu-gray"
            )}
          >
            <tab.icon size={18} />
            {tab.label}
          </button>
        ))}
      </div>

      <AnimatePresence mode="wait">
        {activeTab === 'TASKS' && (
          <motion.div key="tasks" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.98 }} className="md:max-w-3xl md:mx-auto">
            <InspectionsTab store={store} department="SPORT_RECREATION" openEditId={openEdit} onOpenEditHandled={() => setOpenEdit(null)} />
          </motion.div>
        )}

        {activeTab === 'REJECTED' && (
          <motion.div key="rejected" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.98 }} className="md:max-w-3xl md:mx-auto">
            <RejectedLogsTab store={store} />
          </motion.div>
        )}

        {activeTab === 'ACTIONS' && (
          <motion.div key="actions" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.98 }} className="md:max-w-3xl md:mx-auto">
            <CorrectiveActionsTab store={store} department="SPORT_RECREATION" canCreate={false} />
          </motion.div>
        )}

        {activeTab === 'CHAT' && (
          <motion.div key="chat" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.98 }} className="md:max-w-3xl md:mx-auto">
            <ChatTab store={store} />
          </motion.div>
        )}

        {activeTab === 'TRAINING' && (
          <motion.div key="training" initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 10 }} className="md:max-w-3xl md:mx-auto">
            <h2 className="text-lg font-black text-psu-gray mb-4">{t('housekeeper.trainingTitle')}</h2>
            <TrainingsTab trainings={trainings} userId={currentUser?.id || ''} onComplete={(id) => completeTraining(currentUser?.id || '', id)} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

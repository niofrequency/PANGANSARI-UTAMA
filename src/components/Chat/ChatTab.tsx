import { useEffect, useMemo, useRef, useState } from 'react';
import { Bell, BellOff, Check, ChevronLeft, LucideIcon, MessageCircle, Pencil, Search, Send, Trash2, X } from 'lucide-react';
import { Modal } from '../Modal';
import { pushState, registerPush, PushState } from '../../lib/pushNotifications';
import { useAppStore } from '../../store/useAppStore';
import { useTranslation } from '../../i18n/LanguageContext';
import { chatContacts, canStillEdit } from '../../lib/chatPolicy';
import { toast } from 'sonner';
import { isFirebaseConfigured } from '../../lib/firebase';
import { cn } from '../../utils/cn';
import { User } from '../../types';
import { ownStore } from '../../store/useStore';

type Store = ReturnType<typeof useAppStore>;

// Unread messages addressed to the signed-in user — drives the Chat tab's
// badge in every portal.
export function useUnreadChatCount(store: Store): number {
  return store.unreadChatCount;
}

function timeLabel(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  return d.toDateString() === today.toDateString()
    ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString([], { day: 'numeric', month: 'short' });
}

// In-app chat. Who appears as a contact comes from lib/chatPolicy.ts:
// Managers <-> Supervisors, Supervisors <-> frontline staff (Technicians,
// Housekeepers, Janitors, Laundry), frontline only with Supervisors.
function ChatTabView({ store }: { store: Store }) {
  const { t } = useTranslation();
  const { currentUser, users, messages, sendChatMessage, markConversationRead, editChatMessage, deleteChatMessageForEveryone, hideChatMessagesForMe } = store;
  const [activeId, setActiveId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState('');
  const bottomRef = useRef<HTMLDivElement>(null);
  const [push, setPush] = useState<PushState | null>(null);
  useEffect(() => { pushState().then(setPush).catch(() => setPush('unsupported')); }, []);
  const enablePush = async () => {
    if (!currentUser) return;
    setPush(await registerPush(currentUser.id, currentUser.email, true));
  };

  // Firebase mode: an invited account that never logged in has no real
  // uid yet (its id is still its email) — it can't receive messages.
  const contacts = useMemo(() => {
    if (!currentUser) return [];
    return chatContacts(currentUser, users).filter(u => !isFirebaseConfigured || !u.id.includes('@'));
  }, [currentUser, users]);

  const byContact = useMemo(() => {
    const map = new Map<string, { last?: typeof messages[number]; unread: number }>();
    if (!currentUser) return map;
    for (const m of messages) {
      const other = m.fromId === currentUser.id ? m.toId : m.fromId;
      const entry = map.get(other) || { unread: 0 };
      if (!entry.last || m.createdAt > entry.last.createdAt) entry.last = m;
      if (m.toId === currentUser.id && !m.read && !m.deleted) entry.unread++;
      map.set(other, entry);
    }
    return map;
  }, [messages, currentUser]);

  const sortedContacts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return contacts
      .filter(u => !q || u.name.toLowerCase().includes(q))
      .sort((a, b) => {
        const la = byContact.get(a.id)?.last?.createdAt || '';
        const lb = byContact.get(b.id)?.last?.createdAt || '';
        return lb.localeCompare(la) || a.name.localeCompare(b.name);
      });
  }, [contacts, byContact, search]);

  const active: User | undefined = contacts.find(u => u.id === activeId);
  const thread = useMemo(() => {
    if (!currentUser || !active) return [];
    return messages
      .filter(m => (m.fromId === currentUser.id && m.toId === active.id) || (m.fromId === active.id && m.toId === currentUser.id))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }, [messages, currentUser, active]);

  // Opening a conversation (or a new message arriving in it) marks it read.
  useEffect(() => {
    if (active) markConversationRead(active.id);
    bottomRef.current?.scrollIntoView({ block: 'end' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active?.id, thread.length]);

  // Tap a message to show its actions; editingId puts the composer into
  // "edit this message" mode.
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  useEffect(() => { setMenuFor(null); setEditingId(null); }, [active?.id]);

  const startEdit = (id: string, text: string) => {
    setEditingId(id);
    setDraft(text);
    setMenuFor(null);
  };
  const cancelEdit = () => {
    setEditingId(null);
    setDraft('');
  };

  const send = () => {
    if (!active || !draft.trim()) return;
    if (editingId) {
      const m = thread.find(x => x.id === editingId);
      if (m && !canStillEdit(m.createdAt)) {
        toast.error(t('chat.editExpired'));
        cancelEdit();
        return;
      }
      if (editChatMessage(editingId, draft)) cancelEdit();
      return;
    }
    if (sendChatMessage(active, draft)) setDraft('');
  };

  if (!currentUser) return null;

  const contactList = (
    <div className={cn('card !p-0 overflow-hidden flex flex-col md:w-80 md:shrink-0', active && 'hidden md:flex')}>
      <div className="p-3 border-b border-psu-gray/5">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-psu-gray/85" size={16} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('chat.searchPlaceholder')}
            className="w-full pl-9 pr-3 py-2.5 bg-psu-bg rounded-xl text-sm font-medium outline-none focus:ring-2 focus:ring-psu-blue/20"
          />
        </div>
      </div>
      <div className="overflow-y-auto md:max-h-[65vh]">
        {sortedContacts.length === 0 && (
          <p className="p-6 text-center text-xs text-psu-gray/85 font-medium">{t('chat.noContacts')}</p>
        )}
        {sortedContacts.map(u => {
          const info = byContact.get(u.id);
          return (
            <button
              key={u.id}
              onClick={() => setActiveId(u.id)}
              className={cn(
                'w-full flex items-center gap-3 px-4 py-3 text-left border-b border-psu-gray/5 hover:bg-psu-bg transition-colors',
                activeId === u.id && 'bg-psu-blue/5',
              )}
            >
              <div className="w-10 h-10 rounded-full bg-psu-blue/10 text-psu-blue font-black text-xs flex items-center justify-center shrink-0">
                {u.name.split(/\s+/).map(p => p[0]).slice(0, 2).join('').toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-psu-gray truncate">{u.name}</span>
                  {info?.last && <span className="text-[10px] text-psu-gray/85 shrink-0">{timeLabel(info.last.createdAt)}</span>}
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-psu-gray/85 truncate">
                    {info?.last ? `${info.last.fromId === currentUser.id ? t('chat.you') + ': ' : ''}${info.last.deleted ? t('chat.deletedMessage') : info.last.text}` : t(`rolesShort.${u.role}`)}
                  </span>
                  {!!info?.unread && (
                    <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-psu-rejected text-white text-[10px] font-black flex items-center justify-center shrink-0">{info.unread}</span>
                  )}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );

  const conversation = active ? (
    <div className="card !p-0 overflow-hidden flex flex-col flex-1 min-w-0" style={{ height: 'min(70vh, 640px)' }}>
      <div className="flex items-center gap-3 px-4 py-3 border-b border-psu-gray/5">
        <button onClick={() => setActiveId(null)} className="md:hidden text-psu-gray/85" aria-label={t('chat.back')}>
          <ChevronLeft size={20} />
        </button>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-psu-gray truncate">{active.name}</p>
          <p className="text-[10px] font-black text-psu-gray/85 uppercase tracking-widest truncate">{t(`roles.${active.role}`)}</p>
        </div>
        {thread.length > 0 && (
          <button
            onClick={() => setConfirmClear(true)}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest text-psu-gray/85 hover:text-psu-rejected hover:bg-psu-rejected/5 transition-colors"
          >
            <Trash2 size={14} /> {t('chat.clearChat')}
          </button>
        )}
      </div>
      <div className="flex-1 overflow-y-auto p-4 space-y-2 bg-psu-bg/50">
        {thread.length === 0 && <p className="text-center text-xs text-psu-gray/85 font-medium py-8">{t('chat.noMessages')}</p>}
        {thread.map(m => {
          const mine = m.fromId === currentUser.id;
          const open = menuFor === m.id;
          return (
            <div key={m.id} className={cn('flex flex-col', mine ? 'items-end' : 'items-start')}>
              <button
                type="button"
                onClick={() => setMenuFor(open ? null : m.id)}
                className={cn(
                  'max-w-[80%] rounded-2xl px-3.5 py-2 text-sm whitespace-pre-wrap break-words text-left',
                  m.deleted
                    ? 'bg-transparent border border-dashed border-psu-gray/20 text-psu-gray/85 italic'
                    : mine ? 'bg-psu-blue text-white rounded-br-md' : 'bg-white text-psu-gray border border-psu-gray/10 rounded-bl-md',
                  editingId === m.id && 'ring-2 ring-psu-warning',
                )}
              >
                {m.deleted ? t('chat.deletedMessage') : m.text}
                <div className={cn('text-[11px] mt-0.5 text-right not-italic', mine && !m.deleted ? 'text-white/70' : 'text-psu-gray/85')}>
                  {m.editedAt && !m.deleted ? `${t('chat.edited')} · ` : ''}{timeLabel(m.createdAt)}{mine && m.read && !m.deleted ? ' · ✓✓' : ''}
                </div>
              </button>
              {open && (
                <div className="flex flex-wrap gap-1 mt-1">
                  {mine && !m.deleted && (
                    <>
                      {canStillEdit(m.createdAt) && <button onClick={() => startEdit(m.id, m.text)} className="flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-psu-gray/10 text-[10px] font-bold text-psu-gray hover:bg-psu-bg">
                        <Pencil size={12} /> {t('chat.edit')}
                      </button>}
                      <button onClick={() => { deleteChatMessageForEveryone(m.id); setMenuFor(null); if (editingId === m.id) cancelEdit(); }} className="flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-psu-rejected/20 text-[10px] font-bold text-psu-rejected hover:bg-psu-rejected/5">
                        <Trash2 size={12} /> {t('chat.deleteForEveryone')}
                      </button>
                    </>
                  )}
                  <button onClick={() => { hideChatMessagesForMe([m.id]); setMenuFor(null); if (editingId === m.id) cancelEdit(); }} className="flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-psu-gray/10 text-[10px] font-bold text-psu-gray/85 hover:bg-psu-bg">
                    <X size={12} /> {t('chat.deleteForMe')}
                  </button>
                </div>
              )}
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>
      {editingId && (
        <div className="flex items-center justify-between gap-2 px-4 py-2 bg-psu-warning/10 text-psu-warning text-[11px] font-bold border-t border-psu-warning/20">
          <span className="flex items-center gap-1.5"><Pencil size={12} /> {t('chat.editingMessage')}</span>
          <button onClick={cancelEdit} className="flex items-center gap-1 uppercase tracking-widest text-[10px]"><X size={12} /> {t('common.cancel')}</button>
        </div>
      )}
      <form
        onSubmit={(e) => { e.preventDefault(); send(); }}
        className="flex items-end gap-2 p-3 border-t border-psu-gray/5"
      >
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
          rows={1}
          placeholder={t('chat.typeMessage')}
          className="flex-1 resize-none max-h-32 px-3 py-2.5 bg-psu-bg rounded-xl text-sm font-medium outline-none focus:ring-2 focus:ring-psu-blue/20"
        />
        <button
          type="submit"
          disabled={!draft.trim()}
          className="w-11 h-11 rounded-xl bg-psu-blue text-white flex items-center justify-center disabled:opacity-40 active:scale-95 transition-all"
          aria-label={editingId ? t('chat.saveEdit') : t('chat.send')}
        >
          {editingId ? <Check size={18} /> : <Send size={18} />}
        </button>
      </form>
    </div>
  ) : (
    <div className="hidden md:flex card flex-1 items-center justify-center text-center" style={{ height: 'min(70vh, 640px)' }}>
      <div className="text-psu-gray/85">
        <MessageCircle size={40} className="mx-auto mb-2" />
        <p className="text-xs font-bold">{t('chat.pickContact')}</p>
      </div>
    </div>
  );

  const pushBanner = push === 'default' ? (
    <button
      onClick={enablePush}
      className="w-full flex items-center justify-center gap-2 py-3 rounded-2xl bg-psu-blue/10 text-psu-blue text-[11px] font-black uppercase tracking-widest hover:bg-psu-blue/20 transition-colors"
    >
      <Bell size={16} /> {t('chat.enableNotifications')}
    </button>
  ) : push === 'denied' ? (
    <p className="flex items-center justify-center gap-2 text-[11px] text-psu-gray/85 font-medium">
      <BellOff size={14} /> {t('chat.notificationsBlocked')}
    </p>
  ) : null;

  const clearModal = confirmClear && active ? (
    <Modal size="sm" boxClassName="rounded-[32px] p-8">
      <div className="text-center space-y-2 mb-6">
        <div className="w-14 h-14 mx-auto bg-psu-rejected/10 rounded-2xl flex items-center justify-center text-psu-rejected"><Trash2 size={24} /></div>
        <h3 className="text-lg font-bold text-psu-gray">{t('chat.clearChatTitle')}</h3>
        <p className="text-xs text-psu-gray/85 font-medium">{t('chat.clearChatBody', { name: active.name })}</p>
      </div>
      <div className="flex gap-3">
        <button onClick={() => setConfirmClear(false)} className="flex-1 py-3 text-psu-gray/85 font-black text-[10px] uppercase tracking-widest">{t('common.cancel')}</button>
        <button
          onClick={() => { hideChatMessagesForMe(thread.map(m => m.id)); setConfirmClear(false); cancelEdit(); }}
          className="flex-[2] py-3 bg-psu-rejected text-white rounded-2xl font-black text-[10px] uppercase tracking-widest"
        >
          {t('chat.clearChat')}
        </button>
      </div>
    </Modal>
  ) : null;

  return (
    <div className="space-y-4">
      {clearModal}
      {pushBanner}
      <div className="md:flex md:gap-4 space-y-4 md:space-y-0">
        {contactList}
        {conversation}
      </div>
    </div>
  );
}

// Chat tab entry for a portal's tab bar / desktop sidebar: the chat icon
// with a red unread-count bubble on it, and the plain "Chat" label.
export function useChatTab(store: Store): { icon: LucideIcon; label: string } {
  const { t } = useTranslation();
  const count = useUnreadChatCount(store);
  const icon = useMemo(() => {
    const ChatIcon = (props: { size?: number; className?: string }) => (
      <span className="relative inline-flex">
        <MessageCircle {...props} />
        {count > 0 && (
          <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-psu-rejected text-white text-[11px] font-black leading-4 text-center shadow-sm">
            {count > 99 ? '99+' : count}
          </span>
        )}
      </span>
    );
    return ChatIcon as unknown as LucideIcon;
  }, [count]);
  return { icon, label: t('chat.tabTitle') };
}

// Jumps a portal to its Chat tab when the app was opened from a chat
// notification (/?tab=chat), one is tapped while the app is open, or the
// header's chat icon is tapped.
export function useOpenChatSignal(open: () => void) {
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('tab') === 'chat') {
      open();
      params.delete('tab');
      const q = params.toString();
      window.history.replaceState(null, '', window.location.pathname + (q ? `?${q}` : ''));
    }
    const onMessage = (e: MessageEvent) => { if (e.data?.type === 'OPEN_CHAT') open(); };
    navigator.serviceWorker?.addEventListener('message', onMessage);
    // The header's chat icon (Layout.tsx).
    window.addEventListener('psu-open-chat', open);
    return () => {
      navigator.serviceWorker?.removeEventListener('message', onMessage);
      window.removeEventListener('psu-open-chat', open);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

// Subscribes to the store itself (store/useStore.tsx): redrawn only when
// the fields it shows change.
export const ChatTab = ownStore(ChatTabView);

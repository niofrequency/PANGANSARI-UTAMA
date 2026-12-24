import React, { useEffect, useState } from 'react';
import { Toaster } from 'sonner';
import { User } from '../types';
import { LogOut, MapPin, Download, AlertTriangle, Bell, XCircle, MessageCircle } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { useTranslation } from '../i18n/LanguageContext';
import { InstallGuide } from './InstallGuide';

// One rejected submission worth surfacing in the notification bell —
// deliberately just enough to explain what it is and why it came back,
// not a deep link into the exact tab/form (each portal manages its own
// tab state independently, so "go there for me" isn't addressable from
// here). See App.tsx for how this list is built.
export interface RejectedNotice {
  id: string;
  title: string;
  reason?: string;
  // Who sent it back, e.g. "Sari Sup (Supervisor)".
  by?: string;
}

interface LayoutProps {
  user: User;
  onLogout: () => void;
  children: React.ReactNode;
  // Set by useAppStore when a localStorage write just failed (almost
  // always because the browser's per-origin quota is full) — shown as a
  // persistent banner so it's not a silent failure, since the effect that
  // failed is the one that would have saved whatever was just submitted.
  storageError?: 'quota' | 'unknown' | null;
  // This person's own submissions currently sitting REJECTED, awaiting a
  // fix and resubmit (see useAppStore.ts's rejectSignoff/
  // resubmitAfterRejection). Empty or omitted hides the bell entirely.
  rejectedNotices?: RejectedNotice[];
  // Opens a sent-back log as a page so its filer can fix and resend it.
  onOpenNotice?: (id: string) => void;
  // How many submissions are sitting in the Dexie outbox (useAppStore.ts)
  // waiting to reach Firestore — set only in Firebase mode; demo mode
  // never has one. Shown only while the browser also reports itself
  // offline, same "don't nag about a queue that's about to flush anyway"
  // reasoning as not showing it the instant one write is mid-flight.
  offlinePendingCount?: number;
  // Unread chat messages for the signed-in user — shown as a count on the
  // header chat icon, which opens the portal's Chat tab when tapped.
  unreadChatCount?: number;
}

export function Layout({ user, onLogout, children, storageError, rejectedNotices = [], onOpenNotice, offlinePendingCount = 0, unreadChatCount = 0 }: LayoutProps) {
  const { t, language, toggleLanguage } = useTranslation();
  const [showInstallGuide, setShowInstallGuide] = useState(false);
  const [showNotices, setShowNotices] = useState(false);
  // navigator.onLine only tells you the OS thinks it has a link, not that
  // Firestore is actually reachable — good enough for "don't show the
  // pending-outbox chip while we're pretty sure we're online," which is
  // all this drives. useAppStore.ts's own online listener is what
  // actually retries the outbox; this one's purely for the chip's text.
  const [isOffline, setIsOffline] = useState(() => typeof navigator !== 'undefined' && !navigator.onLine);
  useEffect(() => {
    const goOnline = () => setIsOffline(false);
    const goOffline = () => setIsOffline(true);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  return (
    <div className="flex flex-col min-h-screen">
      <header className="print:hidden bg-white border-b border-psu-gray/10 sticky top-0 z-30 px-4 sm:px-6 py-3 flex items-center justify-between shadow-sm/5 gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <img src="/icons/psu-mark.png" alt="PSU" className="h-8 w-auto shrink-0" />
          {/* min-w-0 + truncate (not whitespace-nowrap alone) so this can
              actually shrink and ellipsis instead of overflowing past the
              header or getting clipped under the icon buttons — Indonesian
              role names run noticeably longer than their English ones
              (e.g. "Petugas Kebersihan Toilet", "Supervisor Keamanan
              Pangan", "General Manager (seluruh site)"). */}
          <div className="hidden xs:block min-w-0 max-w-[45vw] sm:max-w-none bg-psu-blue/10 text-psu-blue text-[10px] font-bold px-3 py-1 rounded-full uppercase tracking-wider truncate">
            {t(`roles.${user.role}`)}
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <button
            onClick={() => setShowInstallGuide(true)}
            className="hidden sm:flex items-center gap-1.5 px-3 py-2 rounded-full bg-psu-green/10 text-psu-green text-[10px] font-black uppercase tracking-wider hover:bg-psu-green/20 transition-colors"
          >
            <Download size={13} />
            {t('layout.installApp')}
          </button>
          <button
            onClick={() => setShowInstallGuide(true)}
            className="sm:hidden w-9 h-9 rounded-full bg-psu-green/10 text-psu-green flex items-center justify-center"
            aria-label={t('layout.installApp')}
          >
            <Download size={16} />
          </button>

          <button
            onClick={() => window.dispatchEvent(new Event('psu-open-chat'))}
            className="relative w-9 h-9 rounded-full bg-psu-blue/10 text-psu-blue flex items-center justify-center hover:bg-psu-blue/20 transition-colors"
            aria-label={t('chat.tabTitle')}
            title={t('chat.tabTitle')}
          >
            <MessageCircle size={16} />
            {unreadChatCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-psu-rejected text-white text-[11px] font-black flex items-center justify-center">
                {unreadChatCount > 99 ? '99+' : unreadChatCount}
              </span>
            )}
          </button>

          <button
            onClick={toggleLanguage}
            className="w-9 h-9 rounded-full bg-psu-gray/5 text-psu-gray text-[10px] font-black flex items-center justify-center uppercase hover:bg-psu-gray/10 transition-colors"
            aria-label={t('languageToggle.label')}
            title={t('languageToggle.label')}
          >
            {language === 'en' ? 'ID' : 'EN'}
          </button>

          {rejectedNotices.length > 0 && (
            <div className="relative">
              <button
                onClick={() => setShowNotices(o => !o)}
                className="relative w-9 h-9 rounded-full bg-psu-rejected/10 text-psu-rejected flex items-center justify-center hover:bg-psu-rejected/20 transition-colors"
                aria-label={t('layout.notificationsLabel')}
              >
                <Bell size={16} />
                <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-psu-rejected text-white text-[11px] font-black flex items-center justify-center">
                  {rejectedNotices.length}
                </span>
              </button>
              <AnimatePresence>
                {showNotices && (
                  <>
                    {/* Click-outside catcher, same pattern as a modal backdrop but transparent. */}
                    <div className="fixed inset-0 z-40" onClick={() => setShowNotices(false)} />
                    <motion.div
                      initial={{ opacity: 0, y: -8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -8 }}
                      className="absolute right-0 top-11 z-50 w-72 bg-white rounded-2xl shadow-2xl border border-psu-gray/10 p-4 space-y-3"
                    >
                      <div className="flex items-center justify-between">
                        <h3 className="text-xs font-black text-psu-gray uppercase tracking-widest">{t('layout.notificationsTitle')}</h3>
                        <button aria-label={t('common.close')} onClick={() => setShowNotices(false)} className="text-psu-gray/85 hover:text-psu-rejected transition-colors">
                          <XCircle size={16} />
                        </button>
                      </div>
                      <div className="space-y-2 max-h-72 overflow-y-auto">
                        {rejectedNotices.map(n => (
                          <button key={n.id} type="button" onClick={() => { setShowNotices(false); onOpenNotice?.(n.id); }}
                            className="w-full text-left bg-psu-rejected/5 border border-psu-rejected/10 rounded-xl p-3 hover:bg-psu-rejected/10 transition-colors">
                            <p className="text-xs font-bold text-psu-gray">{n.title}</p>
                            {n.by && <p className="text-[10px] font-bold text-psu-rejected/80 mt-0.5">{t('layout.sentBackBy', { name: n.by })}</p>}
                            {n.reason && <p className="text-[11px] text-psu-gray/85 font-medium mt-1">“{n.reason}”</p>}
                            {onOpenNotice && <p className="text-[10px] font-black text-psu-blue uppercase tracking-widest mt-2">{t('layout.fixNow')} →</p>}
                          </button>
                        ))}
                      </div>
                      <p className="text-[10px] text-psu-gray/85 font-medium leading-relaxed border-t border-psu-gray/5 pt-3">
                        {t('layout.notificationsHint')}
                      </p>
                    </motion.div>
                  </>
                )}
              </AnimatePresence>
            </div>
          )}

          <div className="text-right hidden sm:block">
            <div className="text-xs font-bold text-psu-gray">{user.name}</div>
            {user.site && (
              <div className="text-[10px] uppercase text-psu-gray/85 font-semibold tracking-tighter flex items-center gap-1 justify-end">
                <MapPin size={10} className="text-psu-blue" />
                {user.site}
              </div>
            )}
          </div>

          <button
            onClick={onLogout}
            className="w-9 h-9 rounded-full bg-psu-gray/5 flex items-center justify-center text-psu-gray hover:text-psu-rejected transition-colors"
            aria-label={t('layout.logout')}
          >
            <LogOut size={18} />
          </button>
        </div>
      </header>

      {storageError && (
        <div className="print:hidden bg-psu-warning/10 border-b border-psu-warning/20 text-psu-warning px-4 sm:px-6 py-3 flex items-start gap-2.5 text-xs font-medium">
          <AlertTriangle size={16} className="shrink-0 mt-0.5" />
          <span>{storageError === 'quota' ? t('layout.storageQuotaWarning') : t('layout.storageUnknownWarning')}</span>
        </div>
      )}

      {isOffline && offlinePendingCount > 0 && (
        <div className="print:hidden bg-psu-warning/10 border-b border-psu-warning/20 text-psu-warning px-4 sm:px-6 py-3 flex items-start gap-2.5 text-xs font-medium">
          <AlertTriangle size={16} className="shrink-0 mt-0.5" />
          <span>{t('layout.offlinePending', { count: offlinePendingCount })}</span>
        </div>
      )}

      {/* No global max-width here anymore — on a phone this was already
          narrower than max-w-6xl so nothing changes below md, but on a
          wide screen every portal used to just be phone content stretched
          across the whole page. Width is now owned per page type: office
          portals (Admin/Manager/Supervisor) get a DesktopShell sidebar +
          full-width pane, forms and reports cap their own width with
          md:max-w-3xl/md:max-w-2xl at the call site. */}
      <main className="flex-1 min-w-0 p-3 sm:p-6 lg:p-8 print:p-0">
        {rejectedNotices.length > 0 && onOpenNotice && (
          <div className="mb-5 rounded-2xl border border-psu-rejected/20 bg-psu-rejected/5 p-4 print:hidden">
            <p className="text-[10px] font-black text-psu-rejected uppercase tracking-widest flex items-center gap-1.5">
              <AlertTriangle size={14} /> {t('layout.needsFixBanner', { count: rejectedNotices.length })}
            </p>
            <div className="mt-3 space-y-2">
              {rejectedNotices.map(n => (
                <div key={n.id} className="flex items-center gap-3 bg-white rounded-xl p-3 border border-psu-rejected/10">
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-bold text-psu-gray truncate">{n.title}</p>
                    {n.by && <p className="text-[10px] font-bold text-psu-rejected/80">{t('layout.sentBackBy', { name: n.by })}</p>}
                    {n.reason && <p className="text-[11px] text-psu-gray/85 line-clamp-2">“{n.reason}”</p>}
                  </div>
                  <button type="button" onClick={() => onOpenNotice(n.id)}
                    className="shrink-0 px-4 py-2.5 rounded-xl bg-psu-rejected text-white text-[10px] font-black uppercase tracking-widest active:scale-95 transition-all">
                    {t('layout.fixNow')}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
        {children}
      </main>

      <InstallGuide open={showInstallGuide} onClose={() => setShowInstallGuide(false)} />
      {/* One Toaster for the whole app (sonner) — a slot save/submit
          confirms with a toast instead of a modal or an alert(). See
          LaundryShopForm/TempControlForm/DishwashForm for the call sites. */}
      <Toaster position="top-center" richColors />
    </div>
  );
}

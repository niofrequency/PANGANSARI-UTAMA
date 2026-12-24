import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Delete, AlertCircle, LogIn, ClipboardPaste } from 'lucide-react';
import { useTranslation } from '../i18n/LanguageContext';
import { DeepLinkJob, parseDeepLinkFromUrl } from '../lib/deepLink';
import { Site } from '../types';
import { ScanJobButton } from './QrScanner';

interface StaffIdGateProps {
  // null when someone reached this screen by choosing "Sign in with Staff
  // ID" on the normal Login screen, rather than scanning a job QR — same
  // form either way, just no job badge and no job to route to afterwards.
  pendingJob: DeepLinkJob | null;
  sites: Site[];
  loginByStaffCode: (staffCode: string, password?: string) => Promise<{ ok: boolean; error?: string }>;
  onSuccess: () => void;
  onSwitchToEmailLogin: () => void;
  onScanJob: (job: DeepLinkJob) => void;
}

const ACTION_LABEL_KEY: Record<DeepLinkJob['action'], string> = {
  fridge: 'technician.fridgeTemp',
  core: 'technician.coreTemp',
  clean: 'technician.areaClean',
  wellness: 'technician.sectionPersonalCheck',
  room: 'housekeeper.tabTasks',
  toilet: 'ops.restroom.title',
  laundry: 'ops.laundryShop.title',
  ops_logs: 'ops.tabTitle',
};

const MAX_STAFF_ID_LENGTH = 12;
const MIN_STAFF_ID_LENGTH = 3;
// Staff IDs are A–Z / 0–9, upper-case, ≤ 12 characters (see staffCodes in
// firestore.rules) — typing or pasting anything else is cleaned to that.
export function cleanStaffId(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, MAX_STAFF_ID_LENGTH);
}
// Touch phones keep the on-screen keypad as the way in.
const coarsePointer = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;

const LETTER_ROWS = ['ABCDEF', 'GHIJKL', 'MNOPQR', 'STUVWX', 'YZ'];

// Scan-to-Job login screen (see deepLink.ts / PSU_QR_JobDeepLink_PRD.md) —
// also reachable directly from the normal Login screen ("Sign in with
// Staff ID") for anyone who'd rather use their Staff ID than email/
// password day to day, job QR or not. Staff ID + password (the Staff ID
// is an HR number, never enough alone), the ID entered on an on-screen
// keypad rather than a text field, for
// large touch targets on a shared, possibly wet- or gloved-thumb kiosk
// device. IDs can mix digits and letters (e.g. "TECH01" — see
// utils/staffCode.ts), so the keypad has a 123/ABC toggle rather than
// assuming digits-only.
export function StaffIdGate({ pendingJob, sites, loginByStaffCode, onSuccess, onSwitchToEmailLogin, onScanJob }: StaffIdGateProps) {
  const { t, language, toggleLanguage } = useTranslation();
  const [staffCode, setStaffCode] = useState('');
  const [keypadMode, setKeypadMode] = useState<'digits' | 'letters'>('digits');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Every Staff ID login needs a password too — the box appears once the
  // Staff ID is entered and found.
  const [needPassword, setNeedPassword] = useState(false);
  const [password, setPassword] = useState('');

  // Every action but 'room' now carries no site (see deepLink.ts's file
  // header) — the badge below just shows the job for those, with no site
  // to name yet since it isn't known until after this person's Staff ID
  // resolves their own account. No pendingJob at all (arrived via "Sign in
  // with Staff ID" on Login, not a QR) means no badge whatsoever.
  const siteName = pendingJob?.siteId ? (sites.find((s) => s.id === pendingJob.siteId)?.name || pendingJob.siteId) : undefined;
  const jobLabel = pendingJob ? t(ACTION_LABEL_KEY[pendingJob.action]) : undefined;

  const errorMessage = (code?: string): string => {
    switch (code) {
      case 'unknown-id': return t('staffIdGate.errorUnknownId');
      case 'inactive': return t('staffIdGate.errorInactive');
      case 'password-required': return t('staffIdGate.enterPassword');
      case 'wrong-password': return t('staffIdGate.errorWrongPassword');
      case 'pending-approval': return t('staffIdGate.errorPendingApproval');
      default: return t('staffIdGate.errorGeneric');
    }
  };

  const handleSubmit = async () => {
    if (isSubmitting) return;
    // Always give a reason instead of silently refusing — a disabled
    // button with no feedback reads exactly like a broken one.
    if (staffCode.trim().length < MIN_STAFF_ID_LENGTH) {
      setError(t('staffIdGate.errorEnterStaffId'));
      return;
    }
    setIsSubmitting(true);
    setError('');
    const result = await loginByStaffCode(staffCode, needPassword ? password : undefined);
    setIsSubmitting(false);
    if (!result.ok) {
      if (result.error === 'password-required') {
        setNeedPassword(true);
        if (!needPassword) return; // first time: just reveal the password box
      }
      setError(errorMessage(result.error));
      return;
    }
    onSuccess();
  };

  const setFromText = (raw: string) => {
    if (isSubmitting) return;
    const v = cleanStaffId(raw);
    if (!v) return;
    setError('');
    setNeedPassword(false);
    setPassword('');
    setStaffCode(v);
  };

  // Ctrl/⌘+V anywhere on this screen pastes the ID — even if the cursor
  // isn't in the ID box (e.g. after tapping the keypad). The password box
  // keeps its own paste.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target instanceof HTMLInputElement && (target.type === 'password' || target.dataset.staffId === 'true')) return;
      const text = e.clipboardData?.getData('text') || '';
      if (!cleanStaffId(text)) return;
      e.preventDefault();
      setFromText(text);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSubmitting]);

  const canPasteButton = !coarsePointer && typeof navigator !== 'undefined' && !!navigator.clipboard?.readText;
  const pasteFromClipboard = async () => {
    try {
      setFromText(await navigator.clipboard.readText());
    } catch {
      setError(t('staffIdGate.pasteBlocked'));
    }
  };

  const pressDigit = (d: string) => {
    if (isSubmitting) return;
    setError('');
    setNeedPassword(false);
    setPassword('');
    setStaffCode((p) => (p.length < MAX_STAFF_ID_LENGTH ? p + d : p));
  };

  const pressBackspace = () => {
    if (isSubmitting) return;
    setNeedPassword(false);
    setPassword('');
    setStaffCode((p) => p.slice(0, -1));
  };

  const handleScanned = (rawValue: string) => {
    const job = parseDeepLinkFromUrl(rawValue);
    if (job) onScanJob(job);
  };

  return (
    <div className="flex flex-col items-center justify-center min-h-screen p-6 bg-[#F7F8F7]">
      <button
        onClick={toggleLanguage}
        className="absolute top-6 right-6 w-10 h-10 rounded-full bg-white shadow-sm border border-psu-gray/10 text-psu-gray text-[10px] font-black flex items-center justify-center uppercase"
        aria-label={t('languageToggle.label')}
      >
        {language === 'en' ? 'ID' : 'EN'}
      </button>

      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-sm bg-white rounded-3xl shadow-xl shadow-psu-gray/5 p-8 border border-psu-gray/5"
      >
        <div className="flex flex-col items-center mb-6 text-center">
          <img src="/icons/psu-logo-full.png" alt="Pangansari Utama" className="h-14 w-auto mb-3" />
          <h1 className="text-lg font-bold tracking-tight text-psu-gray">{t('staffIdGate.title')}</h1>
          {jobLabel && (
            <p className="text-[11px] text-psu-blue font-bold mt-2 bg-psu-blue/5 rounded-full px-3 py-1.5">
              {siteName ? `${jobLabel} · ${siteName}` : jobLabel}
            </p>
          )}
        </div>

        <label className="block text-[10px] font-black text-psu-gray/85 uppercase tracking-widest mb-2 text-center">
          {t('staffIdGate.staffIdLabel')}
        </label>
        {/* A real text field: on a computer you can click, type or paste
            (Ctrl/⌘+V) the ID — letters and numbers. Pasted text is cleaned
            to A–Z / 0–9 and upper-cased ("tech-01 " → "TECH01"). On
            touch phones the on-screen keypad below stays the way in
            (inputMode none keeps the phone keyboard from covering it). */}
        <input
          type="text"
          value={staffCode}
          onChange={(e) => {
            if (isSubmitting) return;
            setError('');
            setNeedPassword(false);
            setPassword('');
            setStaffCode(cleanStaffId(e.target.value));
          }}
          onKeyDown={(e) => { if (e.key === 'Enter') handleSubmit(); }}
          data-staff-id="true"
          autoFocus={!coarsePointer}
          inputMode={coarsePointer ? 'none' : 'text'}
          autoComplete="username"
          autoCapitalize="characters"
          spellCheck={false}
          aria-label={t('staffIdGate.staffIdLabel')}
          placeholder={t('staffIdGate.staffIdPlaceholder')}
          className={
            "w-full min-h-[64px] text-center text-3xl font-black tracking-[0.2em] py-3 mb-6 bg-psu-bg border-2 rounded-2xl transition-all " +
            "placeholder:text-psu-gray/20 placeholder:text-lg placeholder:tracking-normal placeholder:font-black focus:outline-none focus:ring-2 focus:ring-psu-green/20 " +
            (error ? "border-psu-rejected" : "border-psu-gray/10")
          }
        />
        {canPasteButton && (
          <button type="button" onClick={pasteFromClipboard}
            className="-mt-4 mb-5 w-full flex items-center justify-center gap-2 py-2 rounded-xl text-[11px] font-black uppercase tracking-widest text-psu-blue bg-psu-blue/5 hover:bg-psu-blue/10">
            <ClipboardPaste size={14} /> {t('staffIdGate.pasteButton')}
          </button>
        )}

        {/* 123/ABC toggle — a Staff ID can mix digits and letters (e.g.
            "TECH01"), so the keypad switches character sets instead of
            assuming digits-only. Whatever's typed stays in the field
            either way; this only changes which buttons are showing. */}
        <div className="flex bg-psu-bg rounded-2xl p-1 mb-3">
          <button
            type="button"
            onClick={() => setKeypadMode('digits')}
            className={
              "flex-1 py-2 rounded-xl text-xs font-black uppercase tracking-widest transition-all " +
              (keypadMode === 'digits' ? "bg-white text-psu-gray shadow-sm" : "text-psu-gray/85")
            }
          >
            123
          </button>
          <button
            type="button"
            onClick={() => setKeypadMode('letters')}
            className={
              "flex-1 py-2 rounded-xl text-xs font-black uppercase tracking-widest transition-all " +
              (keypadMode === 'letters' ? "bg-white text-psu-gray shadow-sm" : "text-psu-gray/85")
            }
          >
            ABC
          </button>
        </div>

        {keypadMode === 'digits' ? (
          <div className="grid grid-cols-3 gap-3 mb-6">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => pressDigit(d)}
                disabled={isSubmitting}
                className="h-14 rounded-2xl bg-psu-bg text-psu-gray text-xl font-black active:scale-95 transition-all disabled:opacity-50"
              >
                {d}
              </button>
            ))}
            <div />
            <button
              type="button"
              onClick={() => pressDigit('0')}
              disabled={isSubmitting}
              className="h-14 rounded-2xl bg-psu-bg text-psu-gray text-xl font-black active:scale-95 transition-all disabled:opacity-50"
            >
              0
            </button>
            <button
              type="button"
              onClick={pressBackspace}
              disabled={isSubmitting}
              className="h-14 rounded-2xl bg-psu-bg text-psu-gray/85 flex items-center justify-center active:scale-95 transition-all disabled:opacity-50"
              aria-label={t('staffIdGate.backspace')}
            >
              <Delete size={20} />
            </button>
          </div>
        ) : (
          <div className="space-y-2 mb-6">
            {LETTER_ROWS.map((row) => (
              <div key={row} className="grid grid-cols-6 gap-2">
                {row.split('').map((letter) => (
                  <button
                    key={letter}
                    type="button"
                    onClick={() => pressDigit(letter)}
                    disabled={isSubmitting}
                    className="h-11 rounded-xl bg-psu-bg text-psu-gray text-base font-black active:scale-95 transition-all disabled:opacity-50"
                  >
                    {letter}
                  </button>
                ))}
              </div>
            ))}
            <button
              type="button"
              onClick={pressBackspace}
              disabled={isSubmitting}
              className="w-full h-11 rounded-xl bg-psu-bg text-psu-gray/85 flex items-center justify-center gap-2 active:scale-95 transition-all disabled:opacity-50 text-[11px] font-black uppercase tracking-widest"
              aria-label={t('staffIdGate.backspace')}
            >
              <Delete size={16} /> {t('staffIdGate.backspace')}
            </button>
          </div>
        )}

        {needPassword && (
          <div className="mb-4">
            <label className="block text-[10px] font-black text-psu-gray/85 uppercase tracking-widest mb-2 text-center">
              {t('staffIdGate.passwordLabel')}
            </label>
            <input
              type="password"
              autoFocus
              value={password}
              onChange={(e) => { setPassword(e.target.value); setError(''); }}
              onKeyDown={(e) => { if (e.key === 'Enter') handleSubmit(); }}
              autoComplete="current-password"
              className="w-full p-4 bg-psu-bg border border-psu-gray/10 rounded-2xl text-center text-lg font-bold tracking-widest focus:outline-none focus:ring-2 focus:ring-psu-green/20"
            />
          </div>
        )}

        <AnimatePresence>
          {error && (
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              className="flex items-start gap-2 p-4 bg-red-50 text-psu-rejected text-xs rounded-xl border border-red-100 font-medium mb-4"
            >
              <AlertCircle size={14} className="mt-0.5 shrink-0" />
              <span>{error}</span>
            </motion.div>
          )}
        </AnimatePresence>

        <button
          type="button"
          onClick={handleSubmit}
          disabled={isSubmitting}
          className="w-full bg-psu-green text-white font-bold py-4 rounded-2xl shadow-lg shadow-psu-green/20 active:scale-95 transition-all flex items-center justify-center gap-2 disabled:opacity-50 mb-4"
        >
          <LogIn size={18} />
          {isSubmitting ? t('common.loading') : t('staffIdGate.submitButton')}
        </button>

        <ScanJobButton
          onScanned={handleScanned}
          label={t('staffIdGate.scanJobButton')}
          className="w-full flex items-center justify-center gap-2 py-4 rounded-2xl border border-psu-gray/10 bg-white text-psu-gray font-bold text-xs active:scale-95 transition-all mb-4"
        />

        <button
          type="button"
          onClick={onSwitchToEmailLogin}
          className="w-full text-center text-[11px] text-psu-gray/85 font-bold underline"
        >
          {t('staffIdGate.switchToEmail')}
        </button>
      </motion.div>
    </div>
  );
}

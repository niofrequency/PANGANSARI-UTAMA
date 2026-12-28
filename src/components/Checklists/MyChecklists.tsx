import { useMemo, useState } from 'react';
import { CheckCircle2, ChevronLeft, ChevronRight, Clock, ListChecks, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { useAppStore } from '../../store/useAppStore';
import { ownStore } from '../../store/useStore';
import { useTranslation } from '../../i18n/LanguageContext';
import { ChecklistItemDef, ChecklistTemplate, Submission } from '../../types';
import { ChecklistAnswer, answersFromLog, checklistResult, checklistsFor, fillSitesFor, isOutOfRange, itemLabel, limitText, missingRequired, templateTitle } from '../../lib/checklists';
import { useFixEditor } from '../../lib/fixEditors';
import { localDateISO } from '../../utils/localDate';
import { PhotoCapture } from '../PhotoCapture';
import { cn } from '../../utils/cn';

type Store = ReturnType<typeof useAppStore>;

// "Your checklists": the live custom checklists (Checklists tab) this
// person is asked to fill — shown in each worker's and Supervisor's own
// portal. Shows nothing at all when there are none, so portals look the
// same as before until a Manager publishes one.
function MyChecklistsView({ store }: { store: Store }) {
  const { t, language } = useTranslation();
  const { currentUser, checklistTemplates, submissions } = store;
  const [open, setOpen] = useState<{ tpl: ChecklistTemplate; editing?: Submission } | null>(null);
  const mine = useMemo(() => checklistsFor(currentUser, checklistTemplates)
    .sort((a, b) => templateTitle(a, language).localeCompare(templateTitle(b, language))),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [checklistTemplates, currentUser?.id, language]);
  const myLogs = useMemo(() => submissions
    .filter(s => s.type === 'CUSTOM_CHECKLIST' && s.userId === currentUser?.id)
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp)),
  [submissions, currentUser?.id]);

  // A sent-back checklist opens here to fix (App.tsx's fix page, Rejected tab).
  useFixEditor(
    (s) => s.type === 'CUSTOM_CHECKLIST' && s.userId === currentUser?.id && checklistTemplates.some(x => x.id === s.meta?.checklist?.templateId),
    (s) => {
      const tpl = checklistTemplates.find(x => x.id === s.meta?.checklist?.templateId);
      if (tpl) setOpen({ tpl, editing: s });
    },
  );

  if (!currentUser) return null;
  if (open) return <ChecklistFillForm store={store} template={open.tpl} editing={open.editing} onDone={() => setOpen(null)} />;
  if (!mine.length && !myLogs.length) return null;

  const today = localDateISO();
  const doneToday = (tpl: ChecklistTemplate) => myLogs.some(s => s.meta?.checklist?.templateId === tpl.id && localDateISO(s.timestamp) === today);

  return (
    <div className="space-y-3" data-testid="my-checklists">
      <h3 className="text-[10px] font-black text-psu-gray/85 uppercase tracking-[0.2em] px-1 flex items-center gap-2">
        <ListChecks size={14} /> {t('checklists.fill.sectionTitle')}
      </h3>
      {mine.length > 0 && (
        <div className="card p-0 divide-y divide-psu-gray/5 overflow-hidden">
          {mine.map(tpl => {
            const done = doneToday(tpl);
            return (
              <button key={tpl.id} type="button" onClick={() => setOpen({ tpl })} className="w-full p-4 flex items-center justify-between gap-3 text-left">
                <div className="min-w-0">
                  <h4 className="text-sm font-bold text-psu-gray break-words">{templateTitle(tpl, language)}</h4>
                  <p className="text-[10px] font-black uppercase tracking-widest mt-0.5 text-psu-gray/85">
                    {done ? <span className="text-psu-green">{t('checklists.fill.doneToday')}</span> : t('checklists.itemsCount', { count: tpl.items.length })}
                  </p>
                </div>
                <span className="flex items-center gap-1 text-[10px] font-black uppercase tracking-widest text-psu-blue shrink-0">
                  {t('checklists.fill.start')} <ChevronRight size={14} />
                </span>
              </button>
            );
          })}
        </div>
      )}
      {myLogs.length > 0 && (
        <div className="space-y-2">
          <p className="text-[10px] font-black text-psu-gray/85 uppercase tracking-widest px-1">{t('checklists.fill.recent')}</p>
          <div className="card p-0 divide-y divide-psu-gray/5 overflow-hidden">
            {myLogs.slice(0, 5).map(s => {
              const tpl = checklistTemplates.find(x => x.id === s.meta?.checklist?.templateId);
              const fixable = s.status === 'REJECTED' && !!tpl;
              return (
                <div key={s.id} className="p-4 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {s.status === 'APPROVED' ? <CheckCircle2 size={18} className="text-psu-green shrink-0" /> : s.status === 'REJECTED' ? <XCircle size={18} className="text-psu-rejected shrink-0" /> : <Clock size={18} className="text-psu-blue shrink-0" />}
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-psu-gray truncate">{(language === 'id' && s.meta?.checklist?.titleId) || s.meta?.checklist?.title}</p>
                      <p className="text-[10px] text-psu-gray/85 font-black uppercase tracking-widest">
                        {new Date(s.timestamp).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })} · {s.siteName}
                      </p>
                      {s.status === 'REJECTED' && s.rejectionReason && <p className="text-xs text-psu-rejected mt-1">{s.rejectionReason}</p>}
                    </div>
                  </div>
                  {fixable && (
                    <button type="button" onClick={() => setOpen({ tpl: tpl!, editing: s })}
                      className="px-3 py-2 rounded-xl bg-psu-blue text-white text-[10px] font-black uppercase tracking-widest shrink-0">
                      {t('checklists.fill.resubmit')}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function ChecklistFillForm({ store, template, editing, onDone }: { store: Store; template: ChecklistTemplate; editing?: Submission; onDone: () => void }) {
  const { t, language } = useTranslation();
  const { currentUser, sites, addSubmission, resubmitAfterRejection } = store;
  const siteChoices = currentUser ? fillSitesFor(currentUser, template, sites.map(s => s.id)) : [];
  const [siteId, setSiteId] = useState(editing?.siteId ?? (currentUser && siteChoices.includes(currentUser.site) ? currentUser.site : siteChoices[0] ?? ''));
  const [answers, setAnswers] = useState<Record<string, ChecklistAnswer>>(() => (editing ? answersFromLog(template.items, editing) : {}));
  const [showMissing, setShowMissing] = useState(false);
  const [saving, setSaving] = useState(false);

  const setAnswer = (id: string, patch: Partial<ChecklistAnswer>) =>
    setAnswers(a => ({ ...a, [id]: { value: '', ...a[id], ...patch } }));
  const missing = missingRequired(template.items, answers);

  // Items grouped by their section, in the order the Manager set.
  const groups: { section: string; items: ChecklistItemDef[] }[] = [];
  for (const it of template.items) {
    const sec = it.section || '';
    const g = groups[groups.length - 1];
    if (g && g.section === sec) g.items.push(it); else groups.push({ section: sec, items: [it] });
  }

  const submit = async () => {
    if (!currentUser || !siteId) return;
    if (missing.length) { setShowMissing(true); toast.error(t('checklists.fill.missing', { count: missing.length })); return; }
    const { items, score, outOfRange } = checklistResult(template.items, answers, language);
    const checklist = { templateId: template.id, title: template.title, ...(template.titleId ? { titleId: template.titleId } : {}), department: template.department };
    setSaving(true);
    if (editing) {
      await resubmitAfterRejection(editing.id, { items, ...(score !== undefined ? { score } : {}), meta: { ...editing.meta, checklist, outOfRange } });
    } else {
      const siteName = sites.find(s => s.id === siteId)?.name || siteId;
      addSubmission({
        userId: currentUser.id, userName: currentUser.name, role: currentUser.role,
        siteId, siteName, timestamp: new Date().toISOString(),
        type: 'CUSTOM_CHECKLIST', status: 'PENDING',
        items,
        ...(score !== undefined ? { score } : {}),
        meta: {
          checklist, outOfRange,
          signoff: { draftedBy: { userId: currentUser.id, name: currentUser.name, staffCode: currentUser.staffCode, at: new Date().toISOString() } },
        },
      });
    }
    setSaving(false);
    toast.success(t('checklists.fill.submitted'));
    onDone();
  };

  const choiceCls = (on: boolean, tone: 'green' | 'red' | 'gray') => cn('flex-1 py-2.5 rounded-xl text-xs font-black uppercase tracking-widest border transition-all',
    on ? (tone === 'green' ? 'bg-psu-green text-white border-psu-green' : tone === 'red' ? 'bg-psu-rejected text-white border-psu-rejected' : 'bg-psu-gray text-white border-psu-gray')
      : 'bg-white text-psu-gray border-psu-gray/10');

  return (
    <div className="space-y-5 md:max-w-3xl md:mx-auto" data-testid="checklist-fill">
      <button type="button" onClick={onDone} className="flex items-center gap-2 text-xs font-black text-psu-gray/85 uppercase tracking-widest py-2">
        <ChevronLeft size={16} /> {t('common.cancel')}
      </button>
      <div>
        <h2 className="text-xl font-bold tracking-tight text-psu-gray">{templateTitle(template, language)}</h2>
        {editing?.rejectionReason && <p className="text-sm text-psu-rejected mt-2">{editing.rejectionReason}</p>}
      </div>

      {siteChoices.length > 1 && !editing && (
        <div>
          <label className="block text-[10px] font-black text-psu-gray/85 uppercase tracking-widest mb-1.5" htmlFor="cl-site">{t('checklists.fill.site')}</label>
          <select id="cl-site" value={siteId} onChange={e => setSiteId(e.target.value)} className="w-full px-3 py-2.5 bg-white border border-psu-gray/10 rounded-xl text-sm font-medium">
            {siteChoices.map(id => <option key={id} value={id}>{sites.find(s => s.id === id)?.name || id}</option>)}
          </select>
        </div>
      )}

      {groups.map((g, gi) => (
        <div key={gi} className="space-y-3">
          {g.section && <h3 className="text-[10px] font-black text-psu-gray/85 uppercase tracking-[0.2em] px-1">{g.section}</h3>}
          {g.items.map(it => {
            const a = answers[it.id];
            const limit = limitText(it);
            const bad = isOutOfRange(it, a?.value);
            const unanswered = showMissing && missing.includes(it);
            return (
              <div key={it.id} className={cn('card p-4 space-y-3', unanswered && 'ring-2 ring-psu-rejected/40')}>
                <p className="text-sm font-bold text-psu-gray">
                  {itemLabel(it, language)}
                  {!it.required && <span className="ml-2 text-[10px] font-black uppercase tracking-widest text-psu-gray/85">{t('checklists.fill.optional')}</span>}
                </p>
                {it.kind === 'yesno' && (
                  <div className="flex gap-2">
                    <button type="button" aria-pressed={a?.value === true} onClick={() => setAnswer(it.id, { value: true })} className={choiceCls(a?.value === true, 'green')}>{t('checklists.fill.yes')}</button>
                    <button type="button" aria-pressed={a?.value === false} onClick={() => setAnswer(it.id, { value: false })} className={choiceCls(a?.value === false, 'red')}>{t('checklists.fill.no')}</button>
                    <button type="button" aria-pressed={a?.value === 'N/A'} onClick={() => setAnswer(it.id, { value: 'N/A' })} className={choiceCls(a?.value === 'N/A', 'gray')}>{t('checklists.fill.na')}</button>
                  </div>
                )}
                {it.kind === 'number' && (
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <input inputMode="decimal" aria-label={itemLabel(it, language)} value={typeof a?.value === 'string' ? a.value : ''}
                        onChange={e => setAnswer(it.id, { value: e.target.value })}
                        className={cn('w-32 px-3 py-2.5 bg-white border rounded-xl text-sm font-bold', bad ? 'border-psu-rejected text-psu-rejected' : 'border-psu-gray/10 text-psu-gray')} />
                      {it.unit && <span className="text-sm text-psu-gray/85 font-bold">{it.unit}</span>}
                    </div>
                    {limit && <p className={cn('text-[11px]', bad ? 'text-psu-rejected font-bold' : 'text-psu-gray/85')}>
                      {bad ? t('checklists.fill.outOfRange', { limit }) : t('checklists.fill.limit', { limit })}
                    </p>}
                  </div>
                )}
                {it.kind === 'text' && (
                  <textarea aria-label={itemLabel(it, language)} value={typeof a?.value === 'string' ? a.value : ''} maxLength={1000}
                    onChange={e => setAnswer(it.id, { value: e.target.value })}
                    className="w-full px-3 py-2.5 bg-white border border-psu-gray/10 rounded-xl text-sm min-h-[72px]" />
                )}
                {it.kind === 'photo' && (
                  a?.photoUrl
                    ? <div className="relative"><img src={a.photoUrl} alt="" className="w-full h-40 object-cover rounded-xl" />
                        <button type="button" onClick={() => setAnswer(it.id, { photoUrl: undefined })} className="absolute top-2 right-2 px-2 py-1 rounded-lg bg-white/90 text-[10px] font-black uppercase">{t('checklists.ai.removePhoto')}</button></div>
                    : <PhotoCapture uid={currentUser?.uid} onCapture={(url) => setAnswer(it.id, { photoUrl: url })} />
                )}
                {it.kind !== 'text' && it.kind !== 'photo' && (
                  <input aria-label={t('checklists.fill.remarks')} placeholder={t('checklists.fill.remarks')} value={a?.remarks ?? ''} maxLength={500}
                    onChange={e => setAnswer(it.id, { remarks: e.target.value })}
                    className="w-full px-3 py-2 bg-psu-bg border border-psu-gray/5 rounded-xl text-xs" />
                )}
              </div>
            );
          })}
        </div>
      ))}

      {showMissing && missing.length > 0 && (
        <p role="alert" className="text-sm text-psu-rejected font-medium">{t('checklists.fill.missing', { count: missing.length })}</p>
      )}
      <button type="button" disabled={saving || !siteId} onClick={submit} className="btn-primary w-full disabled:opacity-60">
        {editing ? t('checklists.fill.resubmit') : t('checklists.fill.submit')}
      </button>
    </div>
  );
}

export const MyChecklists = ownStore(MyChecklistsView);

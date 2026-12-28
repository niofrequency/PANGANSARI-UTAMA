import { Fragment, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Camera, ChevronLeft, ListChecks, Loader2, Pause, Pencil, Play, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { useAppStore } from '../../store/useAppStore';
import { ownStore } from '../../store/useStore';
import { useTranslation } from '../../i18n/LanguageContext';
import { ChecklistItemDef, ChecklistItemKind, ChecklistTemplate, UserRole } from '../../types';
import { ChecklistDept, FILLER_ROLES, ITEM_KINDS, MAX_ITEMS, checklistDepartmentsFor, cleanItems, limitText, newItemId, templateProblems, templateTitle } from '../../lib/checklists';
import { draftChecklistWithAI, newChecklistTemplateId } from '../../services/checklistsService';
import { sitesForScope, userCanSeeSite } from '../../lib/siteScope';
import { groupSitesByArea } from '../SiteOptions';
import { ConfirmDeleteModal } from '../ConfirmDeleteModal';
import { cn } from '../../utils/cn';

type Store = ReturnType<typeof useAppStore>;

const inputCls = 'w-full px-3 py-2.5 bg-white border border-psu-gray/10 rounded-xl text-sm font-medium focus:outline-none focus:ring-2 focus:ring-psu-blue/20';
const labelCls = 'block text-[10px] font-black text-psu-gray/85 uppercase tracking-widest mb-1.5';

// Checklists tab (Managers, GM, Admin): the checklists their teams fill,
// made by hand or drafted by the AI assistant and checked before they go
// live. Staff see a live checklist under "Your checklists" in their own
// portal (MyChecklists.tsx).
function ChecklistsTabView({ store }: { store: Store }) {
  const { t, language } = useTranslation();
  const { currentUser, checklistTemplates, updateChecklistTemplate, deleteChecklistTemplate } = store;
  const depts = checklistDepartmentsFor(currentUser?.role);
  const [editing, setEditing] = useState<ChecklistTemplate | 'new' | null>(null);
  const [deleting, setDeleting] = useState<ChecklistTemplate | null>(null);

  const mine = useMemo(() => checklistTemplates
    .filter(tpl => depts.includes(tpl.department)
      && (tpl.siteIds === 'ALL' || tpl.siteIds.some(id => userCanSeeSite(currentUser, id))))
    .sort((a, b) => Number(b.active) - Number(a.active) || a.title.localeCompare(b.title)),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [checklistTemplates, currentUser?.id]);

  if (!currentUser || !depts.length) return null;
  if (editing) {
    return <ChecklistEditor store={store} template={editing === 'new' ? null : editing} onDone={() => setEditing(null)} />;
  }

  return (
    <div className="space-y-4 md:max-w-3xl">
      <div className="card space-y-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-2xl bg-psu-blue/10 text-psu-blue flex items-center justify-center shrink-0"><ListChecks size={20} /></div>
          <p className="text-xs text-psu-gray/85 leading-relaxed">{t('checklists.intro')}</p>
        </div>
        <button type="button" onClick={() => setEditing('new')} className="btn-primary w-full py-3 text-sm">
          <Plus size={16} /> {t('checklists.newButton')}
        </button>
      </div>

      {mine.length === 0 ? (
        <p className="text-sm text-psu-gray/85 text-center py-10">{t('checklists.empty')}</p>
      ) : (
        <div className="card p-0 divide-y divide-psu-gray/5 overflow-hidden">
          {mine.map(tpl => (
            <div key={tpl.id} className={cn('p-4 flex items-center justify-between gap-3', !tpl.active && 'opacity-60')}>
              <button type="button" onClick={() => setEditing(tpl)} className="min-w-0 text-left flex-1">
                <h4 className="text-sm font-bold text-psu-gray break-words flex items-center gap-2">
                  {templateTitle(tpl, language)}
                  {tpl.aiDrafted && <Sparkles size={12} className="text-psu-blue shrink-0" aria-label={t('checklists.ai.badge')} />}
                </h4>
                <p className="text-[10px] text-psu-gray/85 font-black uppercase tracking-widest mt-0.5">
                  <span className={tpl.active ? 'text-psu-green' : undefined}>{tpl.active ? t('checklists.live') : t('checklists.paused')}</span>
                  {' • '}{t(`checklists.dept.${tpl.department}`)}
                  {' • '}{t('checklists.itemsCount', { count: tpl.items.length })}
                  {' • '}{tpl.siteIds === 'ALL' ? t('checklists.allSites') : t('checklists.sitesCount', { count: tpl.siteIds.length })}
                </p>
                <p className="text-[11px] text-psu-gray/85 mt-1 truncate">
                  {t('checklists.filledBy')}: {tpl.fillerRoles.map(r => t(`rolesShort.${r}`)).join(', ')}
                </p>
              </button>
              <div className="flex items-center gap-1 shrink-0">
                <button type="button" aria-label={t('checklists.edit')} onClick={() => setEditing(tpl)} className="p-2 rounded-lg text-psu-gray/85 hover:bg-psu-gray/5"><Pencil size={16} /></button>
                <button type="button" aria-label={tpl.active ? t('checklists.pause') : t('checklists.resume')}
                  onClick={() => updateChecklistTemplate(tpl.id, { active: !tpl.active })}
                  className="p-2 rounded-lg text-psu-gray/85 hover:bg-psu-gray/5">
                  {tpl.active ? <Pause size={16} /> : <Play size={16} />}
                </button>
                <button type="button" aria-label={t('checklists.delete')} onClick={() => setDeleting(tpl)} className="p-2 rounded-lg text-psu-rejected hover:bg-psu-rejected/5"><Trash2 size={16} /></button>
              </div>
            </div>
          ))}
        </div>
      )}

      <ConfirmDeleteModal
        open={!!deleting}
        title={t('checklists.deleteTitle')}
        body={deleting ? t('checklists.deleteBody', { name: templateTitle(deleting, language) }) : undefined}
        onCancel={() => setDeleting(null)}
        onConfirm={async () => {
          const target = deleting;
          setDeleting(null);
          if (target && await deleteChecklistTemplate(target.id)) toast.success(t('checklists.deleted'));
        }}
      />
    </div>
  );
}

// Shrinks a photo to at most 1600px on its longest side, as JPEG — enough
// for the assistant to read a paper form, small enough to send quickly.
function shrinkPhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('image')); };
    img.src = url;
  });
}

function ChecklistEditor({ store, template, onDone }: { store: Store; template: ChecklistTemplate | null; onDone: () => void }) {
  const { t } = useTranslation();
  const { currentUser, sites, saveChecklistTemplate } = store;
  const depts = checklistDepartmentsFor(currentUser?.role);
  const [title, setTitle] = useState(template?.title ?? '');
  const [titleId, setTitleId] = useState(template?.titleId ?? '');
  const [department, setDepartment] = useState<ChecklistDept>(template?.department ?? depts[0]);
  const [fillerRoles, setFillerRoles] = useState<UserRole[]>(template?.fillerRoles ?? []);
  const scope = currentUser ? sitesForScope(currentUser) : [];
  const mySites = sites.filter(s => scope === 'ALL' || scope.includes(s.id));
  const [allSites, setAllSites] = useState(template ? template.siteIds === 'ALL' : scope === 'ALL');
  const [siteIds, setSiteIds] = useState<string[]>(template && template.siteIds !== 'ALL' ? template.siteIds : (scope === 'ALL' ? [] : scope));
  const [items, setItems] = useState<ChecklistItemDef[]>(template?.items ?? []);
  const [aiDrafted, setAiDrafted] = useState(!!template?.aiDrafted);
  const [problems, setProblems] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const roleOptions = FILLER_ROLES[department];
  const changeDept = (d: ChecklistDept) => {
    setDepartment(d);
    setFillerRoles(r => r.filter(x => FILLER_ROLES[d].includes(x)));
  };
  const patchItem = (i: number, patch: Partial<ChecklistItemDef>) => setItems(list => list.map((it, j) => (j === i ? { ...it, ...patch } : it)));
  const move = (i: number, d: -1 | 1) => setItems(list => {
    const j = i + d;
    if (j < 0 || j >= list.length) return list;
    const next = [...list];
    [next[i], next[j]] = [next[j], next[i]];
    return next;
  });

  const save = async (active: boolean) => {
    if (!currentUser) return;
    const cleaned = cleanItems(items);
    const draft = { title: title.trim(), items: cleaned, fillerRoles, siteIds: allSites ? 'ALL' as const : siteIds };
    const found = templateProblems({ ...draft, items });
    setProblems(found);
    if (found.length) return;
    const now = new Date().toISOString();
    const tpl: ChecklistTemplate = {
      id: template?.id ?? newChecklistTemplateId(),
      title: draft.title,
      ...(titleId.trim() ? { titleId: titleId.trim() } : {}),
      department,
      fillerRoles,
      siteIds: draft.siteIds,
      items: cleaned,
      active,
      ...(aiDrafted ? { aiDrafted: true } : {}),
      createdAt: template?.createdAt ?? now,
      createdBy: template?.createdBy ?? currentUser.id,
      createdByName: template?.createdByName ?? currentUser.name,
      ...(template ? { updatedAt: now } : {}),
    };
    setSaving(true);
    const ok = await saveChecklistTemplate(tpl);
    setSaving(false);
    if (ok) {
      toast.success(t(active ? 'checklists.published' : 'checklists.savedPaused'));
      onDone();
    }
  };

  return (
    <div className="space-y-5 md:max-w-3xl">
      <button type="button" onClick={onDone} className="flex items-center gap-2 text-xs font-black text-psu-gray/85 uppercase tracking-widest py-2">
        <ChevronLeft size={16} /> {t('common.cancel')}
      </button>
      <h2 className="text-xl font-bold tracking-tight text-psu-gray">{template ? t('checklists.editorEdit') : t('checklists.editorNew')}</h2>

      <AiDraftPanel
        department={department}
        onDraft={(d) => {
          setTitle(d.title);
          setTitleId(d.titleId ?? '');
          setItems(d.items);
          setAiDrafted(true);
          setProblems([]);
        }}
        hadItems={items.length > 0}
      />

      <div className="card space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={labelCls} htmlFor="cl-title">{t('checklists.titleLabel')}</label>
            <input id="cl-title" className={inputCls} value={title} maxLength={120} onChange={e => setTitle(e.target.value)} />
          </div>
          <div>
            <label className={labelCls} htmlFor="cl-title-id">{t('checklists.titleIdLabel')}</label>
            <input id="cl-title-id" className={inputCls} value={titleId} maxLength={120} onChange={e => setTitleId(e.target.value)} />
          </div>
        </div>

        {depts.length > 1 && (
          <div>
            <label className={labelCls} htmlFor="cl-dept">{t('checklists.departmentLabel')}</label>
            <select id="cl-dept" className={inputCls} value={department} onChange={e => changeDept(e.target.value as ChecklistDept)}>
              {depts.map(d => <option key={d} value={d}>{t(`checklists.dept.${d}`)}</option>)}
            </select>
          </div>
        )}

        <fieldset>
          <legend className={labelCls}>{t('checklists.rolesLabel')}</legend>
          <div className="flex flex-wrap gap-2">
            {roleOptions.map(r => {
              const on = fillerRoles.includes(r);
              return (
                <button key={r} type="button" aria-pressed={on}
                  onClick={() => setFillerRoles(list => on ? list.filter(x => x !== r) : [...list, r])}
                  className={cn('px-3 py-2 rounded-xl text-xs font-bold border transition-all',
                    on ? 'bg-psu-blue text-white border-psu-blue' : 'bg-white text-psu-gray border-psu-gray/10')}>
                  {t(`rolesShort.${r}`)}
                </button>
              );
            })}
          </div>
        </fieldset>

        <fieldset>
          <legend className={labelCls}>{t('checklists.sitesLabel')}</legend>
          {scope === 'ALL' && (
            <div className="flex gap-2 mb-2">
              <button type="button" aria-pressed={allSites} onClick={() => setAllSites(true)}
                className={cn('px-3 py-2 rounded-xl text-xs font-bold border', allSites ? 'bg-psu-blue text-white border-psu-blue' : 'bg-white text-psu-gray border-psu-gray/10')}>
                {t('checklists.sitesAll')}
              </button>
              <button type="button" aria-pressed={!allSites} onClick={() => setAllSites(false)}
                className={cn('px-3 py-2 rounded-xl text-xs font-bold border', !allSites ? 'bg-psu-blue text-white border-psu-blue' : 'bg-white text-psu-gray border-psu-gray/10')}>
                {t('checklists.sitesPick')}
              </button>
            </div>
          )}
          {!allSites && (
            <div className="max-h-64 overflow-y-auto border border-psu-gray/10 rounded-xl p-3 space-y-3 bg-white">
              {groupSitesByArea(mySites).map(g => (
                <div key={g.area}>
                  {groupSitesByArea(mySites).length > 1 && <p className="text-[10px] font-black text-psu-gray/85 uppercase tracking-widest mb-1">{g.label}</p>}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                    {g.sites.map(s => (
                      <label key={s.id} className="flex items-center gap-2 text-sm text-psu-gray py-1">
                        <input type="checkbox" checked={siteIds.includes(s.id)}
                          onChange={e => setSiteIds(list => e.target.checked ? [...list, s.id] : list.filter(x => x !== s.id))} />
                        {s.name}
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </fieldset>
      </div>

      <div className="space-y-3">
        <h3 className="text-[10px] font-black text-psu-gray/85 uppercase tracking-[0.2em] px-1 flex items-center gap-2">
          {t('checklists.itemsLabel')} ({items.length})
          {aiDrafted && <span className="inline-flex items-center gap-1 text-psu-blue normal-case tracking-normal font-bold"><Sparkles size={12} /> {t('checklists.ai.badge')}</span>}
        </h3>
        {items.map((it, i) => (
          <Fragment key={it.id}>
            <ItemEditor item={it} index={i} count={items.length}
              onChange={(p) => patchItem(i, p)} onMove={(d) => move(i, d)}
              onRemove={() => setItems(list => list.filter((_, j) => j !== i))} />
          </Fragment>
        ))}
        {items.length < MAX_ITEMS && (
          <button type="button" onClick={() => setItems(list => [...list, { id: newItemId(), label: '', kind: 'yesno', required: true }])}
            className="w-full py-3 rounded-xl border-2 border-dashed border-psu-gray/15 text-psu-gray/85 text-xs font-black uppercase tracking-widest flex items-center justify-center gap-2">
            <Plus size={14} /> {t('checklists.addItem')}
          </button>
        )}
      </div>

      {problems.length > 0 && (
        <div role="alert" className="rounded-xl bg-psu-rejected/10 text-psu-rejected text-sm font-medium p-3 space-y-1">
          {problems.map(p => <p key={p}>{t(p)}</p>)}
        </div>
      )}

      <div className="flex flex-col sm:flex-row gap-3">
        <button type="button" disabled={saving} onClick={() => save(true)} className="btn-primary flex-1 py-3 text-sm disabled:opacity-60">{t('checklists.publish')}</button>
        <button type="button" disabled={saving} onClick={() => save(false)} className="btn-outline flex-1 py-3 text-sm disabled:opacity-60">{t('checklists.savePaused')}</button>
      </div>
    </div>
  );
}

function ItemEditor({ item, index, count, onChange, onMove, onRemove }: {
  item: ChecklistItemDef; index: number; count: number;
  onChange: (p: Partial<ChecklistItemDef>) => void; onMove: (d: -1 | 1) => void; onRemove: () => void;
}) {
  const { t } = useTranslation();
  const num = (v: string) => (v.trim() === '' ? undefined : Number(v.replace(',', '.')));
  const limit = limitText(item);
  return (
    <div className="card p-4 space-y-3" data-testid="checklist-item">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-black text-psu-gray/85 uppercase tracking-widest">#{index + 1}</span>
        <div className="flex items-center gap-1">
          <button type="button" aria-label={t('checklists.moveUp')} disabled={index === 0} onClick={() => onMove(-1)} className="p-1.5 rounded-lg text-psu-gray/85 disabled:opacity-30"><ArrowUp size={14} /></button>
          <button type="button" aria-label={t('checklists.moveDown')} disabled={index === count - 1} onClick={() => onMove(1)} className="p-1.5 rounded-lg text-psu-gray/85 disabled:opacity-30"><ArrowDown size={14} /></button>
          <button type="button" aria-label={t('checklists.removeItem')} onClick={onRemove} className="p-1.5 rounded-lg text-psu-rejected"><X size={14} /></button>
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className={labelCls}>{t('checklists.itemLabel')}</label>
          <input className={inputCls} value={item.label} maxLength={200} onChange={e => onChange({ label: e.target.value })} />
        </div>
        <div>
          <label className={labelCls}>{t('checklists.itemLabelId')}</label>
          <input className={inputCls} value={item.labelId ?? ''} maxLength={200} onChange={e => onChange({ labelId: e.target.value })} />
        </div>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 items-end">
        <div className="col-span-2 sm:col-span-1">
          <label className={labelCls}>{t('common.type')}</label>
          <select className={inputCls} value={item.kind} onChange={e => onChange({ kind: e.target.value as ChecklistItemKind })}>
            {ITEM_KINDS.map(k => <option key={k} value={k}>{t(`checklists.kind.${k}`)}</option>)}
          </select>
        </div>
        <div className="col-span-2 sm:col-span-2">
          <label className={labelCls}>{t('checklists.sectionLabel')}</label>
          <input className={inputCls} value={item.section ?? ''} maxLength={80} onChange={e => onChange({ section: e.target.value })} />
        </div>
        <label className="flex items-center gap-2 text-sm text-psu-gray font-medium pb-2.5">
          <input type="checkbox" checked={item.required} onChange={e => onChange({ required: e.target.checked })} /> {t('checklists.required')}
        </label>
      </div>
      {item.kind === 'number' && (
        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className={labelCls}>{t('checklists.unit')}</label>
            <input className={inputCls} value={item.unit ?? ''} maxLength={12} placeholder="°C" onChange={e => onChange({ unit: e.target.value })} />
          </div>
          <div>
            <label className={labelCls}>{t('checklists.min')}</label>
            <input className={inputCls} inputMode="decimal" value={item.min ?? ''} onChange={e => onChange({ min: num(e.target.value) })} />
          </div>
          <div>
            <label className={labelCls}>{t('checklists.max')}</label>
            <input className={inputCls} inputMode="decimal" value={item.max ?? ''} onChange={e => onChange({ max: num(e.target.value) })} />
          </div>
          {limit && <p className="col-span-3 text-[11px] text-psu-gray/85">{t('checklists.fill.limit', { limit })}</p>}
        </div>
      )}
    </div>
  );
}

function AiDraftPanel({ department, onDraft, hadItems }: {
  department: ChecklistDept;
  onDraft: (d: { title: string; titleId?: string; items: ChecklistItemDef[] }) => void;
  hadItems: boolean;
}) {
  const { t } = useTranslation();
  const [prompt, setPrompt] = useState('');
  const [image, setImage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const run = async () => {
    if (!prompt.trim() && !image) { toast.error(t('checklists.ai.needText')); return; }
    setBusy(true);
    setNote(null);
    const res = await draftChecklistWithAI({ prompt: prompt.trim(), department, ...(image ? { image } : {}) });
    setBusy(false);
    if (res.ok === false) { toast.error(t(`checklists.ai.err.${res.error}`)); return; }
    onDraft(res.draft);
    toast.success(t('checklists.ai.done'));
    setNote([res.demo ? t('checklists.ai.demo') : null, hadItems ? t('checklists.ai.replaced') : null, res.draft.notes || null].filter(Boolean).join(' '));
  };

  return (
    <div className="card space-y-3 border-psu-blue/20 bg-psu-blue/[0.03]">
      <h3 className="text-sm font-bold text-psu-gray flex items-center gap-2"><Sparkles size={16} className="text-psu-blue" /> {t('checklists.ai.title')}</h3>
      <p className="text-xs text-psu-gray/85">{t('checklists.ai.hint')}</p>
      <textarea aria-label={t('checklists.ai.title')} className={cn(inputCls, 'min-h-[88px]')} maxLength={2000} value={prompt}
        placeholder={t('checklists.ai.placeholder')} onChange={e => setPrompt(e.target.value)} />
      <div className="flex flex-wrap items-center gap-2">
        <input ref={fileRef} type="file" accept="image/*" className="hidden"
          onChange={async e => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            try { setImage(await shrinkPhoto(f)); } catch { toast.error(t('checklists.ai.err.unknown')); }
          }} />
        {image ? (
          <div className="relative">
            <img src={image} alt={t('checklists.ai.photo')} className="h-16 w-16 object-cover rounded-xl border border-psu-gray/10" />
            <button type="button" aria-label={t('checklists.ai.removePhoto')} onClick={() => setImage(null)}
              className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-psu-gray text-white flex items-center justify-center"><X size={12} /></button>
          </div>
        ) : (
          <button type="button" onClick={() => fileRef.current?.click()} className="px-3 py-2 rounded-xl bg-white border border-psu-gray/10 text-xs font-bold text-psu-gray flex items-center gap-2">
            <Camera size={14} /> {t('checklists.ai.photo')}
          </button>
        )}
        <button type="button" onClick={run} disabled={busy}
          className="ml-auto px-4 py-2.5 rounded-xl bg-psu-blue text-white text-xs font-black uppercase tracking-widest flex items-center gap-2 disabled:opacity-60">
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />} {t('checklists.ai.draft')}
        </button>
      </div>
      {busy && <p className="text-xs text-psu-gray/85" role="status">{t('checklists.ai.drafting')}</p>}
      {note && <p className="text-xs text-psu-blue font-medium" role="status">{note}</p>}
    </div>
  );
}

export const ChecklistsTab = ownStore(ChecklistsTabView);

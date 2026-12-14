"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { CloudTask, Department, Entity, Slot, TaskDraft } from "./logic";
import { durationLabel, longDate, priorities, priorityLabels, sameDraft, statusLabels, statuses, timeLabel, timeOptions, validateDraft } from "./logic";

export function Sheet({ title, onBack, children, footer }: { title: string; onBack: () => void; children: ReactNode; footer?: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null);
  const backRef = useRef(onBack);
  backRef.current = onBack;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); backRef.current(); } };
    document.addEventListener("keydown", onKey);
    if (!panel.current?.contains(document.activeElement)) panel.current?.querySelector<HTMLElement>(".lgBack")?.focus({ preventScroll: true });
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  return (
    <div className="lgSheetBackdrop" onMouseDown={e => { if (e.target === e.currentTarget) onBack(); }}>
      <div className="lgSheet glass" role="dialog" aria-modal="true" aria-label={title} ref={panel}>
        <header className="lgSheetHead">
          <button type="button" className="lgBack" onClick={onBack}>‹ Späť</button>
          <h2>{title}</h2>
        </header>
        <div className="lgSheetBody">{children}</div>
        {footer ? <footer className="lgSheetFoot">{footer}</footer> : null}
      </div>
    </div>
  );
}

const durations = [0.25, 0.5, 0.75, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8];

export function TaskForm({ mode, initial, start, departments, entities, canShare, busy, error, onSave, onClose, onArchive, conflict, onTakeLatest }: {
  mode: "create" | "edit"; initial: TaskDraft; departments: Department[]; entities: Entity[]; canShare: boolean; busy: boolean; error: string;
  onSave: (draft: TaskDraft) => void; onClose: () => void; onArchive?: () => void;
  conflict?: { changed: string[]; mine: string[] } | null; onTakeLatest?: () => void;
  /** Počiatočný obsah formulára, ak sa líši od východiskovej verzie (napr. po zlúčení pri konflikte). */
  start?: TaskDraft;
}) {
  const [draft, setDraft] = useState<TaskDraft>(start ?? initial);
  const [extended, setExtended] = useState(mode === "edit");
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [localError, setLocalError] = useState("");
  const [newItem, setNewItem] = useState("");
  const dirty = !sameDraft(draft, initial);
  const set = <K extends keyof TaskDraft>(key: K, value: TaskDraft[K]) => setDraft(d => ({ ...d, [key]: value }));
  // Bez zmeny sa vráti hneď; pri rozpracovanej zmene ponúkne voľbu.
  const back = () => { if (busy) return; if (dirty) setConfirmLeave(true); else onClose(); };
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const message = validateDraft(draft);
    setLocalError(message);
    if (!message) onSave(draft);
  }
  const durationChoices = durations.includes(draft.duration) ? durations : [...durations, draft.duration].sort((a, b) => a - b);
  const deptField = (
    <label>Oddelenie
      <select value={draft.departmentId ?? ""} onChange={e => set("departmentId", e.target.value ? Number(e.target.value) : null)}>
        <option value="">Bez oddelenia</option>
        {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
      </select>
    </label>
  );
  const blockFields = (
    <div className="lgRow3">
      <label>Dátum<input type="date" value={draft.day} onChange={e => set("day", e.target.value)} /></label>
      <label>Čas<select value={draft.start} onChange={e => set("start", e.target.value)}><option value="">—</option>{timeOptions(draft.start).map(t => <option key={t} value={t}>{t}</option>)}</select></label>
      <label>Trvanie
        <select value={draft.duration} onChange={e => set("duration", Number(e.target.value))}>
          {durationChoices.map(d => <option key={d} value={d}>{durationLabel(d)}</option>)}
        </select>
      </label>
    </div>
  );
  return (
    <Sheet title={mode === "create" ? "Nová úloha" : "Úprava úlohy"} onBack={back}
      footer={confirmLeave ? (
        <div className="lgConfirm" role="alertdialog" aria-label="Neuložené zmeny">
          <p>Máte neuložené zmeny.</p>
          <div className="lgActions">
            <button type="button" className="lgPill" onClick={() => setConfirmLeave(false)} autoFocus>Pokračovať v úprave</button>
            <button type="button" className="lgPill isDanger" onClick={onClose}>Zahodiť zmeny</button>
          </div>
        </div>
      ) : (
        <div className="lgActions">
          {mode === "edit" && onArchive ? <button type="button" className="lgPill isDanger isQuiet" disabled={busy} onClick={onArchive}>Odstrániť</button> : null}
          <span className="lgSpacer" />
          <button type="button" className="lgPill" disabled={busy} onClick={back}>Späť bez uloženia</button>
          <button type="submit" form="lgTaskForm" className="lgPill isPrimary" disabled={busy}>{busy ? "Ukladám…" : "Uložiť"}</button>
        </div>
      )}>
      {conflict ? (
        <div className="lgConflict" role="alert">
          <strong>Úlohu medzitým zmenil niekto iný.</strong>
          <p>{conflict.changed.length ? `Zmenené: ${conflict.changed.join(", ")}.` : "Zmenila sa jej verzia."} Nič sa neprepísalo.</p>
          <p>{conflict.mine.length ? `Formulár teraz ukazuje aktuálnu verziu a vaše zmeny (${conflict.mine.join(", ")}). Ak ste menili to isté pole, platí vaša hodnota.` : "Formulár ukazuje aktuálnu verziu."}</p>
          <div className="lgActions">
            <button type="button" className="lgPill" onClick={onTakeLatest} disabled={busy}>Zahodiť moje a načítať aktuálnu</button>
            <button type="submit" form="lgTaskForm" className="lgPill isPrimary" disabled={busy}>Uložiť moje zmeny</button>
          </div>
        </div>
      ) : null}
      <form id="lgTaskForm" className="lgForm" onSubmit={submit} noValidate>
        <label>Predmet<input value={draft.title} maxLength={300} placeholder="Napr. Príprava newslettera" onChange={e => set("title", e.target.value)} autoFocus /></label>
        {!extended ? (<>
          {blockFields}
          {deptField}
          <button type="button" className="lgLinkBtn" onClick={() => setExtended(true)}>Viac možností</button>
        </>) : (<>
          <div className="lgRow2">
            {deptField}
            <label>Entita / klient
              <select value={draft.entityId ?? ""} onChange={e => set("entityId", e.target.value ? Number(e.target.value) : null)}>
                <option value="">Bez entity</option>
                {entities.map(en => <option key={en.id} value={en.id}>{en.name}</option>)}
              </select>
            </label>
          </div>
          <div className="lgRow2">
            <label>Stav
              <select value={draft.status} onChange={e => set("status", e.target.value as TaskDraft["status"])}>
                {statuses.map(s => <option key={s} value={s}>{statusLabels[s]}</option>)}
              </select>
            </label>
            <label>Priorita
              <select value={draft.priority} onChange={e => set("priority", e.target.value as TaskDraft["priority"])}>
                {priorities.map(s => <option key={s} value={s}>{priorityLabels[s]}</option>)}
              </select>
            </label>
          </div>
          <fieldset className="lgFieldset">
            <legend>Pracovný blok</legend>
            {blockFields}
            <p className="lgHint">Bez dátumu zostane úloha neplánovaná v zásobníku.{draft.day ? <> <button type="button" className="lgLinkBtn" onClick={() => setDraft(d => ({ ...d, day: "", start: "" }))}>Zrušiť plánovanie</button></> : null}</p>
          </fieldset>
          <label>Termín dokončenia <small>(nepovinný, nie je to dátum bloku)</small><input type="date" value={draft.dueDate} onChange={e => set("dueDate", e.target.value)} /></label>
          <label>Poznámka<textarea rows={3} value={draft.note} onChange={e => set("note", e.target.value)} /></label>
          <fieldset className="lgFieldset">
            <legend>Kontrolný zoznam</legend>
            {draft.checklist.map(item => (
              <div key={item.id} className="lgCheck">
                <label><input type="checkbox" checked={item.done} onChange={e => set("checklist", draft.checklist.map(c => c.id === item.id ? { ...c, done: e.target.checked } : c))} /> {item.text}</label>
                <button type="button" className="lgIconBtn" aria-label={`Odstrániť položku ${item.text}`} onClick={() => set("checklist", draft.checklist.filter(c => c.id !== item.id))}>×</button>
              </div>
            ))}
            <div className="lgCheckAdd">
              <input value={newItem} placeholder="Nová položka" onChange={e => setNewItem(e.target.value)}
                onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); if (newItem.trim()) { set("checklist", [...draft.checklist, { id: Math.max(0, ...draft.checklist.map(c => c.id)) + 1, text: newItem.trim(), done: false }]); setNewItem(""); } } }} />
              <button type="button" className="lgPill" onClick={() => { if (newItem.trim()) { set("checklist", [...draft.checklist, { id: Math.max(0, ...draft.checklist.map(c => c.id)) + 1, text: newItem.trim(), done: false }]); setNewItem(""); } }}>Pridať</button>
            </div>
          </fieldset>
          {canShare ? <label className="lgToggle"><input type="checkbox" checked={draft.sharedWithTeam} onChange={e => set("sharedWithTeam", e.target.checked)} /> Zdieľať s tímom (tímový prehľad ju uvidí, nemôže ju meniť)</label> : null}
        </>)}
        {localError || error ? <p className="lgError" role="alert">{localError || error}</p> : null}
      </form>
    </Sheet>
  );
}

export function TaskDetail({ task, slots, departments, entities, writable, isOwnTask, onBack, onEdit, onShowInCalendar }: {
  task: CloudTask; slots: Slot[]; departments: Department[]; entities: Entity[]; writable: boolean; isOwnTask: boolean;
  onBack: () => void; onEdit: () => void; onShowInCalendar: (slot: Slot) => void;
}) {
  const dept = departments.find(d => d.id === task.departmentId);
  const entity = entities.find(e => e.id === task.entityId);
  const sorted = [...slots].sort((a, b) => a.day.localeCompare(b.day) || a.startHour - b.startHour);
  return (
    <Sheet title="Detail úlohy" onBack={onBack} footer={
      <div className="lgActions">
        {sorted[0] ? <button type="button" className="lgPill" onClick={() => onShowInCalendar(sorted[0])}>Zobraziť v kalendári</button> : null}
        <span className="lgSpacer" />
        {writable ? <button type="button" className="lgPill isPrimary" onClick={onEdit}>Upraviť</button> : null}
      </div>}>
      <div className="lgDetail">
        <h3>{task.title}</h3>
        <div className="lgChips">
          <span className="lgChip" style={{ ["--dept" as string]: dept?.color ?? "#8a94a3" }}><i />{dept?.name ?? "Bez oddelenia"}</span>
          {entity ? <span className="lgChip isPlain">{entity.name}</span> : null}
          <span className="lgChip isPlain">{statusLabels[task.status]}</span>
          <span className="lgChip isPlain">Priorita: {priorityLabels[task.priority]}</span>
          {task.sharedWithTeam ? <span className="lgChip isPlain">{isOwnTask ? "Zdieľané s tímom" : "Zdieľané · iba na čítanie"}</span> : null}
        </div>
        <dl className="lgFacts">
          <dt>Bloky</dt>
          <dd>{sorted.length ? sorted.map(s => <div key={s.id}>{longDate(s.day)} · {timeLabel(s.startHour)}–{timeLabel(s.startHour + s.duration)} ({durationLabel(s.duration)})</div>) : "Neplánovaná úloha"}</dd>
          <dt>Termín dokončenia</dt><dd>{task.dueDate ? longDate(task.dueDate) : "—"}</dd>
          {task.note ? <><dt>Poznámka</dt><dd className="lgNote">{task.note}</dd></> : null}
          {task.checklist.length ? <><dt>Kontrolný zoznam</dt><dd><ul className="lgChecklist">{task.checklist.map(c => <li key={c.id} className={c.done ? "isDone" : undefined}>{c.done ? "✓" : "○"} {c.text}</li>)}</ul></dd></> : null}
        </dl>
        {!writable ? <p className="lgHint">Túto úlohu môžete iba čítať.</p> : null}
      </div>
    </Sheet>
  );
}

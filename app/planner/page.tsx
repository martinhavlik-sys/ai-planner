"use client";

import "./planner.css";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { CloudTask, DefaultView, RangeKey, Slot, SummaryRow, TaskDraft } from "./logic";
import { buildAgenda, changedFields, mergeDraft, todayInTeamZone, canCreate, canWrite, dayLabel, draftFromTask, isoDate, matchesQuery, nextHalfHour, priorityLabels, roleLabels, statusLabels, statuses, timeLabel } from "./logic";
import type { CloudData, Session } from "./api";
import { PlannerError, archiveTask, configuration, createTask, freshSession, loadData, moveSlot, reportSummary, signIn, signOut, storedSession, updateTask } from "./api";
import CalendarView from "./calendar-view";
import { TaskDetail, TaskForm } from "./task-sheet";
import ReportView, { type ReportFilters } from "./report-view";

type Theme = "light" | "dark" | "system";
type Screen = "Plocha" | "Report";
type SheetState = { kind: "detail"; taskId: number } | { kind: "create"; draft: TaskDraft } | { kind: "edit"; taskId: number } | null;
type Undo = { slotId: number; day: string; startHour: number; label: string } | null;
type Conflict = { taskId: number; changed: string[]; mine: string[] } | null;

const viewLabels: Record<DefaultView, string> = { Kalendar: "Kalendár", Tabulka: "Tabuľka", Kanban: "Kanban" };
function readPref(key: string): string | null { try { return window.localStorage.getItem(key); } catch { return null; } }
function writePref(key: string, value: string) { try { window.localStorage.setItem(key, value); } catch { /* bez úložiska */ } }
function monthRange(): { from: string; to: string } {
  const [y, m] = todayInTeamZone().split("-").map(Number);
  return { from: isoDate(new Date(y, m - 1, 1, 12)), to: isoDate(new Date(y, m, 0, 12)) };
}
function blankDraft(day = "", startHour: number | null = null): TaskDraft {
  return { title: "", day, start: startHour === null ? "" : timeLabel(startHour), duration: 0.5, departmentId: null, entityId: null,
    status: "Dnes", priority: "Stredna", dueDate: "", note: "", sharedWithTeam: false, checklist: [] };
}

export default function PlannerPage() {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [data, setData] = useState<CloudData | null>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [toast, setToast] = useState<{ text: string; undo?: Undo } | null>(null);
  const [theme, setTheme] = useState<Theme>("system");
  const [systemDark, setSystemDark] = useState(false);
  const [iosBrowser, setIosBrowser] = useState(false);
  const [screen, setScreen] = useState<Screen>("Plocha");
  const [view, setView] = useState<DefaultView>("Kalendar");
  const [defaultView, setDefaultView] = useState<DefaultView>("Kalendar");
  const [range, setRange] = useState<RangeKey>("5");
  const [anchor, setAnchor] = useState(() => todayInTeamZone());
  const [focusSlotId, setFocusSlotId] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [deptFilter, setDeptFilter] = useState<number | "all">("all");
  const [entityFilter, setEntityFilter] = useState<number | "all">("all");
  const [menuOpen, setMenuOpen] = useState(false);
  const [sheet, setSheet] = useState<SheetState>(null);
  const [busy, setBusy] = useState(false);
  const [sheetError, setSheetError] = useState("");
  const [conflict, setConflict] = useState<Conflict>(null);
  const [editBase, setEditBase] = useState<TaskDraft | null>(null);
  const [formKey, setFormKey] = useState(0);
  const [formStart, setFormStart] = useState<TaskDraft | null>(null);
  const saving = useRef(false);
  const [reportFilters, setReportFilters] = useState<ReportFilters>(() => ({ ...monthRange(), onlyCompleted: false, departmentId: "all", entityId: "all" }));
  const [summary, setSummary] = useState<SummaryRow[] | null>(null);
  const [summaryError, setSummaryError] = useState("");
  const [summaryLoading, setSummaryLoading] = useState(false);
  const toastTimer = useRef<number | null>(null);
  const config = useMemo(() => (typeof window === "undefined" ? null : configuration()), [ready]); // eslint-disable-line react-hooks/exhaustive-deps

  // Úvod: téma, mobil = jeden deň, uložená relácia tejto karty.
  useEffect(() => {
    const saved = readPref("ai-planner-theme");
    if (saved === "light" || saved === "dark" || saved === "system") setTheme(saved);
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    setSystemDark(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener("change", onChange);
    if (window.matchMedia("(max-width: 720px)").matches) setRange("1");
    // iPhone/iPad v Safari (nie z plochy): spodná lišta musí byť nad plávajúcou lištou prehliadača.
    const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const standalone = (navigator as Navigator & { standalone?: boolean }).standalone === true || window.matchMedia("(display-mode: standalone)").matches;
    setIosBrowser(ios && !standalone);
    // Planner má vlastný vzhľad; tému lokálnej aplikácie (html[data-theme]) dočasne vypne.
    const html = document.documentElement, previousTheme = html.getAttribute("data-theme");
    html.removeAttribute("data-theme"); document.body.classList.add("lgBody");
    setSession(storedSession());
    setReady(true);
    return () => { mq.removeEventListener("change", onChange); if (previousTheme) html.setAttribute("data-theme", previousTheme); document.body.classList.remove("lgBody"); };
  }, []);
  const dark = theme === "dark" || (theme === "system" && systemDark);
  // Pozadie celej stránky (aj pod výrezom displeja a lištou Safari) v rovnakej farbe ako aplikácia.
  useEffect(() => {
    const bg = dark ? "#0c111b" : "#e9eef8";
    const html = document.documentElement, body = document.body;
    html.style.colorScheme = dark ? "dark" : "light";
    html.style.backgroundColor = bg; body.style.backgroundColor = bg; body.style.margin = "0";
    document.querySelectorAll('meta[name="theme-color"]').forEach(m => m.setAttribute("content", bg));
    return () => { html.style.backgroundColor = ""; body.style.backgroundColor = ""; };
  }, [dark]);

  const notify = useCallback((text: string, undo?: Undo) => {
    setToast({ text, undo });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), undo ? 8000 : 4000);
  }, []);
  const handleError = useCallback((error: unknown) => {
    const e = error instanceof PlannerError ? error : new PlannerError("Nastala neočakávaná chyba.");
    if (e.kind === "auth") { void signOut(null); setSession(null); setData(null); setMessage(e.message); return e.message; }
    return e.message;
  }, []);

  // Vždy aktuálna relácia (aj v spätných volaniach), aby sa obnovený token nestratil medzi požiadavkami.
  const sessionRef = useRef<Session | null>(null);
  useEffect(() => { sessionRef.current = session; }, [session]);
  /** Spustí volanie s platnou reláciou. Ak JWT vyprší medzi kontrolou a požiadavkou (napr. po uspaní zariadenia),
   *  obnoví ho raz a požiadavku zopakuje; 401 znamená, že server ju nevykonal, takže opakovanie je bezpečné. */
  const run = useCallback(async <T,>(fn: (s: Session) => Promise<T>): Promise<T> => {
    const current = sessionRef.current;
    if (!current) throw new PlannerError("Prihláste sa.", "auth");
    let s = await freshSession(current);
    if (s !== current) { sessionRef.current = s; setSession(s); }
    try { return await fn(s); }
    catch (e) {
      if (!(e instanceof PlannerError) || e.kind !== "auth") throw e;
      s = await freshSession(s, true);
      sessionRef.current = s; setSession(s);
      return fn(s);
    }
  }, []);

  // Relácia sa obnovuje priebežne a hneď po návrate do karty (napr. po uspaní telefónu), nie až pri prvom kliknutí.
  const signedInUser = session?.userId;
  useEffect(() => {
    if (!signedInUser) return;
    const check = () => { void run(async s => s).catch(e => { if (e instanceof PlannerError && e.kind === "auth") setMessage(handleError(e)); }); };
    const timer = window.setInterval(check, 60_000);
    const onVisible = () => { if (document.visibilityState === "visible") check(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", check);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); window.removeEventListener("online", check); };
  }, [signedInUser, run, handleError]);

  const reload = useCallback(async (preferred?: string) => {
    setLoading(true);
    try {
      const next = await run(s => loadData(s, preferred ?? data?.membership.workspaceId));
      setData(next);
      const userView = readPref(`ai-planner-default-view:${sessionRef.current?.userId ?? ""}`) as DefaultView | null;
      const dv = userView && userView in viewLabels ? userView : "Kalendar";
      setDefaultView(dv);
      if (next.membership.role === "analyst") setScreen("Report");
    } catch (e) { setMessage(handleError(e)); }
    finally { setLoading(false); }
  }, [run, data?.membership.workspaceId, handleError]);

  // Po prihlásení načítať údaje a otvoriť predvolený pohľad.
  const loadedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!session || loadedFor.current === session.userId) return;
    loadedFor.current = session.userId;
    void (async () => {
      await reload();
      const dv = readPref(`ai-planner-default-view:${session.userId}`) as DefaultView | null;
      setView(dv && dv in viewLabels ? dv : "Kalendar");
    })();
  }, [session, reload]);

  const role = data?.membership.role ?? "user";
  const isAnalyst = role === "analyst";
  const userId = session?.userId ?? "";

  // Report: analytik a vlastník berú súhrn z databázy; ostatní agendu z viditeľných úloh.
  useEffect(() => {
    if (!data || screen !== "Report" || !(isAnalyst)) return;
    if (!reportFilters.from || !reportFilters.to || reportFilters.to < reportFilters.from) { setSummaryError("Zvoľte platné obdobie Od–Do."); return; }
    let cancelled = false;
    setSummaryLoading(true); setSummaryError("");
    void (async () => {
      try { const rows = await run(s => reportSummary(s, data.membership.workspaceId, reportFilters.from, reportFilters.to)); if (!cancelled) setSummary(rows); }
      catch (e) { if (!cancelled) setSummaryError(handleError(e)); }
      finally { if (!cancelled) setSummaryLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [data, screen, isAnalyst, reportFilters.from, reportFilters.to, run, handleError]);

  const visibleTasks = useMemo(() => (data?.tasks ?? []).filter(t =>
    matchesQuery(t, query, data?.departments ?? [], data?.entities ?? []) &&
    (deptFilter === "all" || t.departmentId === deptFilter) && (entityFilter === "all" || t.entityId === entityFilter)), [data, query, deptFilter, entityFilter]);
  const visibleSlots = useMemo(() => { const ids = new Set(visibleTasks.map(t => t.id)); return (data?.slots ?? []).filter(s => ids.has(s.taskId)); }, [data, visibleTasks]);
  const agenda = useMemo(() => data && !isAnalyst ? buildAgenda(data.tasks, data.slots, data.departments, reportFilters.from, reportFilters.to, reportFilters) : null, [data, isAnalyst, reportFilters]);

  async function submitLogin(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formEl = e.currentTarget;
    const form = new FormData(formEl);
    const email = String(form.get("email") ?? ""), password = String(form.get("password") ?? "");
    setBusy(true); setMessage("");
    try { const s = await signIn(email, password); loadedFor.current = null; setSession(s); formEl.reset(); }
    catch (err) { setMessage(err instanceof PlannerError ? err.message : "Prihlásenie zlyhalo."); }
    finally { setBusy(false); }
  }
  async function logout() {
    setMenuOpen(false);
    await signOut(session);
    loadedFor.current = null;
    setSession(null); setData(null); setSheet(null); setSummary(null); setScreen("Plocha");
    setMessage("Boli ste odhlásený.");
  }

  function openCreate(day?: string, hour?: number) {
    if (!data || !canCreate(role)) return;
    const slot = day !== undefined && hour !== undefined ? { day, startHour: hour } : nextHalfHour(new Date());
    setSheetError(""); setSheet({ kind: "create", draft: { ...blankDraft(slot.day, slot.startHour), departmentId: deptFilter === "all" ? null : deptFilter } });
  }
  function firstSlot(taskId: number): Slot | undefined {
    return (data?.slots ?? []).filter(s => s.taskId === taskId).sort((a, b) => a.day.localeCompare(b.day) || a.startHour - b.startHour)[0];
  }

  function openEdit(taskId: number) {
    const task = data?.tasks.find(t => t.id === taskId); if (!task) return;
    setSheetError(""); setConflict(null); setFormStart(null); setEditBase(draftFromTask(task, firstSlot(taskId))); setFormKey(k => k + 1);
    setSheet({ kind: "edit", taskId });
  }

  async function saveDraft(draft: TaskDraft) {
    if (!data || !sheet || saving.current) return;          // jedno uloženie naraz (dvojklik, Enter + klik)
    saving.current = true; setBusy(true); setSheetError("");
    const w = data.membership.workspaceId;
    try {
      if (sheet.kind === "create") {
        const known = new Set(data.tasks.map(t => t.id));
        let result: Awaited<ReturnType<typeof createTask>>;
        try { result = await run(s => createTask(s, w, draft)); }
        catch (e) {
          if (!(e instanceof PlannerError) || e.kind !== "network") throw e;
          // Spojenie vypadlo: úloha sa mohla na serveri uložiť. Pred ďalším pokusom over, či už neexistuje.
          const fresh = await run(s => loadData(s, w));
          setData(fresh);
          const saved = fresh.tasks.find(t => !known.has(t.id) && t.createdBy === sessionRef.current?.userId && t.title === draft.title.trim());
          if (!saved) throw e;
          const hasSlot = fresh.slots.some(x => x.taskId === saved.id);
          if (draft.day && !hasSlot) {
            // Formulár si ponechá zadaný dátum a čas, aby ďalšie uloženie doplnilo blok.
            setEditBase(draft); setFormStart(null); setFormKey(k => k + 1); setSheet({ kind: "edit", taskId: saved.id });
            setSheetError("Spojenie vypadlo, úloha sa však uložila. Blok v kalendári zatiaľ nie – skontrolujte čas a uložte znova.");
          } else { setSheet(null); notify("Úloha bola uložená (spojenie na chvíľu vypadlo, druhá kópia nevznikla)."); }
          return;
        }
        const { task, slot, slotError } = result;
        setData(d => d ? { ...d, tasks: [...d.tasks, task], slots: slot ? [...d.slots, slot] : d.slots } : d);
        if (slotError) {
          // Úloha existuje: ďalší pokus už len doplní blok, nevytvorí druhú úlohu.
          setEditBase(draft); setFormStart(null); setFormKey(k => k + 1); setSheet({ kind: "edit", taskId: task.id });
          setSheetError(`Úloha je uložená, blok v kalendári nie: ${slotError.message} Skúste uložiť znova.`);
          return;
        }
        setSheet(null); notify("Úloha bola uložená.");
        if (slot) { setAnchor(slot.day); setFocusSlotId(slot.id); }
      } else if (sheet.kind === "edit") {
        const task = data.tasks.find(t => t.id === sheet.taskId); if (!task) return;
        const slot = firstSlot(task.id);
        try {
          const result = await run(s => updateTask(s, w, task, slot, draft));
          setData(d => d ? { ...d, tasks: d.tasks.map(t => t.id === task.id ? result.task : t),
            slots: [...d.slots.filter(x => x.id !== slot?.id), ...(result.slot ? [result.slot] : [])] } : d);
          setConflict(null); setFormStart(null); setSheet({ kind: "detail", taskId: task.id }); notify("Zmeny boli uložené.");
        } catch (e) {
          if (!(e instanceof PlannerError) || e.kind !== "conflict") throw e;
          // Niekto úlohu medzitým zmenil. Načítať aktuálny stav, rozpracované zmeny ponechať a nič neprepisovať bez voľby.
          const fresh = await run(s => loadData(s, w));
          setData(fresh);
          const latest = fresh.tasks.find(t => t.id === task.id);
          if (!latest) { setSheet(null); setConflict(null); notify("Úloha už nie je dostupná – medzitým ju niekto odstránil alebo vám zmenil prístup."); return; }
          const latestSlot = fresh.slots.filter(x => x.taskId === task.id).sort((a, b) => a.day.localeCompare(b.day) || a.startHour - b.startHour)[0];
          const latestDraft = draftFromTask(latest, latestSlot);
          if (!canWrite(latest, sessionRef.current?.userId ?? "", fresh.membership.role)) { setSheet({ kind: "detail", taskId: task.id }); setConflict(null); notify("Túto úlohu už nemôžete upravovať."); return; }
          // Formulár sa prestaví na aktuálnu verziu a doplní do nej iba polia, ktoré som menil ja.
          const base = editBase ?? latestDraft;
          const { merged, mineChanged } = mergeDraft(latestDraft, draft, base);
          setConflict({ taskId: task.id, changed: changedFields(base, latestDraft), mine: mineChanged });
          setEditBase(latestDraft); setFormStart(merged); setFormKey(k => k + 1);
        }
      }
    } catch (e) {
      setSheetError(handleError(e));
    } finally { saving.current = false; setBusy(false); }
  }
  async function archive(taskId: number) {
    if (!data) return;
    const task = data.tasks.find(t => t.id === taskId); if (!task) return;
    setBusy(true);
    try {
      await run(s => archiveTask(s, data.membership.workspaceId, task));
      setData(d => d ? { ...d, tasks: d.tasks.filter(t => t.id !== taskId), slots: d.slots.filter(x => x.taskId !== taskId) } : d);
      setSheet(null); notify("Úloha bola odstránená z plánu.");
    } catch (e) { setSheetError(handleError(e)); } finally { setBusy(false); }
  }
  async function move(slot: Slot, day: string, startHour: number, isUndo = false) {
    if (!data) return;
    const previous = slot;
    setData(d => d ? { ...d, slots: d.slots.map(x => x.id === slot.id ? { ...x, day, startHour } : x) } : d);
    try {
      const saved = await run(s => moveSlot(s, data.membership.workspaceId, slot, day, startHour));
      setData(d => d ? { ...d, slots: d.slots.map(x => x.id === slot.id ? saved : x) } : d);
      if (isUndo) notify("Presun bol vrátený.");
      else notify(`Presunuté na ${dayLabel(day)} ${timeLabel(startHour)}`, { slotId: slot.id, day: previous.day, startHour: previous.startHour, label: "Späť" });
    } catch (e) {
      setData(d => d ? { ...d, slots: d.slots.map(x => x.id === slot.id ? previous : x) } : d);
      notify(handleError(e));
      if (e instanceof PlannerError && e.kind === "conflict") void reload();
    }
  }
  function undoMove(u: NonNullable<Undo>) {
    const slot = data?.slots.find(s => s.id === u.slotId);
    setToast(null);
    // Vrátenie používa aktuálnu verziu; ak sa blok medzitým zmenil inde, databáza ho odmietne (bez prepísania novšej úpravy).
    if (slot) void move(slot, u.day, u.startHour, true);
  }
  function chooseDefaultView(v: DefaultView) { setDefaultView(v); setView(v); if (userId) writePref(`ai-planner-default-view:${userId}`, v); }
  function chooseTheme(t: Theme) { setTheme(t); writePref("ai-planner-theme", t); }
  function showInCalendar(slot: Slot) { setSheet(null); setScreen("Plocha"); setView("Kalendar"); setAnchor(slot.day); setFocusSlotId(slot.id); }

  const sheetTask = sheet && sheet.kind !== "create" ? data?.tasks.find(t => t.id === sheet.taskId) : undefined;
  const themeAttr = dark ? "dark" : "light";

  if (!ready) return <div className="lgApp" data-mode="light" />;
  if (!config?.ready) {
    return (
      <div className="lgApp lgCenter" data-mode={themeAttr}>
        <main className="lgLogin glass"><h1>AI Planner · TEST</h1><p className="lgError" role="alert">{config?.message ?? "Konfigurácia chýba."}</p></main>
      </div>
    );
  }
  if (!session) {
    return (
      <div className="lgApp lgCenter" data-mode={themeAttr}>
        <main className="lgLogin glass">
          <p className="lgEyebrow">TEST prostredie · syntetické údaje</p>
          <h1>AI Planner</h1>
          <form onSubmit={submitLogin} className="lgForm">
            <label>E-mail<input name="email" type="email" autoComplete="username" required /></label>
            <label>Heslo<input name="password" type="password" autoComplete="current-password" required /></label>
            {message ? <p className={message.startsWith("Boli") ? "lgHint" : "lgError"} role="status">{message}</p> : null}
            <button className="lgPill isPrimary isWide" disabled={busy}>{busy ? "Prihlasujem…" : "Prihlásiť sa"}</button>
          </form>
          <p className="lgHint">Relácia platí iba v tejto karte prehliadača. Nepoužívajte skutočné úlohy ani osobné údaje.</p>
        </main>
      </div>
    );
  }

  const departments = data?.departments ?? [];
  const entities = data?.entities ?? [];
  const tasksByStatus = statuses.map(s => ({ status: s, tasks: visibleTasks.filter(t => t.status === s) }));
  const unplanned = visibleTasks.filter(t => !(data?.slots ?? []).some(s => s.taskId === t.id));

  const viewSwitcher = (
    <div className="lgSegment lgViewSeg" role="group" aria-label="Pohľad">
      {(Object.keys(viewLabels) as DefaultView[]).map(v => <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}>{viewLabels[v]}</button>)}
    </div>
  );

  return (
    <div className="lgApp" data-mode={themeAttr}>
      <header className="lgTop glass">
        <div className="lgBrand">
          <span className="lgLogo" aria-hidden="true">AP</span>
          <div>
            <h1>{data?.membership.workspaceName ?? "Načítavam…"}</h1>
            <small>{roleLabels[role]} · {session.email}</small>
          </div>
        </div>
        <nav className="lgTabs" aria-label="Hlavná navigácia">
          {!isAnalyst ? <button type="button" aria-pressed={screen === "Plocha"} onClick={() => { setScreen("Plocha"); setView(defaultView); }}>Plocha</button> : null}
          <button type="button" aria-pressed={screen === "Report"} onClick={() => setScreen("Report")}>Report</button>
        </nav>
        <div className="lgTopActions">
          {canCreate(role) ? <button type="button" className="lgPill isPrimary lgDesktopOnly" onClick={() => openCreate()}>+ Nová úloha</button> : null}
          <div className="lgMenuWrap">
            <button type="button" className="lgIconBtn" aria-label="Menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(v => !v)}>⋯</button>
            {menuOpen ? (
              <div className="lgMenu glass" role="menu">
                <p className="lgMenuLabel">Téma</p>
                <div className="lgSegment">{(["light", "dark", "system"] as Theme[]).map(t => <button key={t} type="button" aria-pressed={theme === t} onClick={() => chooseTheme(t)}>{t === "light" ? "Svetlá" : t === "dark" ? "Tmavá" : "Podľa systému"}</button>)}</div>
                {!isAnalyst ? (<>
                  <p className="lgMenuLabel">Predvolený pohľad plochy</p>
                  <div className="lgSegment">{(Object.keys(viewLabels) as DefaultView[]).map(v => <button key={v} type="button" aria-pressed={defaultView === v} onClick={() => chooseDefaultView(v)}>{viewLabels[v]}</button>)}</div>
                </>) : null}
                {data && data.memberships.length > 1 ? (<>
                  <p className="lgMenuLabel">Pracovný priestor</p>
                  <select value={data.membership.workspaceId} onChange={e => { setMenuOpen(false); void reload(e.target.value); }}>
                    {data.memberships.map(m => <option key={m.workspaceId} value={m.workspaceId}>{m.workspaceName} ({roleLabels[m.role]})</option>)}
                  </select>
                </>) : null}
                {role === "owner" || role === "admin" ? <p className="lgHint">Správa členov a rolí zatiaľ prebieha iba v testovacej databáze.</p> : null}
                {iosBrowser ? <p className="lgInstallHint">Tip pre iPhone: Zdieľať → Pridať na plochu. Planner sa potom otvorí na celú obrazovku, bez lišty Safari.</p> : null}
                <button type="button" className="lgPill" onClick={() => { setMenuOpen(false); void reload(); }}>Obnoviť údaje</button>
                <button type="button" className="lgPill isDanger" onClick={() => void logout()}>Odhlásiť sa</button>
              </div>
            ) : null}
          </div>
        </div>
      </header>

      {message ? <p className="lgBanner" role="alert">{message} <button type="button" className="lgLinkBtn" onClick={() => setMessage("")}>Zavrieť</button></p> : null}
      {loading && !data ? <p className="lgHint lgPad" role="status">Načítavam údaje…</p> : null}

      <main className="lgMain">
        {screen === "Plocha" && !isAnalyst ? (<>
          <div className="lgToolbar">
            <input className="lgSearch" type="search" value={query} placeholder="Hľadať úlohu alebo oddelenie" aria-label="Hľadať" onChange={e => setQuery(e.target.value)} />
            <button type="button" className="lgPill" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(v => !v)}>Filtre{deptFilter !== "all" || entityFilter !== "all" ? " •" : ""}</button>
            {view !== "Kalendar" ? viewSwitcher : null}
          </div>
          {filtersOpen ? (
            <div className="lgFilterRow glass">
              <label>Oddelenie<select value={deptFilter} onChange={e => setDeptFilter(e.target.value === "all" ? "all" : Number(e.target.value))}><option value="all">Všetky</option>{departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
              <label>Entita<select value={entityFilter} onChange={e => setEntityFilter(e.target.value === "all" ? "all" : Number(e.target.value))}><option value="all">Všetky</option>{entities.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
              <button type="button" className="lgLinkBtn" onClick={() => { setDeptFilter("all"); setEntityFilter("all"); setQuery(""); }}>Vymazať filtre</button>
            </div>
          ) : null}

          {view === "Kalendar" ? (
            <CalendarView leading={viewSwitcher} tasks={visibleTasks} slots={visibleSlots} departments={departments} anchor={anchor} range={range} focusSlotId={focusSlotId}
              canMove={t => canWrite(t, userId, role)} canCreate={canCreate(role)}
              onAnchor={d => { setAnchor(d); setFocusSlotId(null); }} onRange={setRange}
              onOpen={t => setSheet({ kind: "detail", taskId: t.id })} onCreateAt={(d, h) => openCreate(d, h)}
              onMove={(slot, d, h) => void move(slot, d, h)} />
          ) : view === "Tabulka" ? (
            <div className="lgTableWrap glass">
              <table className="lgTable">
                <thead><tr><th>Úloha</th><th>Oddelenie</th><th>Entita</th><th>Stav</th><th>Priorita</th><th>Najbližší blok</th></tr></thead>
                <tbody>
                  {visibleTasks.map(t => {
                    const s = firstSlot(t.id); const d = departments.find(x => x.id === t.departmentId);
                    return (
                      <tr key={t.id} onClick={() => setSheet({ kind: "detail", taskId: t.id })}>
                        <td><button type="button" className="lgLinkBtn" onClick={e => { e.stopPropagation(); setSheet({ kind: "detail", taskId: t.id }); }}>{t.title}</button></td>
                        <td><span className="lgDot" style={{ background: d?.color ?? "#8a94a3" }} />{d?.name ?? "Bez oddelenia"}</td>
                        <td>{entities.find(x => x.id === t.entityId)?.name ?? "—"}</td>
                        <td>{statusLabels[t.status]}</td><td>{priorityLabels[t.priority]}</td>
                        <td>{s ? `${dayLabel(s.day)} ${timeLabel(s.startHour)}` : "Neplánované"}</td>
                      </tr>
                    );
                  })}
                  {!visibleTasks.length ? <tr><td colSpan={6} className="lgEmpty">Žiadne úlohy.</td></tr> : null}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="lgKanban">
              {tasksByStatus.map(col => (
                <section key={col.status} className="lgKanbanCol glass" aria-label={statusLabels[col.status]}>
                  <h3>{statusLabels[col.status]} <small>{col.tasks.length}</small></h3>
                  {col.tasks.map(t => { const d = departments.find(x => x.id === t.departmentId); return (
                    <button key={t.id} type="button" className="lgCard" style={{ ["--dept" as string]: d?.color ?? "#8a94a3" }} onClick={() => setSheet({ kind: "detail", taskId: t.id })}>
                      <strong>{t.title}</strong><small>{d?.name ?? "Bez oddelenia"}</small>
                    </button>); })}
                </section>
              ))}
            </div>
          )}
          {view === "Kalendar" && unplanned.length ? (
            <details className="lgBacklog glass">
              <summary>Neplánované úlohy ({unplanned.length})</summary>
              <ul>{unplanned.map(t => <li key={t.id}><button type="button" className="lgLinkBtn" onClick={() => setSheet({ kind: "detail", taskId: t.id })}>{t.title}</button></li>)}</ul>
            </details>
          ) : null}
        </>) : (
          <ReportView filters={reportFilters} onFilters={setReportFilters} departments={departments} entities={entities} agenda={agenda}
            summary={summary} summaryError={summaryError} isAnalyst={isAnalyst} loading={summaryLoading}
            onOpenTask={t => setSheet({ kind: "detail", taskId: t.id })} />
        )}
      </main>

      <nav className="lgBottomBar glass" aria-label="Mobilná navigácia">
        {!isAnalyst ? <button type="button" aria-pressed={screen === "Plocha"} onClick={() => { setScreen("Plocha"); setView(defaultView); }}><svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>Plocha</button> : null}
        <button type="button" aria-pressed={screen === "Report"} onClick={() => setScreen("Report")}><svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 3a9 9 0 1 0 9 9h-9z" /><path d="M15 3.5A9 9 0 0 1 20.5 9H15z" /></svg>Report</button>
        {canCreate(role) ? <button type="button" className="lgFab" aria-label="Nová úloha" onClick={() => openCreate()}>+</button> : null}
      </nav>

      {toast ? (
        <div className="lgToast glass" role="status">
          <span>{toast.text}</span>
          {toast.undo ? <button type="button" className="lgLinkBtn" onClick={() => undoMove(toast.undo!)}>{toast.undo.label}</button> : null}
        </div>
      ) : null}

      {sheet?.kind === "detail" && sheetTask ? (
        <TaskDetail task={sheetTask} slots={(data?.slots ?? []).filter(s => s.taskId === sheetTask.id)} departments={departments} entities={entities}
          writable={canWrite(sheetTask, userId, role)} isOwnTask={sheetTask.createdBy === userId}
          onBack={() => setSheet(null)} onEdit={() => openEdit(sheetTask.id)} onShowInCalendar={showInCalendar} />
      ) : null}
      {sheet?.kind === "edit" && sheetTask ? (
        <TaskForm key={`edit-${sheetTask.id}-${formKey}`} mode="edit" initial={editBase ?? draftFromTask(sheetTask, firstSlot(sheetTask.id))} departments={departments} entities={entities}
          canShare={sheetTask.createdBy === userId} busy={busy} error={sheetError} onSave={d => void saveDraft(d)}
          start={formStart ?? undefined}
          conflict={conflict?.taskId === sheetTask.id ? conflict : null}
          onTakeLatest={() => { setConflict(null); setSheetError(""); setFormStart(null); setFormKey(k => k + 1); }}
          onClose={() => { setConflict(null); setSheet({ kind: "detail", taskId: sheetTask.id }); }} onArchive={() => void archive(sheetTask.id)} />
      ) : null}
      {sheet?.kind === "create" ? (
        <TaskForm key="create" mode="create" initial={sheet.draft} departments={departments} entities={entities} canShare busy={busy} error={sheetError}
          onSave={d => void saveDraft(d)} onClose={() => setSheet(null)} />
      ) : null}
    </div>
  );
}

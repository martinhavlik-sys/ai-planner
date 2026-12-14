// Prístup k testovaciemu Supabase (ai-planner-test) pre cloudový Planner.
// Token zostáva iba v sessionStorage tejto karty; nikdy sa nezapisuje do logov ani exportu.
import type { CloudTask, Department, Entity, Role, Slot, SummaryRow, TaskDraft, ChecklistItem, Status, Priority } from "./logic";
import { parseTime } from "./logic";

export const testProjectRef = "yqleboakzkowfxsmynfy";
const testProjectUrl = `https://${testProjectRef}.supabase.co`;
const sessionKey = "ai-planner-cloud-session-v1";

export type Session = { accessToken: string; refreshToken: string; expiresAt: number; userId: string; email: string };
export type Membership = { workspaceId: string; workspaceName: string; role: Role };
export type CloudData = { membership: Membership; memberships: Membership[]; departments: Department[]; entities: Entity[]; tasks: CloudTask[]; slots: Slot[] };

export class PlannerError extends Error { constructor(message: string, readonly kind: "auth" | "conflict" | "forbidden" | "network" | "config" | "other" = "other") { super(message); } }

function allowedHost(host: string): boolean {
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]" ||
    /^([a-z0-9-]+-)?ai-planner-(cloudflare|claude)-test\.martin-havlik\.workers\.dev$/.test(host);
}
export function configuration(): { ready: true; url: string; key: string } | { ready: false; message: string } {
  if (process.env.NEXT_PUBLIC_CLOUD_PLANNER !== "1") return { ready: false, message: "Cloudový Planner je v tejto zostave vypnutý." };
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim().replace(/\/$/, "");
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (url !== testProjectUrl) return { ready: false, message: "Konfigurácia nepatrí testovaciemu projektu ai-planner-test. Prihlásenie je zablokované." };
  if (!key || key.startsWith("sb_secret_")) return { ready: false, message: "Chýba verejný kľúč testovacieho projektu." };
  if (typeof window !== "undefined" && !allowedHost(window.location.hostname)) return { ready: false, message: "Táto adresa nie je povolená pre testovací Planner." };
  return { ready: true, url, key };
}
function config() { const c = configuration(); if (!c.ready) throw new PlannerError(c.message, "config"); return c; }

type Json = unknown;
async function call(path: string, init: { method?: string; body?: Json; token?: string; prefer?: string } = {}): Promise<{ status: number; data: Json; headers: Headers }> {
  const { url, key } = config();
  let response: Response;
  try {
    response = await fetch(url + path, {
      method: init.method ?? "GET", cache: "no-store", credentials: "omit", redirect: "error", signal: AbortSignal.timeout(15000),
      headers: { apikey: key, Authorization: `Bearer ${init.token ?? key}`, "Content-Type": "application/json", ...(init.prefer ? { Prefer: init.prefer } : {}) },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    });
  } catch { throw new PlannerError("Testovacie prostredie nie je dostupné. Skontrolujte pripojenie a skúste to znova.", "network"); }
  let data: Json = null;
  const text = await response.text();
  if (text) { try { data = JSON.parse(text); } catch { data = null; } }
  if (response.ok) return { status: response.status, data, headers: response.headers };
  const code = (data as { code?: string } | null)?.code;
  if (response.status === 401 && (code === "PGRST301" || code === "PGRST303" || path.startsWith("/auth/"))) throw new PlannerError(path.startsWith("/auth/v1/token") ? "Prihlásenie zlyhalo. Skontrolujte e-mail a heslo." : "Relácia vypršala. Prihláste sa znova.", "auth");
  if (code === "40001" || response.status === 409) throw new PlannerError("Záznam sa medzičasom zmenil. Načítal som aktuálny stav, skúste to znova.", "conflict");
  if (response.status === 401 || response.status === 403 || code === "42501") throw new PlannerError("Na túto operáciu nemáte oprávnenie.", "forbidden");
  if (response.status === 429) throw new PlannerError("Príliš veľa požiadaviek. Počkajte chvíľu.", "network");
  throw new PlannerError("Operácia zlyhala. Údaje sa nezmenili.", "other");
}

function storage(): Storage | null { try { return window.sessionStorage; } catch { return null; } }
export function storedSession(): Session | null {
  try {
    const raw = storage()?.getItem(sessionKey); if (!raw) return null;
    const s = JSON.parse(raw) as Session;
    return typeof s.accessToken === "string" && typeof s.refreshToken === "string" && typeof s.userId === "string" && Number.isFinite(s.expiresAt) ? s : null;
  } catch { return null; }
}
function store(session: Session | null) { const st = storage(); if (!st) return; if (session) st.setItem(sessionKey, JSON.stringify(session)); else st.removeItem(sessionKey); }
function toSession(data: Json): Session {
  const d = data as { access_token?: string; refresh_token?: string; expires_at?: number; expires_in?: number; user?: { id?: string; email?: string } };
  if (!d?.access_token || !d.refresh_token || !d.user?.id) throw new PlannerError("Neplatná odpoveď prihlásenia.", "auth");
  const expiresAt = d.expires_at ?? Math.floor(Date.now() / 1000) + (d.expires_in ?? 3600);
  return { accessToken: d.access_token, refreshToken: d.refresh_token, expiresAt, userId: d.user.id, email: d.user.email ?? "" };
}
export async function signIn(email: string, password: string): Promise<Session> {
  const { data } = await call("/auth/v1/token?grant_type=password", { method: "POST", body: { email: email.trim(), password } });
  const s = toSession(data); store(s); return s;
}
let refreshing: Promise<Session> | null = null;
/** Obnoví token, ak vyprší do minúty (alebo vždy pri `force`). Výpadok siete reláciu neruší; zamietnutá obnova áno. */
export async function freshSession(session: Session, force = false): Promise<Session> {
  if (!force && session.expiresAt * 1000 - Date.now() > 60_000) return session;
  refreshing ??= call("/auth/v1/token?grant_type=refresh_token", { method: "POST", body: { refresh_token: session.refreshToken } })
    .then(r => { const s = toSession(r.data); store(s); return s; })
    .catch(e => {
      if (e instanceof PlannerError && e.kind === "network") throw e;
      store(null);
      throw new PlannerError("Relácia vypršala. Prihláste sa znova.", "auth");
    })
    .finally(() => { refreshing = null; });
  return refreshing;
}
export async function signOut(session: Session | null): Promise<void> {
  store(null);
  if (!session) return;
  try { await call("/auth/v1/logout?scope=local", { method: "POST", token: session.accessToken, body: {} }); } catch { /* lokálne odhlásenie platí aj bez siete */ }
}

const statusSet = new Set(["Backlog", "Dnes", "Robi sa", "Caka", "Hotovo"]);
const prioritySet = new Set(["Nizka", "Stredna", "Vysoka"]);
function rows(data: Json): Record<string, unknown>[] { if (!Array.isArray(data)) throw new PlannerError("Neplatná odpoveď servera.", "other"); return data as Record<string, unknown>[]; }
const num = (v: unknown, f = 0) => typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : f;
const str = (v: unknown) => typeof v === "string" ? v : "";
function checklist(v: unknown): ChecklistItem[] {
  return Array.isArray(v) ? v.filter(x => x && typeof x === "object").map((x, i) => { const r = x as Record<string, unknown>; return { id: num(r.id, i + 1), text: str(r.text), done: r.done === true }; }).filter(c => c.text) : [];
}
function toTask(r: Record<string, unknown>): CloudTask {
  return { id: num(r.id), title: str(r.title), departmentId: r.department_id == null ? null : num(r.department_id), entityId: r.entity_id == null ? null : num(r.entity_id),
    status: (statusSet.has(str(r.status)) ? r.status : "Backlog") as Status, priority: (prioritySet.has(str(r.priority)) ? r.priority : "Stredna") as Priority,
    dueDate: str(r.due_date) || null, note: str(r.note), checklist: checklist(r.checklist), sharedWithTeam: r.shared_with_team === true,
    createdBy: str(r.created_by_user_id) || null, completedAt: str(r.completed_at) || null, writeVersion: num(r.write_version, 1) };
}
function toSlot(r: Record<string, unknown>): Slot {
  return { id: num(r.id), taskId: num(r.task_id), day: str(r.day), startHour: num(r.start_hour), duration: num(r.duration, 0.5), writeVersion: num(r.write_version, 1) };
}
const taskColumns = "id,title,department_id,entity_id,status,priority,due_date,note,checklist,shared_with_team,created_by_user_id,completed_at,write_version";
const slotColumns = "id,task_id,day,start_hour,duration,write_version";

export async function loadData(session: Session, preferredWorkspace?: string): Promise<CloudData> {
  const t = session.accessToken;
  const ms = rows((await call(`/rest/v1/workspace_members?select=workspace_id,role&user_id=eq.${session.userId}`, { token: t })).data);
  if (!ms.length) throw new PlannerError("Účet nie je členom žiadneho testovacieho priestoru.", "forbidden");
  const ids = ms.map(m => str(m.workspace_id)).filter(Boolean);
  const ws = rows((await call(`/rest/v1/workspaces?select=id,name&id=in.(${ids.join(",")})&archived_at=is.null`, { token: t })).data);
  const memberships: Membership[] = ms.map(m => ({ workspaceId: str(m.workspace_id), role: str(m.role) as Role, workspaceName: str(ws.find(w => w.id === m.workspace_id)?.name) || "Pracovný priestor" }))
    .filter(m => ws.some(w => w.id === m.workspaceId)).sort((a, b) => a.workspaceName.localeCompare(b.workspaceName, "sk"));
  const membership = memberships.find(m => m.workspaceId === preferredWorkspace) ?? memberships[0];
  if (!membership) throw new PlannerError("Priestor nie je dostupný.", "forbidden");
  const w = membership.workspaceId;
  const [deps, ents] = await Promise.all([
    call(`/rest/v1/departments?select=id,name,color&workspace_id=eq.${w}&archived_at=is.null&order=sort_order,name`, { token: t }),
    call(`/rest/v1/entities?select=id,name&workspace_id=eq.${w}&archived_at=is.null&order=sort_order,name`, { token: t }),
  ]);
  const departments = rows(deps.data).map(r => ({ id: num(r.id), name: str(r.name), color: /^#[0-9a-f]{6}$/i.test(str(r.color)) ? str(r.color) : "#8a94a3" }));
  const entities = rows(ents.data).map(r => ({ id: num(r.id), name: str(r.name) }));
  if (membership.role === "analyst") return { membership, memberships, departments, entities, tasks: [], slots: [] };
  const [ts, ss] = await Promise.all([
    call(`/rest/v1/tasks?select=${taskColumns}&workspace_id=eq.${w}&archived_at=is.null&order=id&limit=2000`, { token: t }),
    call(`/rest/v1/calendar_slots?select=${slotColumns}&workspace_id=eq.${w}&archived_at=is.null&order=day,start_hour&limit=5000`, { token: t }),
  ]);
  return { membership, memberships, departments, entities, tasks: rows(ts.data).map(toTask), slots: rows(ss.data).map(toSlot) };
}

function taskBody(d: TaskDraft, previous?: CloudTask) {
  const done = d.status === "Hotovo";
  return { title: d.title.trim(), department_id: d.departmentId, entity_id: d.entityId, status: d.status, priority: d.priority,
    due_date: d.dueDate || null, note: d.note, checklist: d.checklist, shared_with_team: d.sharedWithTeam,
    completed_at: done ? (previous?.completedAt ?? new Date().toISOString()) : null };
}
function single<T>(data: Json, map: (r: Record<string, unknown>) => T): T {
  const r = rows(data);
  if (r.length !== 1) throw new PlannerError("Záznam sa medzičasom zmenil alebo ho nemôžete upraviť. Údaje sa obnovia.", "conflict");
  return map(r[0]);
}

/** Vytvorí úlohu a jej blok. Ak sa úloha uloží, ale blok nie, vráti `slotError` (úloha sa nesmie vytvoriť druhýkrát). */
export async function createTask(session: Session, workspaceId: string, d: TaskDraft): Promise<{ task: CloudTask; slot: Slot | null; slotError?: PlannerError }> {
  const { completed_at, ...body } = taskBody(d);
  const created = single((await call("/rest/v1/tasks", { method: "POST", token: session.accessToken, prefer: "return=representation",
    body: { workspace_id: workspaceId, ...body } })).data, toTask);
  // completed_at nie je v INSERT grante; doplní sa druhým zápisom s verziou.
  let task = created;
  if (completed_at) task = single((await call(`/rest/v1/tasks?workspace_id=eq.${workspaceId}&id=eq.${created.id}&write_version=eq.${created.writeVersion}&select=${taskColumns}`,
    { method: "PATCH", token: session.accessToken, prefer: "return=representation", body: { completed_at, write_version: created.writeVersion + 1 } })).data, toTask);
  const start = parseTime(d.start);
  if (!d.day || start === null) return { task, slot: null };
  try {
    const slot = single((await call(`/rest/v1/calendar_slots?select=${slotColumns}`, { method: "POST", token: session.accessToken, prefer: "return=representation",
      body: { workspace_id: workspaceId, task_id: task.id, day: d.day, start_hour: start, duration: d.duration } })).data, toSlot);
    return { task, slot };
  } catch (e) {
    return { task, slot: null, slotError: e instanceof PlannerError ? e : new PlannerError("Blok sa nepodarilo uložiť.") };
  }
}

export async function updateTask(session: Session, workspaceId: string, task: CloudTask, slot: Slot | undefined, d: TaskDraft): Promise<{ task: CloudTask; slot: Slot | null }> {
  const t = session.accessToken;
  const next = single((await call(`/rest/v1/tasks?workspace_id=eq.${workspaceId}&id=eq.${task.id}&write_version=eq.${task.writeVersion}&select=${taskColumns}`,
    { method: "PATCH", token: t, prefer: "return=representation", body: { ...taskBody(d, task), write_version: task.writeVersion + 1 } })).data, toTask);
  const start = parseTime(d.start);
  if (slot && d.day && start !== null) {
    if (slot.day === d.day && slot.startHour === start && slot.duration === d.duration) return { task: next, slot };
    const s = single((await call(`/rest/v1/calendar_slots?workspace_id=eq.${workspaceId}&id=eq.${slot.id}&write_version=eq.${slot.writeVersion}&select=${slotColumns}`,
      { method: "PATCH", token: t, prefer: "return=representation", body: { day: d.day, start_hour: start, duration: d.duration, write_version: slot.writeVersion + 1 } })).data, toSlot);
    return { task: next, slot: s };
  }
  if (!slot && d.day && start !== null) {
    const s = single((await call(`/rest/v1/calendar_slots?select=${slotColumns}`, { method: "POST", token: t, prefer: "return=representation",
      body: { workspace_id: workspaceId, task_id: task.id, day: d.day, start_hour: start, duration: d.duration } })).data, toSlot);
    return { task: next, slot: s };
  }
  if (slot && !d.day) {
    await call(`/rest/v1/calendar_slots?workspace_id=eq.${workspaceId}&id=eq.${slot.id}&write_version=eq.${slot.writeVersion}`,
      { method: "PATCH", token: t, prefer: "return=minimal", body: { archived_at: new Date().toISOString(), write_version: slot.writeVersion + 1 } });
    return { task: next, slot: null };
  }
  return { task: next, slot: slot ?? null };
}

export async function moveSlot(session: Session, workspaceId: string, slot: Slot, day: string, startHour: number): Promise<Slot> {
  return single((await call(`/rest/v1/calendar_slots?workspace_id=eq.${workspaceId}&id=eq.${slot.id}&write_version=eq.${slot.writeVersion}&select=${slotColumns}`,
    { method: "PATCH", token: session.accessToken, prefer: "return=representation", body: { day, start_hour: startHour, write_version: slot.writeVersion + 1 } })).data, toSlot);
}

export async function archiveTask(session: Session, workspaceId: string, task: CloudTask): Promise<void> {
  single((await call(`/rest/v1/tasks?workspace_id=eq.${workspaceId}&id=eq.${task.id}&write_version=eq.${task.writeVersion}&select=id`,
    { method: "PATCH", token: session.accessToken, prefer: "return=representation", body: { archived_at: new Date().toISOString(), write_version: task.writeVersion + 1 } })).data, r => r);
}

export async function reportSummary(session: Session, workspaceId: string, from: string, to: string): Promise<SummaryRow[]> {
  const data = rows((await call("/rest/v1/rpc/report_summary", { method: "POST", token: session.accessToken, body: { w: workspaceId, date_from: from, date_to: to } })).data);
  return data.map(r => ({ departmentId: r.department_id == null ? null : num(r.department_id), departmentName: str(r.department_name), departmentColor: str(r.department_color) || "#8a94a3",
    taskCount: num(r.task_count), plannedHours: num(r.planned_hours), completedTaskCount: num(r.completed_task_count) }));
}

// Čisté funkcie cloudového Plannera (bez importov, testovateľné cez node --test).

export type Role = "owner" | "admin" | "user" | "member" | "analyst";
export type Status = "Backlog" | "Dnes" | "Robi sa" | "Caka" | "Hotovo";
export type Priority = "Nizka" | "Stredna" | "Vysoka";
export type Department = { id: number; name: string; color: string };
export type Entity = { id: number; name: string };
export type ChecklistItem = { id: number; text: string; done: boolean };
export type CloudTask = {
  id: number; title: string; departmentId: number | null; entityId: number | null;
  status: Status; priority: Priority; dueDate: string | null; note: string; checklist: ChecklistItem[];
  sharedWithTeam: boolean; createdBy: string | null; completedAt: string | null; writeVersion: number;
};
export type Slot = { id: number; taskId: number; day: string; startHour: number; duration: number; writeVersion: number };
export type SummaryRow = { departmentId: number | null; departmentName: string; departmentColor: string; taskCount: number; plannedHours: number; completedTaskCount: number };
export type DefaultView = "Kalendar" | "Tabulka" | "Kanban";
export type RangeKey = "1" | "3" | "5" | "7";

export const statuses: Status[] = ["Backlog", "Dnes", "Robi sa", "Caka", "Hotovo"];
export const statusLabels: Record<Status, string> = { Backlog: "Zásobník", Dnes: "Dnes", "Robi sa": "Robí sa", Caka: "Čaká", Hotovo: "Hotovo" };
export const priorities: Priority[] = ["Nizka", "Stredna", "Vysoka"];
export const priorityLabels: Record<Priority, string> = { Nizka: "Nízka", Stredna: "Stredná", Vysoka: "Vysoká" };
export const roleLabels: Record<Role, string> = { owner: "Vlastník", admin: "Správca", user: "Tvorca", member: "Tímový prehľad", analyst: "Analytik" };
export const dayStartHour = 6;
export const dayEndHour = 22;

export function pad(n: number): string { return String(n).padStart(2, "0"); }
export function isoDate(d: Date): string { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
export function parseIso(value: string): Date {
  const [y, m, d] = value.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12);
}
export function addDays(value: string, days: number): string { const d = parseIso(value); d.setDate(d.getDate() + days); return isoDate(d); }
export function mondayOf(value: string): string { const d = parseIso(value); return addDays(value, -((d.getDay() + 6) % 7)); }

/** Čas vždy celý, napr. 9:00 → "09:00", 16.5 → "16:30". */
export function timeLabel(hour: number): string {
  const total = Math.round(hour * 60);
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}
export function parseTime(value: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h + min / 60;
}
export function durationLabel(hours: number): string {
  const total = Math.round(hours * 60);
  const h = Math.floor(total / 60), m = total % 60;
  return h && m ? `${h} h ${m} min` : h ? `${h} h` : `${m} min`;
}
export function hoursLabel(hours: number): string {
  const v = Math.round(hours * 100) / 100;
  return `${String(v).replace(".", ",")} h`;
}

/** Časové pásmo tímu: dnešok, aktuálny čas a bloky sa počítajú v ňom, nie v pásme zariadenia. */
export const teamTimeZone = "Europe/Bratislava";
/** Kalendárny deň a hodina (desatinne) okamihu `at` v pásme `tz`. Funguje aj cez prechod na letný čas. */
export function zonedNow(at: Date, tz = teamTimeZone): { day: string; hour: number } {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at).map(p => [p.type, p.value]));
  return { day: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) + Number(parts.minute) / 60 };
}
export function todayInTeamZone(at = new Date()): string { return zonedNow(at).day; }

/** Najbližší nasledujúci polhodinový čas v pásme tímu (9:07 → 9:30, 9:30 → 10:00). */
export function nextHalfHour(at: Date): { day: string; startHour: number } {
  const z = zonedNow(at);
  const minutes = Math.round(z.hour * 60);
  let next = Math.floor(minutes / 30) * 30 + 30;
  let day = z.day;
  if (next > 23.5 * 60) { next = dayStartHour * 60 + 0; day = addDays(day, 1); }
  return { day, startHour: next / 60 };
}

/** Zarovnanie na 30 minút v rámci viditeľného dňa, bez zmeny trvania. */
export function snapStart(hour: number, duration: number): number {
  const snapped = Math.round(hour * 2) / 2;
  return Math.min(Math.max(snapped, 0), Math.min(23.5, 24 - duration));
}

export function rangeDays(anchor: string, range: RangeKey): string[] {
  const start = range === "5" || range === "7" ? mondayOf(anchor) : anchor;
  return Array.from({ length: Number(range) }, (_, i) => addDays(start, i));
}
export function shiftAnchor(anchor: string, range: RangeKey, direction: -1 | 1): string {
  const step = range === "5" || range === "7" ? 7 : Number(range);
  return addDays(anchor, direction * step);
}
const weekdays = ["ne", "po", "ut", "st", "št", "pi", "so"];
export function dayLabel(value: string): string { const d = parseIso(value); return `${weekdays[d.getDay()]} ${d.getDate()}. ${d.getMonth() + 1}.`; }
export function longDate(value: string): string { const d = parseIso(value); return `${d.getDate()}. ${d.getMonth() + 1}. ${d.getFullYear()}`; }

/** Pozícia bloku v dennom stĺpci (v %). */
export function blockBox(slot: Pick<Slot, "startHour" | "duration">, from = dayStartHour, to = dayEndHour) {
  const span = to - from;
  const start = Math.max(slot.startHour, from), end = Math.min(slot.startHour + slot.duration, to);
  return { top: ((start - from) / span) * 100, height: Math.max(((end - start) / span) * 100, 100 / (span * 4)), visible: end > from && start < to };
}
/** Hodina podľa pozície v stĺpci, zarovnaná na 30 min. */
export function hourAtRatio(ratio: number, from = dayStartHour, to = dayEndHour): number {
  return Math.floor((from + Math.min(Math.max(ratio, 0), 0.9999) * (to - from)) * 2) / 2;
}

/** Prekrývajúce sa bloky v jednom dni dostanú stĺpce. */
export function layoutDay<T extends { startHour: number; duration: number }>(items: T[]): { item: T; column: number; columns: number }[] {
  const sorted = [...items].sort((a, b) => a.startHour - b.startHour || b.duration - a.duration);
  const result: { item: T; column: number; columns: number }[] = [];
  let group: { item: T; column: number; columns: number }[] = [];
  let groupEnd = -1;
  const flush = () => { const cols = Math.max(1, ...group.map(g => g.column + 1)); group.forEach(g => { g.columns = cols; }); result.push(...group); group = []; };
  for (const item of sorted) {
    if (group.length && item.startHour >= groupEnd) { flush(); groupEnd = -1; }
    const used = new Set(group.filter(g => g.item.startHour + g.item.duration > item.startHour).map(g => g.column));
    let column = 0; while (used.has(column)) column++;
    group.push({ item, column, columns: 1 });
    groupEnd = Math.max(groupEnd, item.startHour + item.duration);
  }
  if (group.length) flush();
  return result;
}

export function canWrite(task: Pick<CloudTask, "createdBy">, userId: string, role: Role): boolean {
  if (role === "owner" || role === "admin") return true;
  if (role === "user" || role === "member") return task.createdBy === userId;
  return false;
}
export function canCreate(role: Role): boolean { return role !== "analyst"; }

export type AgendaTask = { task: CloudTask; hours: number };
export type AgendaGroup = { departmentId: number | null; name: string; color: string; hours: number; tasks: AgendaTask[] };
/** Report ako agenda: oddelenie → úlohy, plánované hodiny z blokov v období. */
export function buildAgenda(tasks: CloudTask[], slots: Slot[], departments: Department[], from: string, to: string,
  options: { onlyCompleted?: boolean; departmentId?: number | "all"; entityId?: number | "all" } = {}): { groups: AgendaGroup[]; total: number; taskCount: number } {
  const byTask = new Map<number, number>();
  for (const s of slots) if (s.day >= from && s.day <= to) byTask.set(s.taskId, (byTask.get(s.taskId) ?? 0) + s.duration);
  const groups = new Map<string, AgendaGroup>();
  for (const task of tasks) {
    const hours = byTask.get(task.id);
    if (hours === undefined) continue;
    if (options.onlyCompleted && task.status !== "Hotovo" && !task.completedAt) continue;
    if (options.departmentId !== undefined && options.departmentId !== "all" && task.departmentId !== options.departmentId) continue;
    if (options.entityId !== undefined && options.entityId !== "all" && task.entityId !== options.entityId) continue;
    const dept = departments.find(d => d.id === task.departmentId);
    const key = String(task.departmentId ?? "none");
    const group = groups.get(key) ?? { departmentId: task.departmentId, name: dept?.name ?? "Bez oddelenia", color: dept?.color ?? "#8a94a3", hours: 0, tasks: [] };
    group.hours += hours; group.tasks.push({ task, hours });
    groups.set(key, group);
  }
  const list = [...groups.values()].sort((a, b) => b.hours - a.hours || a.name.localeCompare(b.name, "sk"));
  list.forEach(g => g.tasks.sort((a, b) => b.hours - a.hours || a.task.title.localeCompare(b.task.title, "sk")));
  return { groups: list, total: list.reduce((n, g) => n + g.hours, 0), taskCount: list.reduce((n, g) => n + g.tasks.length, 0) };
}

/** Oblúky prstencového grafu (SVG path) pre podiely. */
export function donutArcs(values: { value: number; color: string; label: string }[], r = 42, inner = 26, cx = 50, cy = 50) {
  const total = values.reduce((n, v) => n + v.value, 0);
  if (total <= 0) return [];
  let angle = -Math.PI / 2;
  return values.filter(v => v.value > 0).map(v => {
    const sweep = Math.min((v.value / total) * Math.PI * 2, Math.PI * 2 - 0.0001);
    const a0 = angle, a1 = angle + sweep; angle = a1;
    const large = sweep > Math.PI ? 1 : 0;
    const p = (rad: number, radius: number) => `${(cx + radius * Math.cos(rad)).toFixed(3)} ${(cy + radius * Math.sin(rad)).toFixed(3)}`;
    return { ...v, share: v.value / total,
      d: `M ${p(a0, r)} A ${r} ${r} 0 ${large} 1 ${p(a1, r)} L ${p(a1, inner)} A ${inner} ${inner} 0 ${large} 0 ${p(a0, inner)} Z` };
  });
}

export type TaskDraft = { title: string; day: string; start: string; duration: number; departmentId: number | null; entityId: number | null;
  status: Status; priority: Priority; dueDate: string; note: string; sharedWithTeam: boolean; checklist: ChecklistItem[] };
export function draftFromTask(task: CloudTask, slot?: Slot): TaskDraft {
  return { title: task.title, day: slot?.day ?? "", start: slot ? timeLabel(slot.startHour) : "", duration: slot?.duration ?? 0.5,
    departmentId: task.departmentId, entityId: task.entityId, status: task.status, priority: task.priority,
    dueDate: task.dueDate ?? "", note: task.note, sharedWithTeam: task.sharedWithTeam, checklist: task.checklist.map(c => ({ ...c })) };
}
export function sameDraft(a: TaskDraft, b: TaskDraft): boolean { return JSON.stringify(a) === JSON.stringify(b); }
export function validateDraft(d: TaskDraft): string {
  if (!d.title.trim()) return "Vyplňte predmet úlohy.";
  if (d.title.length > 300) return "Predmet môže mať najviac 300 znakov.";
  if (d.day || d.start) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.day)) return "Zadajte dátum bloku.";
    const start = parseTime(d.start);
    if (start === null) return "Zadajte čas v tvare 16:00 alebo 16:30.";
    if (!(d.duration >= 0.25 && d.duration <= 12)) return "Trvanie musí byť od 15 minút do 12 hodín.";
    if (start + d.duration > 24) return "Blok musí skončiť do polnoci.";
  }
  if (d.dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(d.dueDate)) return "Neplatný termín dokončenia.";
  return "";
}
export function matchesQuery(task: CloudTask, query: string, departments: Department[], entities: Entity[]): boolean {
  const q = query.trim().toLocaleLowerCase("sk");
  if (!q) return true;
  const dept = departments.find(d => d.id === task.departmentId)?.name ?? "";
  const ent = entities.find(e => e.id === task.entityId)?.name ?? "";
  return [task.title, dept, ent].some(v => v.toLocaleLowerCase("sk").includes(q));
}

/** Slovenské tvary: 1 úloha, 2–4 úlohy, 5+ úloh. */
export function plural(n: number, one: string, few: string, many: string): string { return `${n} ${n === 1 ? one : n >= 2 && n <= 4 ? few : many}`; }
/** Polhodinové časy 00:00–23:30 (+ aktuálna hodnota, ak nie je na pol hodine). */
export function timeOptions(current = ""): string[] {
  const list = Array.from({ length: 48 }, (_, i) => timeLabel(i / 2));
  return current && !list.includes(current) && parseTime(current) !== null ? [...list, current].sort() : list;
}

const fieldLabels: [keyof TaskDraft | "block", string][] = [["title", "predmet"], ["block", "pracovný blok"], ["departmentId", "oddelenie"], ["entityId", "entita"],
  ["status", "stav"], ["priority", "priorita"], ["dueDate", "termín dokončenia"], ["note", "poznámka"], ["checklist", "kontrolný zoznam"], ["sharedWithTeam", "zdieľanie"]];
/** Ktoré polia sa líšia medzi dvoma verziami úlohy (na vysvetlenie konfliktu). */
export function changedFields(a: TaskDraft, b: TaskDraft): string[] {
  return fieldLabels.filter(([k]) => k === "block"
    ? a.day !== b.day || a.start !== b.start || a.duration !== b.duration
    : JSON.stringify(a[k]) !== JSON.stringify(b[k])).map(([, label]) => label);
}

/** Zlúčenie pri konflikte: polia, ktoré som zmenil oproti svojej východiskovej verzii, platia moje;
 *  všetko ostatné sa prevezme z aktuálnej verzie (zmeny kolegu sa nevrátia). Blok sa berie ako celok. */
export function mergeDraft(latest: TaskDraft, mine: TaskDraft, base: TaskDraft): { merged: TaskDraft; mineChanged: string[] } {
  const merged: TaskDraft = { ...latest };
  const pick = <K extends keyof TaskDraft>(k: K) => { merged[k] = mine[k]; };
  const blockChanged = mine.day !== base.day || mine.start !== base.start || mine.duration !== base.duration;
  if (blockChanged) { pick("day"); pick("start"); pick("duration"); }
  for (const k of ["title", "departmentId", "entityId", "status", "priority", "dueDate", "note", "checklist", "sharedWithTeam"] as const) {
    if (JSON.stringify(mine[k]) !== JSON.stringify(base[k])) pick(k);
  }
  return { merged, mineChanged: changedFields(base, mine) };
}

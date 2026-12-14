"use client";

import { useEffect, useRef, useState, type ReactNode, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import type { CloudTask, Department, RangeKey, Slot } from "./logic";
import { blockBox, dayEndHour, dayLabel, dayStartHour, hourAtRatio, layoutDay, todayInTeamZone, zonedNow, rangeDays, shiftAnchor, snapStart, timeLabel, addDays, parseIso, mondayOf } from "./logic";

type Props = {
  tasks: CloudTask[]; slots: Slot[]; departments: Department[];
  anchor: string; range: RangeKey; focusSlotId: number | null;
  canMove: (task: CloudTask) => boolean; canCreate: boolean;
  onAnchor: (day: string) => void; onRange: (range: RangeKey) => void;
  onOpen: (task: CloudTask) => void; onCreateAt: (day: string, hour: number) => void;
  onMove: (slot: Slot, day: string, startHour: number) => void;
  /** Prvok na začiatku lišty kalendára (prepínač pohľadov), aby mobil nemal ďalší riadok. */
  leading?: ReactNode;
};
type Drag = { slot: Slot; task: CloudTask; pointerId: number; pointerType: string; x: number; y: number; grabOffset: number; startedAt: number; active: boolean; target: { day: string; start: number } | null };

const hours = Array.from({ length: dayEndHour - dayStartHour }, (_, i) => dayStartHour + i);
const rangeOptions: { key: RangeKey; label: string; wide?: boolean }[] = [{ key: "1", label: "Deň" }, { key: "3", label: "3 dni" }, { key: "5", label: "5 dní", wide: true }, { key: "7", label: "Týždeň", wide: true }];
const monthNames = ["január", "február", "marec", "apríl", "máj", "jún", "júl", "august", "september", "október", "november", "december"];

export default function CalendarView(p: Props) {
  const days = rangeDays(p.anchor, p.range);
  const [today, setToday] = useState(() => todayInTeamZone());
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const longPress = useRef<number | null>(null);
  const suppressClick = useRef(0);
  const scroller = useRef<HTMLDivElement>(null);
  const [monthOpen, setMonthOpen] = useState(false);
  const [nowHour, setNowHour] = useState<number | null>(null);

  useEffect(() => {
    const tick = () => { const z = zonedNow(new Date()); setNowHour(z.hour); setToday(z.day); };
    tick(); const t = window.setInterval(tick, 60_000); return () => window.clearInterval(t);
  }, []);
  // Po otvorení posunúť na aktuálny čas, resp. na zvýraznený blok.
  useEffect(() => {
    const el = scroller.current; if (!el) return;
    const target = p.focusSlotId ? el.querySelector<HTMLElement>(`[data-slot="${p.focusSlotId}"]`) : null;
    if (target) { target.scrollIntoView({ block: "center", inline: "center", behavior: "smooth" }); return; }
    const h = Math.max((nowHour ?? 8) - 1.5, dayStartHour);
    el.scrollTop = ((h - dayStartHour) / (dayEndHour - dayStartHour)) * (el.scrollHeight - 48);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.focusSlotId, p.anchor, p.range]);
  // Počas presunu na dotyk zablokovať posúvanie stránky (iba po dlhom podržaní).
  useEffect(() => {
    const block = (e: TouchEvent) => { if (dragRef.current?.active) e.preventDefault(); };
    document.addEventListener("touchmove", block, { passive: false });
    return () => document.removeEventListener("touchmove", block);
  }, []);

  const update = (next: Drag | null) => { dragRef.current = next; setDrag(next); };
  const clearLong = () => { if (longPress.current) { window.clearTimeout(longPress.current); longPress.current = null; } };
  const activate = (d: Drag) => {
    const next = { ...d, active: true };
    update(next);
    try { navigator.vibrate?.(12); } catch { /* haptika nie je dostupná */ }
  };
  const targetAt = (x: number, y: number, d: Drag) => {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-day]");
    if (!el) return d.target;
    const rect = el.getBoundingClientRect();
    const hour = dayStartHour + ((y - rect.top) / rect.height) * (dayEndHour - dayStartHour) - d.grabOffset;
    return { day: el.dataset.day!, start: snapStart(hour, d.slot.duration) };
  };

  function onBlockDown(e: ReactPointerEvent<HTMLButtonElement>, slot: Slot, task: CloudTask) {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const rect = e.currentTarget.getBoundingClientRect();
    const grabOffset = ((e.clientY - rect.top) / rect.height) * slot.duration;
    const d: Drag = { slot, task, pointerId: e.pointerId, pointerType: e.pointerType, x: e.clientX, y: e.clientY, grabOffset, startedAt: Date.now(), active: false, target: null };
    update(d);
    if (!p.canMove(task)) return;
    if (e.pointerType === "mouse") { try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignorovať */ } }
    else { clearLong(); longPress.current = window.setTimeout(() => { if (dragRef.current && !dragRef.current.active) activate(dragRef.current); }, 380); }
  }
  function onBlockMove(e: ReactPointerEvent<HTMLButtonElement>) {
    const d = dragRef.current; if (!d || d.pointerId !== e.pointerId) return;
    const moved = Math.hypot(e.clientX - d.x, e.clientY - d.y);
    if (!d.active) {
      // Myš: ťahanie až po zreteľnom pohybe a krátkom podržaní, aby obyčajný klik blok neposunul.
      if (d.pointerType === "mouse" && moved > 8 && Date.now() - d.startedAt > 150 && p.canMove(d.task)) activate({ ...d, target: targetAt(e.clientX, e.clientY, d) });
      else if (d.pointerType !== "mouse" && moved > 10) { clearLong(); update(null); }   // obyčajný swipe posúva stránku
      return;
    }
    e.preventDefault();
    update({ ...d, target: targetAt(e.clientX, e.clientY, d) });
  }
  function onBlockUp(e: ReactPointerEvent<HTMLButtonElement>) {
    clearLong();
    const d = dragRef.current; if (!d || d.pointerId !== e.pointerId) return;
    update(null);
    suppressClick.current = Date.now();
    if (d.active) {
      if (d.target && (d.target.day !== d.slot.day || d.target.start !== d.slot.startHour)) p.onMove(d.slot, d.target.day, d.target.start);
      return;
    }
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 12) p.onOpen(d.task);
  }
  function onBlockCancel() { clearLong(); update(null); }
  function onColumnClick(e: ReactMouseEvent<HTMLDivElement>, day: string) {
    if (!p.canCreate || Date.now() - suppressClick.current < 350) return;
    if ((e.target as HTMLElement).closest("[data-slot]")) return;
    const rect = e.currentTarget.getBoundingClientRect();
    p.onCreateAt(day, hourAtRatio((e.clientY - rect.top) / rect.height));
  }

  const anchorDate = parseIso(p.anchor);
  const title = p.range === "1" ? dayLabel(p.anchor) : `${dayLabel(days[0])} – ${dayLabel(days[days.length - 1])}`;
  const monthStart = `${anchorDate.getFullYear()}-${String(anchorDate.getMonth() + 1).padStart(2, "0")}-01`;
  const gridStart = mondayOf(monthStart);
  const monthCells = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));

  return (
    <section className={`lgCalendar${p.range === "1" ? " lgOneDay" : ""}`} aria-label="Kalendár">
      <div className="lgCalToolbar">
        {p.leading}
        <div className="lgSegment lgRangeSeg" role="group" aria-label="Rozsah">
          {rangeOptions.map(o => <button key={o.key} type="button" className={o.wide ? "lgWideOnly" : undefined} aria-pressed={p.range === o.key} onClick={() => p.onRange(o.key)}>{o.label}</button>)}
        </div>
        <div className="lgCalNav">
          <button type="button" className="lgIconBtn lgWideOnly" aria-label="Predchádzajúce obdobie" onClick={() => p.onAnchor(shiftAnchor(p.anchor, p.range, -1))}>‹</button>
          <button type="button" className="lgPill" onClick={() => p.onAnchor(today)}>Dnes</button>
          <button type="button" className="lgIconBtn lgWideOnly" aria-label="Nasledujúce obdobie" onClick={() => p.onAnchor(shiftAnchor(p.anchor, p.range, 1))}>›</button>
          <button type="button" className="lgCalTitle lgWideOnly" aria-expanded={monthOpen} onClick={() => setMonthOpen(v => !v)} title="Mesačný navigátor">{title}</button>
        </div>
      </div>
      {p.range === "1" ? (
        <div className="lgDayStrip" role="group" aria-label="Výber dňa">
          {Array.from({ length: 7 }, (_, i) => addDays(p.anchor, i - 3)).map(d => (
            <button key={d} type="button" aria-pressed={d === p.anchor} className={d === today ? "isToday" : undefined} onClick={() => p.onAnchor(d)}>
              <small>{dayLabel(d).split(" ")[0]}</small><strong>{parseIso(d).getDate()}</strong>
            </button>
          ))}
        </div>
      ) : null}
      {monthOpen ? (
        <div className="lgMonth glass" role="dialog" aria-label="Mesačný navigátor">
          <div className="lgMonthHead">
            <button type="button" className="lgIconBtn" aria-label="Predchádzajúci mesiac" onClick={() => p.onAnchor(addDays(monthStart, -1))}>‹</button>
            <strong>{monthNames[anchorDate.getMonth()]} {anchorDate.getFullYear()}</strong>
            <button type="button" className="lgIconBtn" aria-label="Nasledujúci mesiac" onClick={() => p.onAnchor(addDays(monthStart, 32).slice(0, 8) + "01")}>›</button>
          </div>
          <div className="lgMonthGrid">
            {["po", "ut", "st", "št", "pi", "so", "ne"].map(d => <span key={d}>{d}</span>)}
            {monthCells.map(d => (
              <button key={d} type="button" className={[d.slice(0, 7) !== monthStart.slice(0, 7) ? "outside" : "", d === today ? "isToday" : "", days.includes(d) ? "inRange" : ""].join(" ")}
                onClick={() => { p.onAnchor(d); setMonthOpen(false); }}>{parseIso(d).getDate()}</button>
            ))}
          </div>
        </div>
      ) : null}
      <div className="lgCalScroll" ref={scroller}>
        <div className="lgCalGrid" style={{ gridTemplateColumns: `52px repeat(${days.length}, minmax(${days.length > 3 ? 120 : 0}px, 1fr))` }}>
          <div className="lgCalCorner" />
          {days.map(d => <div key={d} className={`lgCalHead${d === today ? " isToday" : ""}`}>{dayLabel(d)}</div>)}
          <div className="lgHourAxis">
            {hours.map(h => <span key={h} style={{ top: `${((h - dayStartHour) / (dayEndHour - dayStartHour)) * 100}%` }}>{timeLabel(h)}</span>)}
          </div>
          {days.map(day => {
            const daySlots = p.slots.filter(s => s.day === day);
            const laid = layoutDay(daySlots);
            const ghost = drag?.active && drag.target?.day === day ? drag : null;
            return (
              <div key={day} className={`lgDayCol${day === today ? " isToday" : ""}`} data-day={day} onClick={e => onColumnClick(e, day)}
                aria-label={`${dayLabel(day)}${p.canCreate ? " – kliknutím do voľného miesta vytvoríte úlohu" : ""}`}>
                {hours.map(h => <div key={h} className="lgHourLine" style={{ top: `${((h - dayStartHour) / (dayEndHour - dayStartHour)) * 100}%` }} />)}
                {day === today && nowHour !== null && nowHour >= dayStartHour && nowHour <= dayEndHour
                  ? <div className="lgNow" style={{ top: `${((nowHour - dayStartHour) / (dayEndHour - dayStartHour)) * 100}%` }} /> : null}
                {laid.map(({ item: slot, column, columns }) => {
                  const task = p.tasks.find(t => t.id === slot.taskId); if (!task) return null;
                  const box = blockBox(slot); if (!box.visible) return null;
                  const color = p.departments.find(dd => dd.id === task.departmentId)?.color ?? "#8a94a3";
                  const movable = p.canMove(task);
                  const lifting = drag?.slot.id === slot.id && drag.active;
                  return (
                    <button key={slot.id} type="button" data-slot={slot.id}
                      className={`lgBlock${movable ? "" : " isReadOnly"}${lifting ? " isLifting" : ""}${p.focusSlotId === slot.id ? " isFocused" : ""}${task.status === "Hotovo" ? " isDone" : ""}${slot.duration <= 0.5 ? " isShort" : ""}`}
                      style={{ top: `${box.top}%`, height: `${box.height}%`, left: `calc(${(column / columns) * 100}% + 2px)`, width: `calc(${100 / columns}% - 4px)`, ["--dept" as string]: color }}
                      onPointerDown={e => onBlockDown(e, slot, task)} onPointerMove={onBlockMove} onPointerUp={onBlockUp} onPointerCancel={onBlockCancel}
                      onContextMenu={e => e.preventDefault()}
                      onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); p.onOpen(task); } }}
                      aria-label={`${task.title}, ${timeLabel(slot.startHour)}–${timeLabel(slot.startHour + slot.duration)}${movable ? "" : ", iba na čítanie"}`}>
                      <strong>{task.title}</strong>
                      <small>{timeLabel(slot.startHour)}–{timeLabel(slot.startHour + slot.duration)}</small>
                    </button>
                  );
                })}
                {ghost?.target ? (
                  <div className="lgGhost" style={{ top: `${blockBox({ startHour: ghost.target.start, duration: ghost.slot.duration }).top}%`, height: `${blockBox({ startHour: ghost.target.start, duration: ghost.slot.duration }).height}%`,
                    ["--dept" as string]: p.departments.find(dd => dd.id === ghost.task.departmentId)?.color ?? "#8a94a3" }} aria-hidden="true">
                    <strong>{ghost.task.title}</strong><small>{timeLabel(ghost.target.start)}–{timeLabel(ghost.target.start + ghost.slot.duration)}</small>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

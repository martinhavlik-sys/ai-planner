"use client";

import { useState } from "react";
import type { AgendaGroup, CloudTask, Department, Entity, SummaryRow } from "./logic";
import { donutArcs, hoursLabel, longDate, plural } from "./logic";

function Donut({ items, total, caption }: { items: { value: number; color: string; label: string }[]; total: string; caption: string }) {
  const arcs = donutArcs(items);
  return (
    <figure className="lgDonut glass">
      <svg viewBox="0 0 100 100" role="img" aria-label={`Podiel ${caption} podľa oddelení`}>
        {arcs.length ? arcs.map(a => <path key={a.label} d={a.d} fill={a.color}><title>{`${a.label}: ${Math.round(a.share * 100)} %`}</title></path>)
          : <circle cx="50" cy="50" r="34" fill="none" stroke="currentColor" strokeOpacity=".15" strokeWidth="16" />}
        <text x="50" y="49" textAnchor="middle" className="lgDonutValue">{total}</text>
        <text x="50" y="60" textAnchor="middle" className="lgDonutCaption">{caption}</text>
      </svg>
      <figcaption>
        {arcs.map(a => <span key={a.label}><i style={{ background: a.color }} />{a.label} · {Math.round(a.share * 100)} %</span>)}
      </figcaption>
    </figure>
  );
}

export type ReportFilters = { from: string; to: string; onlyCompleted: boolean; departmentId: number | "all"; entityId: number | "all" };

export default function ReportView({ filters, onFilters, departments, entities, agenda, summary, summaryError, isAnalyst, loading, onOpenTask }: {
  filters: ReportFilters; onFilters: (next: ReportFilters) => void; departments: Department[]; entities: Entity[];
  agenda: { groups: AgendaGroup[]; total: number; taskCount: number } | null; summary: SummaryRow[] | null; summaryError: string;
  isAnalyst: boolean; loading: boolean; onOpenTask: (task: CloudTask) => void;
}) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const set = <K extends keyof ReportFilters>(k: K, v: ReportFilters[K]) => onFilters({ ...filters, [k]: v });
  const summaryRows = (summary ?? []).filter(r => filters.departmentId === "all" || r.departmentId === filters.departmentId);
  const analystTotal = summaryRows.reduce((n, r) => n + r.plannedHours, 0);
  const analystTasks = summaryRows.reduce((n, r) => n + (filters.onlyCompleted ? r.completedTaskCount : r.taskCount), 0);
  const total = isAnalyst ? analystTotal : agenda?.total ?? 0;
  const count = isAnalyst ? analystTasks : agenda?.taskCount ?? 0;
  const chart = isAnalyst
    ? summaryRows.map(r => ({ value: filters.onlyCompleted ? r.completedTaskCount : r.plannedHours, color: r.departmentColor, label: r.departmentName }))
    : (agenda?.groups ?? []).map(g => ({ value: g.hours, color: g.color, label: g.name }));
  return (
    <section className="lgReport" aria-label="Report">
      <div className="lgReportBar glass">
        <label>Od<input type="date" value={filters.from} onChange={e => set("from", e.target.value)} /></label>
        <label>Do<input type="date" value={filters.to} onChange={e => set("to", e.target.value)} /></label>
        <label className="lgToggle"><input type="checkbox" checked={filters.onlyCompleted} onChange={e => set("onlyCompleted", e.target.checked)} /> Len dokončené</label>
        <button type="button" className="lgPill" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(v => !v)}>Filtre{filters.departmentId !== "all" || filters.entityId !== "all" ? " •" : ""}</button>
        {filtersOpen ? (
          <div className="lgFilterRow">
            <label>Oddelenie
              <select value={filters.departmentId} onChange={e => set("departmentId", e.target.value === "all" ? "all" : Number(e.target.value))}>
                <option value="all">Všetky oddelenia</option>{departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </label>
            {!isAnalyst ? (
              <label>Entita
                <select value={filters.entityId} onChange={e => set("entityId", e.target.value === "all" ? "all" : Number(e.target.value))}>
                  <option value="all">Všetky entity</option>{entities.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </label>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="lgReportHero glass">
        <div>
          <small>Obdobie</small>
          <strong>{filters.from && filters.to ? `${longDate(filters.from)} – ${longDate(filters.to)}` : "Zvoľte obdobie"}</strong>
        </div>
        <div>
          <small>{isAnalyst && filters.onlyCompleted ? "Plánované hodiny (všetky úlohy)" : "Plánované hodiny"}</small>
          <strong className="lgBig">{hoursLabel(total)}</strong>
        </div>
        <div>
          <small>{filters.onlyCompleted ? "Dokončené úlohy" : "Úlohy"}</small>
          <strong className="lgBig">{count}</strong>
        </div>
      </div>
      <p className="lgHint">Plánované hodiny sú súčtom pracovných blokov v kalendári. Skutočne odpracovaný čas sa zatiaľ neeviduje; chýbajúci záznam nie je nula.</p>
      {summaryError ? <p className="lgError" role="alert">{summaryError}</p> : null}
      {loading ? <p className="lgHint" role="status">Načítavam report…</p> : null}

      <div className="lgReportLayout">
        <div className="lgAgenda">
          {isAnalyst ? (
            summaryRows.length ? summaryRows.map(r => (
              <article key={String(r.departmentId)} className="lgAgendaGroup glass" style={{ ["--dept" as string]: r.departmentColor }}>
                <header><i /><h3>{r.departmentName}</h3><span>{hoursLabel(r.plannedHours)}</span></header>
                <p className="lgAgendaMeta">{plural(r.taskCount, "úloha", "úlohy", "úloh")} · dokončené: {r.completedTaskCount}</p>
              </article>
            )) : <p className="lgEmpty">V tomto období nie sú žiadne plánované bloky.</p>
          ) : (
            agenda?.groups.length ? agenda.groups.map(g => {
              const key = String(g.departmentId ?? "none");
              const open = openGroups[key] ?? true;
              return (
                <article key={key} className="lgAgendaGroup glass" style={{ ["--dept" as string]: g.color }}>
                  <header>
                    <button type="button" className="lgGroupToggle" aria-expanded={open} onClick={() => setOpenGroups(o => ({ ...o, [key]: !open }))}>
                      <i /><h3>{g.name}</h3><span>{hoursLabel(g.hours)}</span>
                    </button>
                  </header>
                  {open ? (
                    <ul>
                      {g.tasks.map(t => (
                        <li key={t.task.id}><button type="button" onClick={() => onOpenTask(t.task)}><span>{t.task.title}</span><b>{hoursLabel(t.hours)}</b></button></li>
                      ))}
                    </ul>
                  ) : null}
                  <footer>Spolu za oddelenie <b>{hoursLabel(g.hours)}</b></footer>
                </article>
              );
            }) : <p className="lgEmpty">V tomto období nie sú žiadne plánované bloky.</p>
          )}
          <div className="lgAgendaTotal glass"><span>Spolu</span><b>{hoursLabel(total)}</b></div>
          {isAnalyst ? <p className="lgHint">Ako analytik vidíte iba súhrny počtov a hodín. Názvy, poznámky ani detaily úloh nie sú dostupné.</p> : null}
        </div>
        <Donut items={chart} total={isAnalyst && filters.onlyCompleted ? String(analystTasks) : hoursLabel(total)} caption={isAnalyst && filters.onlyCompleted ? "dokončených" : "plánovaných"} />
      </div>
    </section>
  );
}

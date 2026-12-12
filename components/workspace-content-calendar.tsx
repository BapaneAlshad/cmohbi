"use client";

import { useState } from "react";
import type { CommonProps } from "./views";
import { calendarMonthCells, calendarMonthTitle } from "@/lib/campaign-content-calendar";
import type { WorkspaceCalendarEvent } from "@/lib/workspace-calendar";
import { canManageContent, safeContentUrl, type ContentPlan } from "@/lib/content-planning";
import { formatDisplayDate } from "@/lib/date-format";
import { displayInfluencerBookingStatus } from "@/lib/campaign-influencer";
import { Icon, StatusPill } from "./ui";
import { taskAssigneeNames } from "./task-assignees";
import { useJakartaToday } from "./use-jakarta-today";
import styles from "./workspace-content-calendar.module.css";

function contentUrl(value?: string | null) {
  try { const url = new URL(value ?? ""); return ["https:", "http:"].includes(url.protocol) ? url.href : null; } catch { return null; }
}

export function ContentCalendar({ data, identity, openCalendarCampaign, events, onOpenContent, onCompleteTask }: CommonProps & { events: WorkspaceCalendarEvent[]; onOpenContent: (plan: ContentPlan) => void; onCompleteTask: (id: string) => void }) {
  const today = useJakartaToday();
  const [todayYear, todayMonth] = today.split("-").map(Number);
  const currentMonth = todayYear * 12 + todayMonth - 1;
  const [selectedMonth, setSelectedMonth] = useState<number | null>(null);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const month = selectedMonth ?? currentMonth;
  const year = Math.floor(month / 12), monthIndex = month - year * 12;
  const monthTitle = calendarMonthTitle(year, monthIndex);
  const cells = calendarMonthCells(year, monthIndex);
  const activeDate = selectedDate ?? today;
  const byDate = new Map<string, WorkspaceCalendarEvent[]>();
  for (const event of events) byDate.set(event.date, [...(byDate.get(event.date) ?? []), event]);
  const monthPrefix = `${year}-${String(monthIndex + 1).padStart(2, "0")}-`;
  const count = events.filter((event) => event.date.startsWith(monthPrefix)).length;
  const selectedEvents = byDate.get(activeDate) ?? [];
  function chooseDate(date: string) {
    const [nextYear, nextMonth] = date.split("-").map(Number);
    const next = nextYear * 12 + nextMonth - 1;
    setSelectedMonth(next === currentMonth ? null : next); setSelectedDate(date);
  }
  function changeMonth(delta: number) {
    const next = month + delta, nextYear = Math.floor(next / 12), nextMonth = next - nextYear * 12;
    setSelectedMonth(next === currentMonth ? null : next);
    setSelectedDate(`${nextYear}-${String(nextMonth + 1).padStart(2, "0")}-01`);
  }
  return <>
    <div className={styles.legend}><span><i />Official</span><span><i />Influencer</span></div>
    <div className={styles.layout}>
      <section className={`card ${styles.calendar}`} aria-label={`Kalender konten ${monthTitle}`}>
        <div className={styles.header}>
          <div className="month-title" aria-live="polite">{monthTitle}<span>{count} jadwal</span></div>
          <div className="month-actions">
            <button type="button" className="button button-soft button-sm" onClick={() => { setSelectedMonth(null); setSelectedDate(null); }}>Hari ini</button>
            <button type="button" className="icon-button" onClick={() => changeMonth(-1)} aria-label="Bulan sebelumnya"><Icon name="chevron-left" /></button>
            <button type="button" className="icon-button" onClick={() => changeMonth(1)} aria-label="Bulan berikutnya"><Icon name="chevron-right" /></button>
          </div>
        </div>
        <div className={styles.week} aria-hidden="true">{["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"].map((day) => <span key={day}>{day}</span>)}</div>
        <div className={styles.grid}>{cells.map(({ dateKey, day, inMonth }) => {
          const items = byDate.get(dateKey) ?? [], isToday = dateKey === today;
          return <button type="button" key={dateKey} className={`${styles.cell} ${!inMonth ? styles.outside : ""} ${dateKey === activeDate ? styles.selected : ""}`}
            aria-label={`${formatDisplayDate(dateKey)}, ${items.length} jadwal`} aria-pressed={dateKey === activeDate} onClick={() => chooseDate(dateKey)}>
            <time dateTime={dateKey} className={isToday ? styles.today : styles.day} aria-current={isToday ? "date" : undefined}>{day}</time>
            <span className={styles.eventList} aria-hidden="true">{items.slice(0, 2).map((item) => <span key={item.id} className={item.kind === "official" ? styles.official : styles.influencer} title={`${item.campaignName} · ${item.subtitle}: ${item.title}`}>{item.title}</span>)}
              {items.length > 2 && <small>+{items.length - 2} lainnya</small>}
            </span>
          </button>;
        })}</div>
      </section>
      <section className={`card ${styles.details}`} aria-labelledby="workspace-calendar-details">
        <header className="card-header"><div><h2 id="workspace-calendar-details" className="card-title">Detail jadwal</h2><p className="card-subtitle" aria-live="polite">{formatDisplayDate(activeDate)} · {selectedEvents.length} jadwal</p></div></header>
        <div className={styles.agenda}>
          {selectedEvents.length ? selectedEvents.map((event) => {
            const names = event.task ? taskAssigneeNames(event.task, data.users) : [];
            const url = safeContentUrl(event.contentPlan?.details.publishedUrl ?? "") || contentUrl(event.schedule?.contentLink);
            return <article key={event.id} className={styles.agendaItem} data-kind={event.kind}>
              <div className={styles.agendaTop}><span>{event.kind === "official" ? "Official" : "Influencer"}</span><StatusPill status={event.kind === "influencer" ? displayInfluencerBookingStatus(event.status) : event.status} /></div>
              <h3>{event.title}</h3>{event.task && <p>Deadline produksi lama; jadwal upload belum dicatat.</p>}
              <p>{event.campaignName} · {event.brand}{event.archived ? " · Arsip" : ""}</p>
              <dl>
                <div><dt>Jenis</dt><dd>{event.contentPlan?.format ?? (event.type === "feed_carousel" ? "Feed / Carousel" : event.type === "reels" ? "Reels" : "Upload influencer")}</dd></div>
                {event.contentPlan && <><div><dt>PIC</dt><dd>{data.users.find(u => String(u.id) === String(event.contentPlan?.picId))?.name ?? "Belum ditentukan"}</dd></div><div><dt>Platform</dt><dd>{event.contentPlan.platforms.join(", ")}</dd></div><div><dt>Upload</dt><dd>{event.contentPlan.publishTime ? `${event.contentPlan.publishTime} WIB` : "Jam belum ditentukan"}</dd></div><div><dt>Produksi</dt><dd>{formatDisplayDate(event.contentPlan.productionDate, { empty: "Belum ditentukan" })}</dd></div></>}
                {event.task && <div><dt>PIC</dt><dd>{names.join(", ") || (event.task.assigneeIds?.length ? "PIC belum tersedia" : "Belum ditentukan")}</dd></div>}
                {event.schedule && <><div><dt>Influencer</dt><dd>{event.schedule.influencer}{event.schedule.usernameSnapshot ? ` · @${event.schedule.usernameSnapshot.replace(/^@/, "")}` : ""}</dd></div><div><dt>Platform</dt><dd>{event.schedule.platform}</dd></div>{event.schedule.themeName && <div><dt>Tema</dt><dd>{event.schedule.themeName}</dd></div>}</>}
              </dl>
              <div className={styles.agendaActions}>
                {event.contentPlan && <button type="button" className="button button-soft button-sm" onClick={() => onOpenContent(event.contentPlan!)}>Detail konten</button>}
                {event.task && !event.archived && canManageContent(identity) && data.contentPlanningReady !== false && <button type="button" className="button button-soft button-sm" onClick={() => onCompleteTask(String(event.task!.id))}>Lengkapi konten</button>}
                {event.campaignId != null && <button type="button" className="button button-soft button-sm" onClick={() => openCalendarCampaign(event.campaignId!)}>Buka campaign<Icon name="arrow-right" size={13} /></button>}
                {url && <a className="button button-ghost button-sm" href={url} target="_blank" rel="noopener noreferrer">Lihat konten<Icon name="external" size={13} /></a>}
              </div>
            </article>;
          }) : <div className={styles.empty}><Icon name="calendar" size={27} /><p>Tidak ada jadwal pada tanggal ini.</p><small>Pilih tanggal lain atau ubah filter.</small></div>}
        </div>
      </section>
    </div>
  </>;
}

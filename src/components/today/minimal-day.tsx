"use client";

import { useLayoutEffect, useState } from "react";
import { Check, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { addDays, formatCountdown, formatTime, type DayKey } from "@/lib/date";
import { FARD, JUMUAH, PRAYER_META, isPrayed, type PrayerKey } from "@/lib/prayer/constants";
import type { DayTimes, Window } from "@/lib/prayer/times";
import type { LogData } from "@/lib/sync";
import { emptyLog, useApp } from "@/store/app-store";
import { usePrefs } from "@/store/prefs-store";
import { useToast } from "@/store/toast-store";
import { Swap } from "@/components/ui/swap";
import { useDay, useDayTimes, useTimeZone } from "@/hooks/use-prayer-day";
import { useTapOrHold } from "@/hooks/use-tap-or-hold";
import { PrayerSheet } from "./prayer-sheet";
import { prayerName } from "./prayer-list";

type Item = { id: string; date: DayKey; prayer: PrayerKey; window: Window; log?: LogData; excused: boolean; friday: boolean; note?: "Last night" | "Tomorrow" };

/**
 * Minimal mode's only screen, laid out like the normal one without the sky: the prayer that matters
 * now in large type, and every prayer of the day below it.
 */
export function MinimalDay({ today, now, times }: { today: DayKey; now: Date; times: DayTimes }) {
  const eve = addDays(today, -1);
  const day = useDay(today);
  const yesterday = useDay(eve);
  const { times: eveTimes } = useDayTimes(eve);
  const { tomorrow } = useDayTimes(today);
  const tz = useTimeZone();
  const timeFormat = useApp((s) => s.settings.timeFormat);
  const tahajjud = useApp((s) => s.settings.tahajjudEnabled);
  const setLog = useApp((s) => s.setLog);
  const arabicNames = usePrefs((s) => s.arabicNames);
  const toast = useToast((s) => s.show);
  const [sheet, setSheet] = useState<Item | null>(null);

  // Only while this page is showing. The router keeps it mounted but hidden behind other tabs,
  // so the lock has to follow the effect, not the markup.
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.locked = "";
    return () => {
      delete root.dataset.locked;
    };
  }, []);

  const t = now.getTime();
  const fmt = (d: Date) => formatTime(d, tz, timeFormat);
  const order: PrayerKey[] = tahajjud ? ["TAHAJJUD", ...FARD] : [...FARD];
  const items: Item[] = order.map((prayer) => ({
    id: `${today}|${prayer}`,
    date: today,
    prayer,
    window: times[prayer],
    log: day.get(prayer),
    excused: day.excused,
    friday: day.isFriday,
  }));

  // After midnight last night's Isha can still be prayed until Fajr, so it stays until it is marked.
  if (eveTimes && t < times.FAJR.start.getTime() && !yesterday.excused && !yesterday.get("ISHA")) {
    items.unshift({
      id: `${eve}|ISHA`,
      date: eve,
      prayer: "ISHA",
      window: { start: eveTimes.ISHA.start, end: times.FAJR.start },
      log: yesterday.get("ISHA"),
      excused: false,
      friday: false,
      note: "Last night",
    });
  }

  // Tahajjud is voluntary, so it never takes the focus.
  const fard = items.filter((i) => i.prayer !== "TAHAJJUD" && !i.excused);
  let focus =
    fard.find((i) => !i.log && t >= i.window.start.getTime() && t < i.window.end.getTime()) ??
    fard.find((i) => t < i.window.start.getTime()) ??
    null;

  // Nothing left today: look ahead to tomorrow's Fajr.
  if (!focus && !day.excused && tomorrow) {
    focus = { id: "tomorrow", date: addDays(today, 1), prayer: "FAJR", window: tomorrow.FAJR, excused: false, friday: false, note: "Tomorrow" };
  }

  const toggle = (item: Item) => {
    const name = prayerName(item.prayer, item.friday);
    if (item.log) {
      const previous = item.log;
      setLog(item.date, item.prayer, null);
      toast({ message: `${name} unmarked`, action: { label: "Undo", run: () => setLog(item.date, item.prayer, previous) } });
      return;
    }
    setLog(item.date, item.prayer, { ...emptyLog(), rakats: item.prayer === "TAHAJJUD" ? 2 : null });
    // This row leaves the list once marked, so offer the way back here.
    if (item.date === eve) toast({ message: "Last night's Isha marked", action: { label: "Undo", run: () => setLog(item.date, item.prayer, null) } });
    if ("vibrate" in navigator) navigator.vibrate?.(8);
  };

  return (
    <>
      {/* Pinned to the screen: the rows shrink to fit, so this page never scrolls. */}
      <div className="minimal-day fixed inset-0 pt-[max(env(safe-area-inset-top),1rem)] pr-[env(safe-area-inset-right)] pb-[calc(4.5rem+env(safe-area-inset-bottom))] pl-[env(safe-area-inset-left)]">
        <div className="mx-auto flex h-full max-w-[440px] flex-col px-6 sideways:max-w-[880px] sideways:flex-row sideways:gap-10">
          <section className="flex-1 pt-[clamp(0rem,8dvh-2.75rem,3rem)] pb-[2dvh] sideways:pt-0">
            {focus ? (
              <Focus item={focus} now={t} since={waitingSince(items, focus, times, eveTimes)} />
            ) : (
              <>
                <h1 className={TITLE}>Excused</h1>
                <p className="mt-[min(1rem,2dvh)] text-[min(1.1875rem,3.4dvh)] sideways:text-[min(1.1875rem,6dvh)] text-ink-soft">No prayers expected today</p>
              </>
            )}
          </section>
          <ol aria-label="Prayers" className="flex min-h-0 flex-col sideways:flex-1">
            {items.map((item) => (
              <li key={item.id} className="flex h-19 min-h-0 shrink">
                <Row
                  item={item}
                  arabic={arabicNames ? (item.prayer === "DHUHR" && item.friday ? JUMUAH.arabic : PRAYER_META[item.prayer].arabic) : null}
                  time={fmt(item.window.start)}
                  now={t}
                  focused={item.id === focus?.id}
                  onTap={() => toggle(item)}
                  onHold={() => setSheet(item)}
                />
              </li>
            ))}
          </ol>
        </div>
      </div>

      {sheet && (
        <PrayerSheet
          open
          onClose={() => setSheet(null)}
          date={sheet.date}
          prayer={sheet.prayer}
          label={prayerName(sheet.prayer, sheet.friday)}
          timeLabel={`${fmt(sheet.window.start)} – ${fmt(sheet.window.end)}`}
          existing={items.find((i) => i.id === sheet.id)?.log}
          travel={sheet.date === eve ? yesterday.travel : day.travel}
        />
      )}
    </>
  );
}

/** When the wait for a prayer began: the start of the one before it, or sunrise for Dhuhr. */
function waitingSince(items: Item[], { id, prayer, window }: Item, times: DayTimes, eveTimes: DayTimes | null) {
  if (prayer === "DHUHR") return times.sunrise.getTime();
  if (id === "tomorrow") return times.ISHA.start.getTime();
  if (prayer === "FAJR") return eveTimes?.ISHA.start.getTime() ?? window.start.getTime() - 6 * 3_600_000;
  const before = items[items.findIndex((i) => i.id === id) - 1];
  return (before ?? items[0]).window.start.getTime();
}

/** From here on the open prayer's circle pulses, as in the normal list. */
const NUDGE_MS = 20 * 60_000;

const TITLE = "display text-[min(25vw,15dvh,108px)] sideways:text-[min(11vw,28dvh)] leading-[0.95] font-semibold tracking-[-0.045em] whitespace-nowrap";

function Focus({ item, now, since }: { item: Item; now: number; since: number }) {
  const start = item.window.start.getTime();
  const end = item.window.end.getTime();
  const future = now < start;
  // The line drains while a prayer's time runs out, and fills while waiting for the next one.
  const share = future ? (now - since) / (start - since) : (end - now) / (end - start);
  return (
    <div>
      <div className={cn("grid transition-[grid-template-rows] duration-500 ease-out-quint", item.note ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}>
        <div className="min-h-0 overflow-hidden text-[min(1.0625rem,3dvh)] text-ink-soft sideways:text-[min(1.0625rem,5dvh)]">
          <Swap id={item.note ?? ""} text={item.note ?? ""} className="pb-[1dvh]" />
        </div>
      </div>
      <h1 className={cn(TITLE, "-ml-[0.04em]")}>
        <Swap id={item.id} text={prayerName(item.prayer, item.friday)} />
      </h1>
      <p className="mt-[min(1rem,2dvh)] text-[min(1.1875rem,3.4dvh)] text-ink-soft sideways:text-[min(1.1875rem,6dvh)]">
        <Swap id={`${item.id}|${future}`} text={`${future ? "begins in" : "ends in"}|${formatCountdown((future ? start : end) - now)}`}>
          {(line) => {
            const [verb, left] = line.split("|");
            return (
              <>
                {verb} <Swap id={left} text={left} className="font-semibold text-ink" />
              </>
            );
          }}
        </Swap>
      </p>
      <div aria-hidden className="mt-[min(1.25rem,2.4dvh)] h-[3px] overflow-hidden rounded-full bg-line">
        <div
          className={cn("h-full rounded-full transition-[width,background-color] duration-700 ease-out-quint", future ? "bg-ink-soft" : "bg-ink")}
          style={{ width: `${Math.min(1, Math.max(0, share)) * 100}%` }}
        />
      </div>
    </div>
  );
}

type RowProps = { item: Item; arabic: string | null; time: string; now: number; focused: boolean; onTap: () => void; onHold: () => void };

function Row({ item, arabic, time, now, focused, onTap, onHold }: RowProps) {
  const { log, excused, note } = item;
  const name = prayerName(item.prayer, item.friday);
  const future = now < item.window.start.getTime();
  const disabled = future || excused;
  const prayed = isPrayed(log?.status);
  const missed = log?.status === "MISSED";
  // Voluntary, so an empty one never asks for attention.
  const optional = item.prayer === "TAHAJJUD";
  const press = useTapOrHold({ disabled, onTap, onHold });
  const nudge = focused && !future && item.window.end.getTime() - now <= NUDGE_MS;
  const state = excused ? "excused" : prayed ? "prayed" : missed ? "missed" : future ? "not yet" : "not marked";

  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={prayed}
      aria-label={`${note ? `${name}, ${note.toLowerCase()}` : name}, ${time}, ${state}`}
      className={cn(
        "flex h-full w-full items-center gap-4 text-left text-[min(1.25rem,3.4dvh)] select-none sideways:text-[min(1.25rem,5dvh)] [-webkit-touch-callout:none]",
        "transition-[scale,color,font-weight] duration-500 ease-out-quint",
        focused ? "font-semibold" : (disabled || log || optional) && "text-ink-soft",
        !disabled && "active:scale-[0.985]",
      )}
      {...press}
    >
      {/* One line high and wrapping: a note or Arabic name that does not fit drops out of sight whole. */}
      <span className="flex h-[1.75em] min-w-0 flex-1 flex-wrap items-baseline gap-x-2.5 overflow-hidden leading-[1.75em]">
        <span className="shrink-0">{name}</span>
        {note && <span className="text-[0.65em] font-normal text-ink-soft">{note}</span>}
        {arabic && (
          <span lang="ar" dir="rtl" className="font-arabic text-[0.8em] leading-[inherit] font-normal text-ink-soft">
            {arabic}
          </span>
        )}
      </span>
      <Clock time={time} className="text-[0.85em]" />
      <Tick prayed={prayed} missed={missed} future={disabled} soft={optional} nudge={nudge} className="size-[1.4em]" />
    </button>
  );
}

/** The time with am/pm set small, so the digits carry the line. */
function Clock({ time, className }: { time: string; className?: string }) {
  const [, digits, suffix] = time.match(/^(.*?\d)(\s*[^\d]+)?$/) ?? [null, time, undefined];
  return (
    <span className={cn("whitespace-nowrap", className)}>
      {digits}
      {suffix && <span className="ml-[0.2em] text-[0.7em] font-medium text-ink-soft">{suffix.trim()}</span>}
    </span>
  );
}

function Tick({ prayed, missed, future, soft, nudge, className }: { prayed: boolean; missed: boolean; future: boolean; soft?: boolean; nudge?: boolean; className?: string }) {
  return (
    <span
      className={cn(
        "grid shrink-0 place-items-center rounded-full",
        prayed
          ? "animate-pop bg-ink text-btn-ink"
          : nudge
            ? "animate-breathe"
            : cn("border-2", future ? "border-[color-mix(in_srgb,var(--ink)_36%,transparent)]" : missed || soft ? "border-ink-soft text-ink-soft" : "border-ink"),
        className,
      )}
    >
      {prayed && <Check className="size-[55%]" strokeWidth={2.75} />}
      {missed && <X className="size-[50%]" strokeWidth={2.25} />}
    </span>
  );
}

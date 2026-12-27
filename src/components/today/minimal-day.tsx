"use client";

import { useEffect, useRef, useState } from "react";
import { Check, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { addDays, formatCountdown, formatTime, type DayKey } from "@/lib/date";
import { FARD, JUMUAH, PRAYER_META, isPrayed, type PrayerKey } from "@/lib/prayer/constants";
import type { DayTimes, Window } from "@/lib/prayer/times";
import type { LogData } from "@/lib/sync";
import { emptyLog, useApp } from "@/store/app-store";
import { usePrefs } from "@/store/prefs-store";
import { useToast } from "@/store/toast-store";
import { useDay, useDayTimes, useTimeZone } from "@/hooks/use-prayer-day";
import { useTapOrHold } from "@/hooks/use-tap-or-hold";
import { PrayerSheet } from "./prayer-sheet";
import { prayerName } from "./prayer-list";

/** How long a freshly ticked prayer stays large before the next one takes its place. */
const SETTLE_MS = 900;

type Item = { id: string; date: DayKey; prayer: PrayerKey; window: Window; log?: LogData; excused: boolean; friday: boolean; note?: "Last night" | "Tomorrow" };

/**
 * Minimal mode's only screen. One prayer has the focus and is drawn as a block: solid and draining
 * while its time runs out, or faint and filling until its time begins. The rest wait as plain lines.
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
  const [settling, setSettling] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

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
  const eveIsha = `${eve}|ISHA`;
  if (eveTimes && t < times.FAJR.start.getTime() && !yesterday.excused && (!yesterday.get("ISHA") || settling === eveIsha)) {
    items.unshift({
      id: eveIsha,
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
    fard.find((i) => i.id === settling) ??
    fard.find((i) => !i.log && t >= i.window.start.getTime() && t < i.window.end.getTime()) ??
    fard.find((i) => t < i.window.start.getTime()) ??
    null;

  // Nothing left today: look ahead to tomorrow's Fajr.
  if (!focus && !day.excused && tomorrow) {
    focus = { id: "tomorrow", date: addDays(today, 1), prayer: "FAJR", window: tomorrow.FAJR, excused: false, friday: false, note: "Tomorrow" };
    items.push(focus);
  }

  const toggle = (item: Item) => {
    const name = prayerName(item.prayer, item.friday);
    clearTimeout(timer.current);
    if (item.log) {
      const previous = item.log;
      setSettling(null);
      setLog(item.date, item.prayer, null);
      toast({ message: `${name} unmarked`, action: { label: "Undo", run: () => setLog(item.date, item.prayer, previous) } });
      return;
    }
    setLog(item.date, item.prayer, { ...emptyLog(), rakats: item.prayer === "TAHAJJUD" ? 2 : null });
    if (item.id === focus?.id) {
      setSettling(item.id);
      timer.current = setTimeout(() => setSettling(null), SETTLE_MS);
    }
    if ("vibrate" in navigator) navigator.vibrate?.(8);
  };

  return (
    <>
      <ol aria-label="Prayers" className="-mx-4 flex flex-1 flex-col gap-1 pt-1 pb-2">
        {items.map((item, i) => {
          const focused = item.id === focus?.id;
          return (
            <li
              key={item.id}
              className={cn("flex transition-[flex-grow] duration-700 ease-out-quint", focused ? "min-h-52" : "min-h-12")}
              style={{ flexGrow: focused ? 5 : 1, flexBasis: 0 }}
            >
              <PrayerBlock
                name={prayerName(item.prayer, item.friday)}
                arabic={arabicNames ? (item.prayer === "DHUHR" && item.friday ? JUMUAH.arabic : PRAYER_META[item.prayer].arabic) : null}
                time={fmt(item.window.start)}
                item={item}
                now={t}
                since={waitingSince(items, i, times)}
                focused={focused}
                onTap={() => toggle(item)}
                onHold={() => setSheet(item)}
              />
            </li>
          );
        })}
      </ol>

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
function waitingSince(items: Item[], i: number, times: DayTimes) {
  const { prayer, window } = items[i];
  if (prayer === "DHUHR") return times.sunrise.getTime();
  const before = items[i - 1];
  return before && (prayer !== "FAJR" || items[i].note) ? before.window.start.getTime() : window.start.getTime() - 6 * 3_600_000;
}

type BlockProps = {
  name: string;
  arabic: string | null;
  time: string;
  item: Item;
  now: number;
  since: number;
  focused: boolean;
  onTap: () => void;
  onHold: () => void;
};

function PrayerBlock({ name, arabic, time, item, now, since, focused, onTap, onHold }: BlockProps) {
  const { window: w, log, excused } = item;
  const start = w.start.getTime();
  const end = w.end.getTime();
  const future = now < start;
  const disabled = future || excused;
  const prayed = isPrayed(log?.status);
  const missed = log?.status === "MISSED";
  // Voluntary, so an empty one never asks for attention.
  const optional = item.prayer === "TAHAJJUD";
  const press = useTapOrHold({ disabled, onTap, onHold });

  // How full the block is: what is left of its time, or how much of the wait has passed.
  const share = log ? 1 : future ? (now - since) / (start - since) : (end - now) / (end - start);
  const level = Math.round(Math.min(1, Math.max(0, share)) * 1000) / 10;
  const status = prayed ? "Prayed" : missed ? "Missed" : future ? `in ${formatCountdown(start - now)}` : `${formatCountdown(end - now)} left`;
  const label = item.note ? `${name}, ${item.note.toLowerCase()}` : name;
  const state = excused ? "excused" : prayed ? "prayed" : missed ? "missed" : future ? "not yet" : "not marked";

  const face = { name, arabic, time, status, prayed, missed, future, note: item.note };

  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={prayed}
      aria-label={`${label}, ${time}, ${state}${focused && !log ? `, ${status}` : ""}`}
      className={cn(
        "relative w-full overflow-hidden rounded-[1.75rem] text-left select-none [-webkit-touch-callout:none]",
        "transition-[background-color,scale] duration-500 ease-out-quint",
        focused && "bg-fill",
        !disabled && "active:scale-[0.985]",
      )}
      {...press}
    >
      {focused ? (
        <span key="focus" aria-hidden className="minimal-in absolute inset-0">
          <Face {...face} />
          {/* The same face again in the opposite ink, shown only below the level. */}
          <span
            className={cn(
              "absolute inset-0 transition-[clip-path] duration-700 ease-out-quint",
              future ? "bg-fill" : "minimal-solid",
            )}
            style={{ clipPath: `inset(${100 - level}% 0 0 0)` }}
          >
            {!future && <Face {...face} />}
          </span>
        </span>
      ) : (
        <span
          key="line"
          aria-hidden
          className={cn("minimal-in absolute inset-0 flex items-center gap-4 px-6", (future || excused || log || optional) && "text-ink-soft", excused && "opacity-70")}
        >
          <span className="flex min-w-0 flex-1 items-baseline gap-2.5">
            <span className="truncate text-[1.1875rem] font-medium">{name}</span>
            {item.note && <span className="text-[0.8125rem] text-ink-soft">{item.note}</span>}
            {arabic && (
              <span lang="ar" dir="rtl" className="font-arabic text-[1rem] leading-none text-ink-soft">
                {arabic}
              </span>
            )}
          </span>
          <Clock time={time} className="text-[1.0625rem]" />
          <Tick prayed={prayed} missed={missed} future={future} soft={optional} className="size-7" />
        </span>
      )}
    </button>
  );
}

type FaceProps = { name: string; arabic: string | null; time: string; status: string; prayed: boolean; missed: boolean; future: boolean; note?: string };

function Face({ name, arabic, time, status, prayed, missed, future, note }: FaceProps) {
  return (
    <span className="absolute inset-0 flex flex-col justify-between px-6 pt-5 pb-6 text-ink">
      <span className="flex items-start justify-between gap-4">
        <span>
          <Clock time={time} className="block text-[1.375rem] leading-tight font-semibold" />
          <span className="mt-0.5 block text-[1.0625rem] text-ink-soft">{status}</span>
        </span>
        <Tick prayed={prayed} missed={missed} future={future} className="size-12" />
      </span>
      <span className="block">
        {(arabic || note) && (
          <span className="mb-1 flex items-baseline gap-3 text-[1.0625rem] text-ink-soft">
            {note}
            {arabic && (
              <span lang="ar" dir="rtl" className="font-arabic text-[1.5rem] leading-tight">
                {arabic}
              </span>
            )}
          </span>
        )}
        <span className="display block text-[clamp(3.25rem,19vw,5.25rem)] leading-[0.9] font-semibold tracking-[-0.045em]">{name}</span>
      </span>
    </span>
  );
}

/** The time with am/pm set small, so the digits carry the line. */
function Clock({ time, className }: { time: string; className?: string }) {
  const [, digits, suffix] = time.match(/^(.*?\d)(\s*[^\d]+)?$/) ?? [null, time, undefined];
  return (
    <span className={cn("whitespace-nowrap", className)}>
      {digits}
      {suffix && <span className="ml-[0.2em] text-[0.7em] font-medium opacity-75">{suffix.trim()}</span>}
    </span>
  );
}

function Tick({ prayed, missed, future, soft, className }: { prayed: boolean; missed: boolean; future: boolean; soft?: boolean; className?: string }) {
  return (
    <span
      className={cn(
        "grid shrink-0 place-items-center rounded-full",
        prayed
          ? "animate-pop bg-ink text-btn-ink"
          : cn("border-2", future ? "border-line" : missed || soft ? "border-ink-soft text-ink-soft" : "border-ink"),
        className,
      )}
    >
      {prayed && <Check className="size-[55%]" strokeWidth={2.75} />}
      {missed && <X className="size-[50%]" strokeWidth={2.25} />}
    </span>
  );
}

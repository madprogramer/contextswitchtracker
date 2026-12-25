'use client';

import { useMemo, useState } from 'react';
import { TrafficLight } from '@/components/ui/TrafficLight';
import { toLocalDateString } from '@/lib/utils/date';
import { useDayPrivacy } from '../hooks/useDayPrivacy';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAYS = 14;

/** Traffic light per day: caps what every share link shows for that day's events and tasks. */
export function DayLights() {
  const days = useMemo(() => {
    const now = new Date();
    return Array.from({ length: DAYS }, (_, i) => toLocalDateString(new Date(now.getFullYear(), now.getMonth(), now.getDate() + i)));
  }, []);
  const [other, setOther] = useState('');
  const from = other && other < days[0] ? other : days[0];
  const to = other && other > days[DAYS - 1] ? other : days[DAYS - 1];
  const { levelFor, setDayLevel, error } = useDayPrivacy(from, to, { feature: 'share.day_light.set' });

  const label = (day: string) => {
    const d = new Date(`${day}T00:00:00`);
    return `${WEEKDAYS[d.getDay()]} ${day.slice(5)}`;
  };

  return (
    <section id="days" className="rounded border p-3 space-y-2 scroll-mt-4">
      <div>
        <h2 className="font-medium">Day lights</h2>
        <p className="text-xs text-gray-500">
          Set how transparent a whole day is for everyone you share with (green = full, yellow = shortened titles + excerpts, red = busy only).
          A link set to green still shows a red day as busy. Your personal feed is not affected.
        </p>
      </div>
      {error && <p className="text-xs text-red-700">{error}</p>}
      <ul className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2">
        {days.map((day, i) => (
          <li key={day} className="flex items-center justify-between gap-1 rounded border px-2 py-1 text-xs">
            <span className={i === 0 ? 'font-semibold' : ''}>{i === 0 ? 'Today' : label(day)}</span>
            <TrafficLight value={levelFor(day)} onChange={(l) => void setDayLevel(day, l)} label={day} />
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <label className="flex items-center gap-1">
          Other day
          <input type="date" className="rounded border px-1 py-0.5" value={other} onChange={(e) => setOther(e.target.value)} />
        </label>
        {other && !days.includes(other) && <TrafficLight value={levelFor(other)} onChange={(l) => void setDayLevel(other, l)} label={other} showText />}
      </div>
    </section>
  );
}

/** Compact light for one day (Dashboard). */
export function DayLight({ day, label }: { day: string; label?: string }) {
  const { levelFor, setDayLevel } = useDayPrivacy(day, day);
  return (
    <span className="inline-flex items-center gap-1 text-xs text-gray-600" title="How much of this day share links show">
      {label ?? 'Shared as'}
      <TrafficLight value={levelFor(day)} onChange={(l) => void setDayLevel(day, l)} label={day} showText />
    </span>
  );
}

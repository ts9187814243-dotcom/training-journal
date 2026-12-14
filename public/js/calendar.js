import { scores } from './training.js';

const dayMs = 86400000;

// Treat local calendar dates as civil days, independent of DST.
function weekIndex(date) {
  return Math.floor((Date.parse(date) / dayMs + 3) / 7);
}

export function calendarStats(logs, month, today, goal) {
  const days = new Map();
  const weeks = new Map();
  const totals = { workouts: 0, sets: 0, volume: 0 };
  for (const log of logs) {
    if (!days.has(log.date)) days.set(log.date, { logs: [], sets: 0, records: [] });
    const day = days.get(log.date);
    day.logs.push(log);
    const inMonth = log.date.startsWith(month + '-');
    if (inMonth) totals.workouts++;
    if (log.date <= today) {
      const week = weekIndex(log.date);
      weeks.set(week, (weeks.get(week) || 0) + 1);
    }
    for (const entry of log.entries) {
      const work = entry.sets.filter(set => !set.warmup);
      day.sets += work.length;
      if (inMonth) {
        totals.sets += work.length;
        for (const set of work) if (set.seconds == null) totals.volume += (Number(set.w) || 0) * set.r;
      }
    }
  }

  // Compare each day's best with previous days, including backdated entries.
  const best = new Map();
  for (const date of [...days.keys()].sort()) {
    if (date > today) break;
    const day = days.get(date);
    const results = new Map();
    for (const log of day.logs) {
      for (const entry of log.entries) {
        const result = results.get(entry.ex) || scores([]);
        for (const [metric, value] of Object.entries(scores(entry.sets))) {
          result[metric] = Math.max(result[metric], value);
        }
        results.set(entry.ex, result);
      }
    }
    for (const [exercise, result] of results) {
      const previous = best.get(exercise) || scores([]);
      for (const metric of Object.keys(result)) {
        if (result[metric] <= previous[metric]) continue;
        if (previous[metric]) day.records.push({ exercise, metric, value: result[metric] });
        previous[metric] = result[metric];
      }
      best.set(exercise, previous);
    }
  }

  let week = weekIndex(today);
  const completed = weeks.get(week) || 0;
  if (completed < goal) week--;
  let streak = 0;
  while ((weeks.get(week) || 0) >= goal && goal > 0) {
    streak++;
    week--;
  }
  return { days, totals, completed, streak };
}

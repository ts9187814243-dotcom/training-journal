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
      day.sets += entry.sets.length;
      if (inMonth) {
        totals.sets += entry.sets.length;
        for (const set of entry.sets) totals.volume += (Number(set.w) || 0) * set.r;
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
        const result = results.get(entry.ex) || { weight: 0, reps: 0 };
        for (const set of entry.sets) {
          if (set.w > 0) result.weight = Math.max(result.weight, set.w);
          else result.reps = Math.max(result.reps, set.r);
        }
        results.set(entry.ex, result);
      }
    }
    for (const [exercise, result] of results) {
      const previous = best.get(exercise) || { weight: 0, reps: 0 };
      for (const metric of ['weight', 'reps']) {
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

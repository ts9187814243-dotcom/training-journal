import { dateOffset } from './journal.js';

export function planCompleted(plan, logs) {
  return Boolean(plan && logs.some(log => !plan.id || log.wid === plan.id));
}

export function nextWorkout(plans, days, today) {
  const date = Object.keys(plans).sort().find(date =>
    date >= today && !planCompleted(plans[date], days.get(date)?.logs || []));
  return date && { ...plans[date], date };
}

// Expand a finite series into ordinary calendar entries so each can be edited
// individually on older clients. Never replace occupied dates implicitly.
export function scheduleSeries(plans, workout, first, weeks, occupied = new Set()) {
  const updated = { ...plans };
  const added = [], skipped = [];
  for (let i = 0; i < weeks; i++) {
    const date = dateOffset(first, i * 7);
    if (updated[date] || occupied.has(date)) {
      skipped.push(date);
    } else {
      updated[date] = { id: workout.id || null, name: workout.name };
      added.push(date);
    }
  }
  return { plans: updated, added, skipped };
}

export function updateUpcoming(plans, logs, id, name, today) {
  const updated = { ...plans };
  for (const [date, plan] of Object.entries(plans)) {
    if (date < today || plan.id !== id || logs.some(log => log.date === date && log.wid === id)) continue;
    if (name) updated[date] = { ...plan, name };
    else delete updated[date];
  }
  return updated;
}

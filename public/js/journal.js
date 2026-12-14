import { copySet, pairsFor, partnerOf, validPairs } from './training.js';

const poundsPerKg = 2.2046226218;

export function weightValue(kg, units) {
  return units === 'lb' ? Number((kg * poundsPerKg).toFixed(2)) : Number(kg);
}

export function kilograms(value, units) {
  const raw = String(value ?? '').trim().replace(',', '.');
  if (!raw) return 0;
  if (!/^(?:\d+\.?\d*|\.\d+)$/.test(raw) || !Number.isFinite(Number(raw))) return NaN;
  return Number(raw) / (units === 'lb' ? poundsPerKg : 1);
}

// Keep the original value in kg until the user actually changes the field.
export function setWeight(set, units) {
  if (set.input === undefined) return set.w ? weightValue(set.w, units) : '';
  if (set.units === units || !Number.isFinite(set.w)) return set.input;
  return set.w ? weightValue(set.w, units) : '';
}

export function elapsedMs(timer, now = Date.now()) {
  const running = timer.since == null ? 0 : Math.max(0, now - timer.since);
  return timer.elapsed + running;
}

export function clockText(seconds) {
  const pad = number => String(number).padStart(2, '0');
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  return (hours ? hours + ':' : '') + pad(minutes) + ':' + pad(seconds % 60);
}

// Logs are chronological. For an edit, only earlier sessions on that day count.
export function exerciseHistory(logs, name, date, editing, limit = 5) {
  const history = [];
  const current = editing?.editing ? logs.findIndex(log => editing.id != null
    ? log.id === editing.id : JSON.stringify(log) === editing.original) : -1;
  for (let i = logs.length - 1; i >= 0 && history.length < limit; i--) {
    const log = logs[i];
    if (log.date > date || i === current ||
        (current >= 0 && i > current && log.date === date && logs[current].date === date)) continue;
    const entry = log.entries.find(item => item.ex === name && item.sets.length);
    if (entry) history.push({ date: log.date, name: log.name, entry });
  }
  return history;
}

export const restOptions = [0, 30, 45, 60, 75, 90, 120, 150, 180, 210, 240, 300];

export function exerciseRest(settings, name) {
  const overrides = settings.exerciseRest;
  if (overrides && Object.hasOwn(overrides, name) && restOptions.includes(overrides[name])) {
    return overrides[name];
  }
  return Number(settings.rest) > 0 ? Number(settings.rest) : 0;
}

// Keep only the prescription. Notes, timers and feedback belong to the log.
export function planFromLog(log) {
  const grouped = new Map();
  for (const { ex, sets } of log.entries) {
    if (!grouped.has(ex)) grouped.set(ex, []);
    for (const set of sets) grouped.get(ex).push(copySet(set));
  }
  const pairs = pairsFor(log.entries);
  return { name: log.name, ...(pairs.length ? { pairs } : {}), ex: [...grouped.keys()], prescriptions: Object.fromEntries(grouped) };
}

function parseSet(set) {
  const w = set.input === undefined ? Number(set.w || 0) : kilograms(set.input, set.units);
  const timed = set.seconds != null;
  const raw = timed ? set.seconds : set.r;
  if (!w && !String(raw ?? '').trim() && Number.isFinite(w)) return null;
  const value = Number(raw);
  const valid = Number.isFinite(w) && w >= 0 && Number.isSafeInteger(value) && value > 0;
  return { w, ...(timed ? { seconds: value } : { r: value }), valid };
}

export function workoutStats(entries, completedOnly = false) {
  const stats = { total: 0, sets: 0, reps: 0, volume: 0 };
  for (const entry of entries) {
    stats.total += entry.sets.length;
    for (const set of entry.sets) {
      if (completedOnly && !set.done) continue;
      const parsed = parseSet(set);
      if (!parsed?.valid) continue;
      stats.sets++;
      if (set.warmup) {
        stats.warmups = (stats.warmups || 0) + 1;
        continue;
      }
      if (parsed.seconds) {
        stats.seconds = (stats.seconds || 0) + parsed.seconds;
        continue;
      }
      stats.reps += parsed.r;
      stats.volume += parsed.w * parsed.r;
    }
  }
  return stats;
}

export function sessionEntries(entries, completedOnly = false) {
  const result = [];
  for (const entry of entries) {
    const sets = [];
    for (const set of entry.sets) {
      if (completedOnly && !set.done) continue;
      const parsed = parseSet(set);
      if (!parsed) continue;
      if (!parsed.valid) {
        if (set.seconds != null) throw new Error(entry.ex + ' · Укажи целое число секунд и корректный вес.');
        throw new Error(entry.ex + ' · Укажи целое число повторов и корректный вес. Для собственного веса оставь поле пустым.');
      }
      sets.push(copySet({ ...parsed, warmup: set.warmup }));
    }
    if (sets.length) {
      const { collapsed, note, ...saved } = entry;
      if (note?.trim()) saved.note = note.trim();
      result.push({ ...saved, sets });
    }
  }
  for (const entry of result) if (!partnerOf(result, entry)) delete entry.partner;
  if (!result.length) throw new Error(completedOnly
    ? 'Отметь хотя бы один выполненный подход.'
    : 'Заполни хотя бы один подход.');
  return result;
}

export function dateOffset(date, offset) {
  const day = new Date(date + 'T00:00:00Z');
  day.setUTCDate(day.getUTCDate() + offset);
  return day.toISOString().slice(0, 10);
}

function validDate(date) {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) && dateOffset(date, 0) === date;
}

export function validSession(item) {
  if (item?.durationSeconds != null && (!Number.isSafeInteger(item.durationSeconds) || item.durationSeconds < 0)) return false;
  if (item?.timer) {
    const { elapsed, since } = item.timer;
    if (!Number.isSafeInteger(elapsed) || elapsed < 0 ||
        (since !== null && (!Number.isSafeInteger(since) || since < 0))) return false;
  }
  return item && typeof item.name === 'string' && validDate(item.date) &&
    Array.isArray(item.entries) && item.entries.every(entry =>
      typeof entry?.ex === 'string' && (entry.partner == null || typeof entry.partner === 'string') && (entry.note == null || typeof entry.note === 'string') &&
      Array.isArray(entry.sets) &&
      entry.sets.every(set => set && typeof set === 'object' && !Array.isArray(set) &&
        (set.warmup == null || typeof set.warmup === 'boolean') &&
        (set.clock == null || (Number.isSafeInteger(set.clock.elapsed) && set.clock.elapsed >= 0 &&
          (set.clock.since === null || (Number.isSafeInteger(set.clock.since) && set.clock.since >= 0))))));
}

export function readBackup(text) {
  const data = JSON.parse(text);
  const object = value => value && typeof value === 'object' && !Array.isArray(value);
  const invalid = () => { throw new Error('Некорректная копия журнала'); };
  if (!Array.isArray(data?.workouts) || !Array.isArray(data.logs)) invalid();
  for (const plan of data.workouts) {
    if (typeof plan?.name !== 'string' || !Array.isArray(plan.ex) ||
        !plan.ex.every(ex => typeof ex === 'string')) invalid();
    if (!validPairs(plan.pairs, plan.ex)) invalid();
    if (plan.prescriptions && !Object.values(plan.prescriptions).every(sets =>
      Array.isArray(sets) && sets.every(object))) invalid();
  }
  for (const log of data.logs) {
    if (!validSession(log) || (log.note != null && typeof log.note !== 'string')) invalid();
    for (const entry of log.entries) {
      for (const set of entry.sets) {
        set.w = Number(set.w || 0);
        if (!Number.isFinite(set.w) || set.w < 0) invalid();
        if (set.seconds != null) {
          if (set.r != null || !Number.isSafeInteger(set.seconds) || set.seconds <= 0) invalid();
        } else {
          set.r = Number(set.r);
          if (!Number.isFinite(set.r) || set.r <= 0) invalid();
        }
      }
    }
  }
  const { body = [], profile = {}, settings = {} } = data;
  if (!Array.isArray(body) || !object(profile) || !object(settings)) invalid();
  for (const point of body) {
    if (!validDate(point?.date) || !Number.isFinite(Number(point.w)) || point.w <= 0) invalid();
    point.w = Number(point.w);
  }
  if (settings.language && !['ru','de','en','es','hi','fr','ja','zh'].includes(settings.language)) invalid();
  if (settings.exerciseRest != null && (!object(settings.exerciseRest) ||
    !Object.values(settings.exerciseRest).every(value => restOptions.includes(value)))) invalid();
  if (settings.calendarPlans && (!object(settings.calendarPlans) ||
    !Object.entries(settings.calendarPlans).every(([day, item]) => validDate(day) && typeof item?.name === 'string'))) invalid();
  const byDate = (a, b) => a.date.localeCompare(b.date);
  return {
    workouts: data.workouts, logs: data.logs.sort(byDate), body: body.sort(byDate), profile,
    settings: { language: 'ru', theme: 'system', units: 'kg', rest: 90, notifications: false, ...settings }
  };
}

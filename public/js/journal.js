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

export function sessionEntries(entries) {
  const result = [];
  for (const entry of entries) {
    const sets = [];
    for (const set of entry.sets) {
      const w = set.input === undefined ? Number(set.w || 0) : kilograms(set.input, set.units);
      const r = Number(set.r);
      if (!w && !String(set.r).trim() && Number.isFinite(w)) continue;
      if (!Number.isFinite(w) || w < 0 || !Number.isSafeInteger(r) || r <= 0) {
        throw new Error(entry.ex + ' · Укажи целое число повторов и корректный вес. Для собственного веса оставь поле пустым.');
      }
      sets.push({ w, r });
    }
    if (sets.length) result.push({ ...entry, sets });
  }
  if (!result.length) throw new Error('Укажите повторы хотя бы в одном подходе.');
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
  return item && typeof item.name === 'string' && validDate(item.date) &&
    Array.isArray(item.entries) && item.entries.every(entry =>
      typeof entry?.ex === 'string' && Array.isArray(entry.sets) &&
      entry.sets.every(set => set && typeof set === 'object' && !Array.isArray(set)));
}

export function readBackup(text) {
  const data = JSON.parse(text);
  const object = value => value && typeof value === 'object' && !Array.isArray(value);
  const invalid = () => { throw new Error('Некорректная копия журнала'); };
  if (!Array.isArray(data?.workouts) || !Array.isArray(data.logs)) invalid();
  for (const plan of data.workouts) {
    if (typeof plan?.name !== 'string' || !Array.isArray(plan.ex) ||
        !plan.ex.every(ex => typeof ex === 'string')) invalid();
    if (plan.prescriptions && !Object.values(plan.prescriptions).every(sets =>
      Array.isArray(sets) && sets.every(object))) invalid();
  }
  for (const log of data.logs) {
    if (!validSession(log) || (log.note != null && typeof log.note !== 'string')) invalid();
    for (const entry of log.entries) {
      for (const set of entry.sets) {
        set.w = Number(set.w || 0);
        set.r = Number(set.r);
        if (!Number.isFinite(set.w) || set.w < 0 || !Number.isFinite(set.r) || set.r <= 0) invalid();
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
  if (settings.calendarPlans && (!object(settings.calendarPlans) ||
    !Object.entries(settings.calendarPlans).every(([day, item]) => validDate(day) && typeof item?.name === 'string'))) invalid();
  const byDate = (a, b) => a.date.localeCompare(b.date);
  return {
    workouts: data.workouts, logs: data.logs.sort(byDate), body: body.sort(byDate), profile,
    settings: { language: 'ru', theme: 'system', units: 'kg', rest: 90, notifications: false, ...settings }
  };
}

import { getExerciseMuscleProfile } from './muscle-analytics.js';

export const equipment = {
  kg: { bar: 20, step: 2.5, plates: [25, 20, 15, 10, 5, 2.5, 1.25, 0.5] },
  lb: { bar: 45, step: 5, plates: [55, 45, 35, 25, 10, 5, 2.5, 1.25] }
};

// Each plate denotes one matching pair. Work in quarter units on one side.
// Minimize plate count even for non-canonical denominations (e.g. 35, 25, 10).
export function loadBar(target, bar, plates) {
  if (![bar, target].every(Number.isFinite) || bar < 0 || target < bar || target > 5000) return null;
  const limit = Math.floor((target - bar) * 2 + 1e-8);
  const count = new Array(limit + 1).fill(Infinity);
  const last = new Array(limit + 1);
  count[0] = 0;
  for (const weight of [...plates].sort((a,b) => b-a)) {
    const size = weight * 4;
    if (!Number.isInteger(size) || size <= 0) continue;
    for (let n = size; n <= limit; n++) {
      if (count[n-size] + 1 < count[n]) {
        count[n] = count[n-size] + 1;
        last[n] = size;
      }
    }
  }
  let fit = limit;
  while (fit && !Number.isFinite(count[fit])) fit--;
  const side = [];
  for (let n = fit; n > 0; n -= last[n]) side.push(last[n] / 4);
  const total = Number((bar + fit / 2).toFixed(4));
  return { total, exact: Math.abs(total - target) < 1e-6, side: side.sort((a,b) => b-a) };
}

export function warmupSets(target, minimum, step) {
  if (![target, minimum, step].every(Number.isFinite) || step <= 0 || minimum < 0 || target > 5000) return [];
  const result = [];
  for (const [fraction, reps] of [[0.4, 8], [0.6, 5], [0.8, 3]]) {
    const increments = Math.max(0, Math.round((target * fraction - minimum) / step));
    const w = Number((minimum + step * increments).toFixed(4));
    if (w > 0 && w < target && w !== result.at(-1)?.w) result.push({ w, r: reps, warmup: true });
  }
  return result;
}

export function copySet(set) {
  const copy = { w: set.w, ...(set.seconds != null ? { seconds: set.seconds } : { r: set.r }) };
  if (set.warmup) copy.warmup = true;
  return copy;
}

export function partnerOf(entries, entry) {
  return entry.partner && entries.find(other => other !== entry && other.ex === entry.partner && other.partner === entry.ex);
}

export function changePair(entries, entry, next) {
  const old = partnerOf(entries, entry);
  if (old) delete old.partner;
  delete entry.partner;
  if (next && next !== entry) {
    changePair(entries, next);
    next.partner = entry.ex;
    entry.partner = next.ex;
  }
}

export function pendingPartner(entries, entry, set) {
  const other = partnerOf(entries, entry);
  if (!other || set.warmup || !set.done) return null;
  const round = entry.sets.filter(s => !s.warmup).indexOf(set);
  const paired = other.sets.filter(s => !s.warmup)[round];
  return paired && !paired.done ? other : null;
}

export function pairsFor(entries) {
  return entries.flatMap((entry,i) => {
    const partner = partnerOf(entries, entry);
    return partner && entries.indexOf(partner) > i ? [[entry.ex, partner.ex]] : [];
  });
}

export function validPairs(pairs, names) {
  if (pairs == null) return true;
  return Array.isArray(pairs) && pairs.every(pair => Array.isArray(pair) && pair.length === 2 &&
    pair.every(name => names.includes(name))) && new Set(pairs.flat()).size === pairs.length * 2;
}

export function scores(sets) {
  const best = { weight: 0, reps: 0, seconds: 0 };
  for (const set of sets) {
    if (set.warmup) continue;
    if (set.seconds != null) best.seconds = Math.max(best.seconds, Number(set.seconds) || 0);
    else if (set.w > 0) best.weight = Math.max(best.weight, set.w);
    else best.reps = Math.max(best.reps, Number(set.r) || 0);
  }
  return best;
}

export function records(sets, previous) {
  return Object.entries(scores(sets)).filter(([metric, value]) => previous[metric] > 0 && value > previous[metric])
    .map(([metric, value]) => ({ metric, value }));
}

const patterns = [
  ['bench','dbbench','incline','dbincline','chestmachine','pushup','widepush'],
  ['butterfly','crossover'], ['pull','chin','pulldown','closepulldown'],
  ['barrow','onerow','seatedrow','tbar'], ['squat','frontsquat','goblet','legpress','lunge','bulgarian'],
  ['dead','rdl','backext'], ['legcurl','seatedcurl'], ['calf','seatedcalf'], ['bridge','hipthrust','kickback'],
  ['ohp','dbpress','arnold'], ['facepull','reardelt'], ['curl','dbcurl','hammer','preacher'],
  ['pushdown','overheadtri','skullcrusher','dips'], ['plank','sideplank','deadbug'],
  ['crunch','reversecrunch','cablecrunch','kneeraise','hangingraise','bicycle']
];

export function alternatives(library, name, used) {
  const source = library.find(item => item.n === name);
  const profile = getExerciseMuscleProfile(name, source?.g);
  const pattern = patterns.find(group => group.includes(source?.p));
  const rank = item => {
    const other = getExerciseMuscleProfile(item.n, item.g);
    const overlap = Object.keys(profile).reduce((sum, key) => sum + profile[key] * (other[key] || 0), 0);
    return overlap + (pattern?.includes(item.p) ? 5 : 0) + (source?.e !== item.e ? 0.05 : 0);
  };
  return library.filter(item => !used.includes(item.n) && (!source || item.g === source.g))
    .sort((a,b) => rank(b) - rank(a));
}

import { dateOffset, clockText, elapsedMs } from './journal.js';
import { calendarStats } from './calendar.js';
import { nextWorkout, scheduleSeries, planCompleted } from './planner.js';
import { TRAINING_LIBRARY } from './catalog.js';

const symbols = {
  plans: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  log: '<path d="M12 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-7M9 15l.6-3.8L18 2.8a2.3 2.3 0 0 1 3.2 3.2l-8.4 8.4Z"/>',
  progress: '<path d="M3 3v18h18M7 15l5-6 4 3 5-7"/>',
  coach: '<path d="M10 3q1.5 8 9 9-7.5 1-9 9-1-8-8-9 7-1 8-9ZM19 2v6m-3-3h6"/>',
  profile: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 6 0 0 1 16 0"/>',
  settings: '<path d="m10 2-.6 2.3-2 .9-2.2-.7-2.3 4 1.8 1.6v3.8l-1.8 1.6 2.3 4 2.2-.7 2 .9.6 2.3h4l.6-2.3 2-.9 2.2.7 2.3-4-1.8-1.6v-3.8l1.8-1.6-2.3-4-2.2.7-2-.9L14 2Z"/><circle cx="12" cy="12" r="3.5"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4m8-4v4"/>',
  play: '<path d="M6 4.8Q6 2 8.4 3.4l12 7.2q2.2 1.4 0 2.8l-12 7.2Q6 22 6 19.2Z" fill="currentColor" stroke="none"/>',
  plus: '<path d="M4 12h16M12 4v16"/>',
  dumbbell: '<path d="m6 4 14 14M4 6l14 14M3 3l1 1m16 16 1 1M1 7l6-6 3 3-6 6ZM14 20l6-6 3 3-6 6Z"/>',
  arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
  open: '<path d="m5 19 14-14M6 5h13v13"/>',
  edit: '<path d="m3 21 5-1 13-13-4-4L4 16Zm11-15 4 4"/>',
  fire: '<path d="M10 2c1 6-6 8-6 13a8 8 0 0 0 16 0c0-3-1-6-3-8 0 2-1 3-2 3 0-3-2-6-5-8Z"/><path d="M9 19c-1-2 1-4 3-6 1 2 4 4 3 6"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>'
};

export function icon(key, size = 20) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const [attr, value] of Object.entries({
    width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
    'stroke-width': 1.85, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': true
  })) svg.setAttribute(attr, value);
  svg.innerHTML = symbols[key];
  return svg;
}

const covers = { 'Full Body': 'full', 'Спина': 'back', 'Ноги': 'legs', 'Грудь': 'chest' };

export function dashboard({ h, tr, journal, session, today, goal, uid, thumb, formatDate, describe, start, edit,
  ask, remove, commit, openCalendar, showLibrary, resume, signal }) {
  const { settings, workouts, logs } = journal;
  const plans = settings.calendarPlans || {};
  const locale = settings.language;
  const dateString = (date, options) => new Date(date + 'T12:00').toLocaleDateString(locale, options);
  const button = (cls, onclick, ...content) => h('button', { class: cls, onclick }, content);
  const plural = new Intl.PluralRules(locale);
  const count = program => {
    const n = program.ex.length;
    const forms = { one: 'упражнение', few: 'упражнения', many: 'упражнений', other: 'упражнений' };
    return n + ' ' + tr(forms[plural.select(n)] || forms.other);
  };
  const free = { name: 'Свободная тренировка', ex: [] };
  const match = program => workouts.find(w => w.name === program.name &&
    w.ex.length === program.ex.length && w.ex.every((name, i) => name === program.ex[i]) && !w.pairs?.length && !Object.keys(w.prescriptions || {}).length);

  function dialog(title, ...content) {
    const modal = h('dialog', { class: 'workout-dialog plan-dialog', 'aria-label': title },
      h('div', { class: 'tool-heading' }, h('h2', { class: 'grow' }, title),
        h('button', { class: 'tool-close', 'aria-label': 'Закрыть', onclick: () => modal.close() }, icon('close'))),
      content);
    modal.addEventListener('click', event => {
      if (event.target !== modal) return;
      const rect = modal.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) modal.close();
    });
    const close = () => modal.close();
    modal.onclose = () => { signal.removeEventListener('abort', close); modal.remove(); };
    signal.addEventListener('abort', close, { once: true });
    document.body.append(modal);
    modal.showModal();
    return modal;
  }

  function chooseGoal() {
    const select = h('div', { class: 'goal-picker' }, Array.from({ length: 7 }, (_, i) =>
      h('button', { 'aria-pressed': String(i + 1 === goal), onclick: () => commit({
        settings: { ...settings, weeklyGoal: i + 1 }, profile: { ...journal.profile, days: String(i + 1) }
      }) }, i + 1)));
    dialog('Цель на неделю', h('p', { class: 'mut' }, 'Тренировок в неделю'), select);
  }

  function schedule(selected = free, date = today) {
    const library = TRAINING_LIBRARY.filter(p => !match(p));
    const occupied = new Set(logs.map(log => log.date));
    const candidates = [free, ...workouts, ...library];
    const select = h('select', { 'aria-label': 'Тренировка' });
    for (const [label, items] of [['Мои тренировки', [free, ...workouts]], ['Готовые программы', library]]) {
      select.append(h('optgroup', { label: tr(label) }, items.map(item =>
        h('option', { value: candidates.indexOf(item), selected: item === selected }, item.name))));
    }
    const first = h('input', { type: 'date', min: today, max: '9998-12-31', value: date, required: true });
    const repeat = h('select', {}, [1, 2, 4, 8].map(n =>
      h('option', { value: n }, n === 1 ? 'Один раз' : tr('Еженедельно') + ' × ' + n)));
    const preview = h('div', { class: 'schedule-preview', 'aria-live': 'polite' });
    const submit = button('b p', () => {
      if (!first.reportValidity()) return;
      const item = candidates[select.value];
      const add = library.includes(item);
      const workout = add ? { id: uid(), name: item.name, ex: [...item.ex] } : item;
      const result = scheduleSeries(plans, workout, first.value, Number(repeat.value), occupied);
      if (!result.added.length) return;
      commit({ workouts: add ? [...workouts, workout] : workouts,
        settings: { ...settings, calendarPlans: result.plans } });
    }, 'Запланировать');
    function update() {
      preview.replaceChildren();
      submit.disabled = true;
      if (!first.validity.valid) return;
      const item = candidates[select.value];
      const { added, skipped } = scheduleSeries(plans, item, first.value, Number(repeat.value), occupied);
      if (added.length) preview.append(h('strong', {}, added.map(formatDate).join(' · ')));
      if (skipped.length) preview.append(h('span', {}, tr('Уже занято') + ' — ' + skipped.map(formatDate).join(' · ')));
      if (added.length && library.includes(item)) preview.append(h('small', {}, 'Программа сохранится в моих тренировках'));
      submit.disabled = !added.length;
    }
    for (const field of [first, select, repeat]) field.addEventListener('input', update);
    update();
    dialog('Запланировать', h('label', {}, 'Тренировка', select),
      h('label', {}, 'Дата тренировки', first), h('label', {}, 'Повтор', repeat), preview, submit);
  }

  function preview(item) {
    const saved = item.id ? item : match(item);
    const program = saved || item;
    const modal = dialog(program.name,
      h('ol', { class: 'program-list' }, program.ex.map(name => {
        const details = describe(program, name);
        return h('li', {}, thumb(name, true), h('span', {}, name, details && h('small', {}, details)));
      })),
      button('b p', () => start(program), icon('play'), 'Начать тренировку'),
      h('div', { class: 'plan-options' },
        button('b', () => { modal.close(); schedule(program); }, icon('calendar'), 'Запланировать'),
        button('b', () => edit(program), icon('edit', 17), 'Изменить')),
      !saved && button('b', () => commit({ workouts: [...workouts,
        { id: uid(), name: item.name, ex: [...item.ex] }] }), icon('plus'), 'В мои тренировки'),
      item.id && h('div', { class: 'plan-options' },
        button('b', () => ask(saved), 'Спросить тренера'), button('x', () => remove(saved), 'Удалить')));
  }

  function week() {
    const { completed, streak, days } = calendarStats(logs, today.slice(0, 7), today, goal);
    const first = dateOffset(today, -((new Date(today + 'T12:00').getDay() + 6) % 7));
    const dates = Array.from({ length: 7 }, (_, i) => dateOffset(first, i));
    const next = nextWorkout(plans, days, today);
    const current = next?.date === today ? (next.id ? workouts.find(w => w.id === next.id) : free) : null;
    const title = session ? session.name || free.name : current?.name || 'Готов к тренировке?';
    const startLabel = session ? 'Продолжить тренировку' : 'Начать тренировку';
    const hero = h('section', { class: 'today' },
      h('div', { class: 'today-date' }, icon('calendar', 18), dateString(today, { weekday: 'long', day: 'numeric', month: 'long' })),
      h('h2', {}, title),
      session && h('div', { class: 'draft-line' }, session.editing ? 'Изменить запись' : 'Черновик на устройстве',
        ' · ', formatDate(session.date), session.timer && h('strong', { id: 'session-time', role: 'timer' }, clockText(Math.floor(elapsedMs(session.timer) / 1000)))),
      h('div', { class: 'today-actions' },
        button('main-action', session ? resume : () => start(current || free), icon('play'), startLabel),
        button('secondary-action', () => schedule(), icon('calendar'), 'Запланировать')));
    const strip = h('section', { class: 'weekly' },
      button('weekly-goal', chooseGoal,
        h('span', { class: 'goal-ring', style: '--value:' + Math.min(100, 100 * completed / goal) + '%' },
          h('span', {}, h('b', {}, completed), '/', goal)),
        h('span', {}, h('strong', {}, 'Цель на неделю', icon('edit', 15)),
          h('small', {}, formatDate(first) + ' — ' + formatDate(dates[6])))),
      h('div', { class: 'week-days' }, dates.map(date => {
        const day = days.get(date);
        const planned = plans[date] && !planCompleted(plans[date], day?.logs || []);
        const caption = dateString(date, { weekday: 'long', day: 'numeric', month: 'long' });
        const label = [caption, day && tr('Тренировки') + ' ' + day.logs.length, planned && tr(plans[date].name)].filter(Boolean).join(', ');
        return h('button', { 'aria-current': date === today ? 'date' : null, 'aria-label': label, title: label,
          onclick: () => date >= today && !plans[date] && !day ? schedule(free, date) : openCalendar(date) },
          h('small', {}, dateString(date, { weekday: 'short' })), h('b', {}, Number(date.slice(-2))),
          day && icon('check', 14), planned && h('i'));
      })),
      button('week-streak', () => openCalendar(today), icon('fire', 30),
        h('span', {}, h('strong', {}, 'Серия'), h('small', {}, streak + ' ' + tr('нед.')))));
    const upcoming = next && (session || !current) && button('next-workout', () => openCalendar(next.date),
      icon('calendar'), h('span', {}, formatDate(next.date)), h('strong', {}, next.name), icon('arrow'));
    return [hero, strip, upcoming];
  }

  function shelf() {
    return h('section', { class: 'programs' },
      h('div', { class: 'block-title' }, h('h2', {}, 'Готовые программы'),
        button('action-link', showLibrary, 'Все программы', icon('arrow', 18))),
      h('div', { class: 'program-grid' }, Object.entries(covers).map(([name, file]) => {
        const item = TRAINING_LIBRARY.find(p => p.name === name);
        return button('program-tile', () => preview(item),
          h('img', { src: '/images/programs/' + file + '.webp', alt: '' }),
          h('strong', {}, name), h('small', {}, icon('dumbbell', 16), count(item)), h('span', {}, icon('open', 18)));
      })));
  }

  function home() {
    const create = () => edit({ name: '', ex: [] });
    const mine = h('section', { class: 'saved-plans' },
      h('div', { class: 'block-title' }, h('h2', {}, 'Мои тренировки'),
        workouts.length > 0 && button('action-link', create, icon('plus'), 'Создать')),
      workouts.length ? h('div', { class: 'my-grid' }, workouts.map(w =>
        h('div', { class: 'my-plan' },
          button('my-details', () => preview(w), h('strong', {}, w.name),
            h('small', {}, count(w) + ' · ' + w.ex.map(tr).join(', '))),
          h('button', { class: 'plan-start', 'aria-label': tr('Начать') + ' · ' + w.name, onclick: () => start(w) }, icon('play')))))
        : button('create-plan', create, icon('plus'), 'Составить тренировку'));
    return h('div', { class: 'dashboard' }, week(), workouts.length ? [mine, shelf()] : [shelf(), mine]);
  }

  return { home, preview, shelf };
}

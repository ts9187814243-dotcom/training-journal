// Measure before dragging so the animation never moves a drop threshold.
// At most half the shorter card must overlap, even with a very long set list.
export function dropIndex(bounds, from, delta) {
  let to = from;
  const edge = delta > 0 ? bounds[from].bottom : bounds[from].top;
  const step = Math.sign(delta);
  while (step && bounds[to + step]) {
    const next = bounds[to + step];
    const overlap = step > 0 ? edge + delta - next.top : next.bottom - edge - delta;
    if (overlap < Math.min(next.height, bounds[from].height) / 2) break;
    to += step;
  }
  return to;
}

const HOLD_MS = 700;

// A busy browser may deliver a swipe after the hold timer has already fired.
// Check the event timestamps too, so a delayed swipe cannot move a card.
export function movedBeforeHold(start, event, active) {
  if (active && event.timeStamp - start.timeStamp >= HOLD_MS) return false;
  const distance = Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY);
  return distance > (start.pointerType === 'mouse' ? 5 : 10);
}

export function reorderCards(list, items, { signal, onChange, status, undo }) {
  const handle = card => card.querySelector('.drag-handle');
  const index = card => Array.prototype.indexOf.call(list.children, card);
  const hint = status.textContent;
  let previous = null;
  let drag = null;

  function updatePositions() {
    Array.from(list.children).forEach((card, i) => {
      handle(card).setAttribute('aria-valuenow', i + 1);
      handle(card).setAttribute('aria-valuemax', items.length);
    });
  }
  updatePositions();
  list.style.setProperty('--hold-time', HOLD_MS + 'ms');

  function move(card, to, focus, restoring = false) {
    const from = index(card);
    if (to < 0 || to >= items.length || from === to) return;
    const target = list.children[to];
    items.splice(to, 0, ...items.splice(from, 1));
    list.insertBefore(card, from < to ? target.nextSibling : target);
    updatePositions();
    onChange();

    // Keep references to the live card, never a snapshot of its editable sets.
    previous = restoring ? null : { card, from };
    undo.hidden = restoring;
    status.textContent = restoring ? hint :
      (to + 1) + ' / ' + items.length + ' · ' + card.querySelector('.exercise-name').textContent;
    if (focus) {
      handle(card).focus({preventScroll:true});
      handle(card).scrollIntoView({block:'nearest'});
    }
  }

  undo.addEventListener('click', () => {
    if (previous && !drag) move(previous.card, previous.from, true, true);
  });

  function preview() {
    const { bounds, from, cards, startY, y } = drag;
    const delta = y + window.scrollY - startY;
    if (delta === drag.delta) return;
    drag.delta = delta;
    const to = dropIndex(bounds, from, delta);
    const dy = Math.max(bounds[0].top - bounds[from].top,
      Math.min(bounds.at(-1).bottom - bounds[from].bottom, delta));
    drag.card.style.transform = 'translateY(' + dy + 'px)';
    if (drag.to === to) return;
    drag.to = to;
    const distance = bounds[from].height + drag.gap;
    cards.forEach((card, i) => {
      if (i === from) return;
      const shift = i >= to && i < from ? distance : i > from && i <= to ? -distance : 0;
      card.style.transform = 'translateY(' + shift + 'px)';
    });
  }

  function animate(now) {
    if (!drag?.active) return;
    const dt = Math.max(0, Math.min(now - drag.last, 40));
    drag.last = now;
    const edge = 72;
    const speed = drag.y > drag.bottom - edge
      ? Math.min(1, (drag.y - drag.bottom + edge) / edge)
      : Math.max(-1, Math.min(0, (drag.y - edge) / edge));
    if (speed && drag.moved) window.scrollBy(0, speed * dt * 0.8);
    preview();
    drag.frame = requestAnimationFrame(animate);
  }

  function begin() {
    if (!drag || document.hidden || scrollY !== drag.startScroll) return finish(false);
    drag.active = true;
    drag.card.classList.remove('is-holding');
    drag.cards = [...list.children];
    drag.bounds = drag.cards.map(el => el.getBoundingClientRect());
    drag.gap = drag.bounds[1].top - drag.bounds[0].bottom;
    const nav = document.getElementById('nav').getBoundingClientRect();
    drag.bottom = nav.width > innerWidth * .6 ? nav.top : innerHeight;
    drag.last = performance.now();
    list.classList.add('is-sorting');
    drag.card.classList.add('is-dragging');
    drag.frame = requestAnimationFrame(animate);
  }

  function finish(commit) {
    if (!drag) return;
    clearTimeout(drag.hold);
    cancelAnimationFrame(drag.frame);
    const { card, active, cards, to, pointerId, target } = drag;
    drag = null;
    if (target.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId);
    card.classList.remove('is-holding');
    if (!active) return;
    list.classList.remove('is-sorting');
    card.classList.remove('is-dragging');
    cards.forEach(el => el.style.removeProperty('transform'));
    if (commit) move(card, to, false);
  }

  // Swiping anywhere, including over the grip, scrolls until the hold completes.
  list.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || drag) return;
    const target = event.target;
    if (!target.closest('.drag-area') || target.closest('button,input')) return;
    const card = target.closest('.sort-card');
    const from = index(card);
    target.setPointerCapture(event.pointerId);
    drag = {
      card, target, from, to:from, pointerId:event.pointerId, y:event.clientY,
      start:event, startY:event.clientY + scrollY, startScroll:scrollY,
      hold:setTimeout(begin, HOLD_MS)
    };
    card.classList.add('is-holding');
  });
  list.addEventListener('touchmove', event => {
    if (drag?.active && event.cancelable) event.preventDefault();
  }, {passive:false});
  list.addEventListener('pointermove', event => {
    if (drag?.pointerId !== event.pointerId) return;
    if (movedBeforeHold(drag.start, event, drag.active)) return finish(false);
    drag.y = event.clientY;
    const dy = drag.y + scrollY - drag.startY;
    if (drag.active && Math.abs(dy) >= 5) drag.moved = true;
  });
  list.addEventListener('pointerup', event => {
    if (drag?.pointerId !== event.pointerId) return;
    if (drag.active && drag.moved) {
      drag.y = event.clientY;
      preview();
    }
    finish(drag.moved);
  });
  list.addEventListener('lostpointercapture', event => {
    if (drag?.pointerId === event.pointerId) finish(false);
  });
  list.addEventListener('pointercancel', event => {
    if (drag?.pointerId === event.pointerId) finish(false);
  });
  list.addEventListener('dragstart', event => {
    if (event.target.closest('.drag-area')) event.preventDefault();
  });
  list.addEventListener('contextmenu', event => {
    if (drag) event.preventDefault();
  });

  list.addEventListener('keydown', event => {
    if (drag || !event.target.closest('.drag-handle')) return;
    const card = event.target.closest('.sort-card');
    const from = index(card);
    const to = { ArrowUp:from-1, ArrowDown:from+1, Home:0, End:items.length-1 }[event.key];
    if (to == null) return;
    event.preventDefault();
    move(card, to, true);
  });
  const cancel = () => finish(false);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') cancel();
  }, {signal});
  document.addEventListener('pointerdown', event => {
    if (drag && drag.pointerId !== event.pointerId) cancel();
  }, {signal, capture:true});
  document.addEventListener('visibilitychange', cancel, {signal});
  window.addEventListener('blur', cancel, {signal});
  signal.addEventListener('abort', cancel, {once:true});
}

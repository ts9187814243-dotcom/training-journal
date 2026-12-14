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

export function reorderCards(list, items, { signal, onChange, hint, pickHint, status }) {
  const handle = card => card.querySelector('.drag-handle');
  const index = card => Array.prototype.indexOf.call(list.children, card);
  const title = card => card.querySelector('.exercise-name').textContent;
  let selected = null;
  let drag = null;
  let ignoreClick = false;

  function select(card) {
    if (selected) handle(selected).setAttribute('aria-pressed', 'false');
    selected = card;
    if (card) handle(card).setAttribute('aria-pressed', 'true');
    status.textContent = card ? title(card) + ' · ' + pickHint : hint;
  }

  function move(card, to, focus) {
    const from = index(card);
    select(null);
    if (to < 0 || to >= items.length || from === to) return;
    const target = list.children[to];
    items.splice(to, 0, ...items.splice(from, 1));
    list.insertBefore(card, from < to ? target.nextSibling : target);
    onChange();
    if (focus) {
      handle(card).focus({preventScroll:true});
      handle(card).scrollIntoView({block:'nearest'});
      status.textContent = title(card) + ' · ' + (to + 1) + ' / ' + items.length;
    }
  }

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
    select(null);
    drag.active = true;
    ignoreClick = true;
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
    if (!active) return;
    list.classList.remove('is-sorting');
    card.classList.remove('is-dragging');
    cards.forEach(el => el.style.removeProperty('transform'));
    if (commit) move(card, to, false);
  }

  // The grip is immediate. A short swipe elsewhere still scrolls the page.
  list.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || drag) return;
    ignoreClick = false;
    const target = event.target;
    if (!target.closest('.drag-area') || target.closest('button:not(.drag-handle),input')) return;
    const card = target.closest('.sort-card');
    const from = index(card);
    const wait = event.pointerType === 'touch' && !target.closest('.drag-handle');
    drag = { card, target, from, to:from, pointerId:event.pointerId, y:event.clientY,
      startY:event.clientY + scrollY, wait };
    target.setPointerCapture(event.pointerId);
    if (wait) drag.hold = setTimeout(begin, 350);
  });
  list.addEventListener('touchmove', event => {
    if (drag?.active && event.cancelable) event.preventDefault();
  }, {passive:false});
  list.addEventListener('pointermove', event => {
    if (drag?.pointerId !== event.pointerId) return;
    drag.y = event.clientY;
    if (Math.abs(drag.y + scrollY - drag.startY) >= 5) drag.moved = true;
    if (!drag.active && drag.moved) {
      if (drag.wait) return finish(false);
      begin();
    }
  });
  list.addEventListener('pointerup', event => {
    if (drag?.pointerId !== event.pointerId) return;
    if (drag.active) {
      drag.y = event.clientY;
      preview();
    }
    finish(true);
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

  // Two taps or keyboard controls provide an alternative to holding a pointer.
  list.addEventListener('click', event => {
    if (ignoreClick && event.detail) return;
    if (event.target.closest('button:not(.drag-handle)')) return;
    if (!event.target.closest('.drag-area')) return;
    const card = event.target.closest('.sort-card');
    if (selected) move(selected, index(card), true);
    else select(card);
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
  function cancel() {
    finish(false);
    if (selected) select(null);
  }
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') cancel();
  }, {signal});
  document.addEventListener('pointerdown', event => {
    if (selected && (!list.contains(event.target) || !event.target.closest('.drag-area'))) select(null);
  }, {signal});
  window.addEventListener('blur', cancel, {signal});
  signal.addEventListener('abort', cancel, {once:true});
}

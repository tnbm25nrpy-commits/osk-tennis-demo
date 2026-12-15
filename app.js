(() => {
'use strict';
const stage = document.getElementById('court-stage');
const zonesWrap = document.getElementById('court-zones');
const zones = document.querySelectorAll('.court-zone');
const portalHint = document.getElementById('court-portal-hint');

const bookingView = document.getElementById('court-booking');
const bookingHeader = bookingView ? bookingView.querySelector('.booking-felt-header') : null;
const bookingBallMark = document.getElementById('booking-page-title');
const feltCurtain = document.getElementById('felt-transition-curtain');
const feltMark = document.getElementById('felt-transition-mark');

// Eagerly decode the stamped OSK wordmark images so they never flash blank on first paint
document.querySelectorAll('.booking-ball-mark__img').forEach((img) => {
  if (typeof img.decode === 'function') {
    img.decode().catch(() => {});
  }
});
const backBtn = document.getElementById('back-to-courts');
const prevDayBtn = document.getElementById('prev-day');
const nextDayBtn = document.getElementById('next-day');
const todayBtn = document.getElementById('today-btn');
const dateLabelEl = document.getElementById('schedule-date-label');
const dateControlEl = document.querySelector('.date-navigation');
const datePickerTrigger = document.getElementById('date-picker-trigger');
const datePickerPopover = document.getElementById('date-picker-popover');
const calPrevBtn = document.getElementById('cal-prev');
const calNextBtn = document.getElementById('cal-next');
const calViewToggleBtn = document.getElementById('cal-view-toggle');
const calMonthLabelEl = document.getElementById('cal-month-label');
const calDaysView = document.getElementById('cal-days-view');
const calDaysGrid = document.getElementById('cal-days-grid');
const calMonthsView = document.getElementById('cal-months-view');
const calMonthsGrid = document.getElementById('cal-months-grid');
const calJumpTodayBtn = document.getElementById('cal-jump-today');
const calJumpTomorrowBtn = document.getElementById('cal-jump-tomorrow');
const scheduleScroll = document.getElementById('schedule-scroll');
const scheduleGrid = document.getElementById('schedule-grid');
const selectionBar = document.getElementById('selection-bar');
const bookingSummaryMeta = document.getElementById('booking-summary-meta');
const bookingFlapValues = new Map();
const bookingToast = document.getElementById('booking-toast');
const legendTrigger = document.getElementById('legend-trigger');
const legendPopover = document.getElementById('legend-popover');

const COURTS = [
  { id: '1', name: 'Platz 1', surface: 'Sand' },
  { id: '2', name: 'Platz 2', surface: 'Sand' },
];

const OPEN_MIN = 7 * 60;   // 07:00
const CLOSE_MIN = 21 * 60; // 21:00
const SLOT_MIN = 30;

// Build 30-min slot list (07:00 .. 20:30)
const SLOTS = [];
for (let m = OPEN_MIN; m + SLOT_MIN <= CLOSE_MIN; m += SLOT_MIN) {
  SLOTS.push({ index: SLOTS.length, startMin: m, endMin: m + SLOT_MIN });
}

function formatMin(totalMinutes) {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function toIsoDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseIsoDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return { y, m, d };
}

function addDays(iso, delta) {
  const { y, m, d } = parseIsoDate(iso);
  const dt = new Date(y, m - 1, d + delta);
  return toIsoDate(dt);
}

function addMonths(iso, deltaMonths) {
  const { y, m, d } = parseIsoDate(iso);
  const targetFirst = new Date(y, m - 1 + deltaMonths, 1);
  const daysInTarget = new Date(targetFirst.getFullYear(), targetFirst.getMonth() + 1, 0).getDate();
  return toIsoDate(new Date(targetFirst.getFullYear(), targetFirst.getMonth(), Math.min(d, daysInTarget)));
}

function formatDateShort(iso) {
  const { y, m, d } = parseIsoDate(iso);
  const dt = new Date(y, m - 1, d);
  return new Intl.DateTimeFormat('de-AT', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(dt);
}

function formatDateLong(iso) {
  const { y, m, d } = parseIsoDate(iso);
  const dt = new Date(y, m - 1, d);
  return new Intl.DateTimeFormat('de-AT', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(dt);
}

function formatMonthYear(year, monthIndex) {
  const dt = new Date(year, monthIndex, 1);
  return new Intl.DateTimeFormat('de-AT', {
    month: 'long',
    year: 'numeric',
  }).format(dt);
}

const SHORT_MONTH_LABELS = Array.from({ length: 12 }, (_, idx) =>
  new Intl.DateTimeFormat('de-AT', { month: 'short' }).format(new Date(2026, idx, 1))
);

const todayIso = toIsoDate(new Date());

// Seed realistic archived-style schedule data per date
const scheduleByDate = new Map();

function getScheduleForDate(iso) {
  if (!scheduleByDate.has(iso)) {
    const dayOffset = Math.round((new Date(iso) - new Date(todayIso)) / 86400000);
    const items =
      dayOffset % 2 === 0
        ? [
            { courtId: '1', startMin: 9 * 60, endMin: 10 * 60, kind: 'own', status: 'confirmed' },
            { courtId: '1', startMin: 11 * 60 + 30, endMin: 12 * 60 + 30, kind: 'busy' },
            { courtId: '1', startMin: 18 * 60, endMin: 20 * 60, kind: 'event', title: 'Jugendtraining', color: '#269BCB' },
            { courtId: '2', startMin: 8 * 60 + 30, endMin: 10 * 60, kind: 'busy' },
            { courtId: '2', startMin: 13 * 60, endMin: 14 * 60 + 30, kind: 'block', title: 'Platzpflege' },
            { courtId: '2', startMin: 17 * 60, endMin: 18 * 60, kind: 'own', status: 'pending_payment' },
          ]
        : [
            { courtId: '1', startMin: 10 * 60, endMin: 11 * 60, kind: 'busy' },
            { courtId: '1', startMin: 14 * 60, endMin: 15 * 60 + 30, kind: 'busy' },
            { courtId: '2', startMin: 9 * 60 + 30, endMin: 11 * 60, kind: 'event', title: 'Herren-Training', color: '#269BCB' },
            { courtId: '2', startMin: 16 * 60, endMin: 17 * 60, kind: 'busy' },
          ];
    scheduleByDate.set(iso, items);
  }
  return scheduleByDate.get(iso);
}

let activeCourtId = '1';
let bookingCelebrationTimer;
let activeDate = todayIso;
let preferredDuration = 60;
let selected = null; // { courtId, startMin, duration }
let isSuggestion = false;
let noSuggestedSlot = false;
const bookingHistory = []; // Actual bookings made in this prototype session.
let bookingToastTimer;
let bookingToastFrame;
let isLaunching = false;
let isClosing = false;
let lastTriggerEl = null;
let transitionTimers = [];

function showBookingToast(message, ms = 3500) {
  clearTimeout(bookingToastTimer);
  cancelAnimationFrame(bookingToastFrame);
  bookingToast.textContent = '';
  bookingToast.hidden = false;
  bookingToastFrame = requestAnimationFrame(() => {
    if (bookingView.hidden) return;
    bookingToast.textContent = message;
    bookingToastTimer = window.setTimeout(() => { bookingToast.hidden = true; bookingToast.textContent = ''; }, ms);
  });
}

function clearTransitionTimers() {
  transitionTimers.forEach((id) => window.clearTimeout(id));
  transitionTimers = [];
}

function scheduleTransition(fn, delayMs) {
  const id = window.setTimeout(fn, delayMs);
  transitionTimers.push(id);
  return id;
}

function getMarkStartScale() {
  return window.innerWidth < 768 ? 1.95 : 2.85;
}

function resetFeltCurtain() {
  if (feltCurtain) {
    feltCurtain.hidden = true;
    feltCurtain.classList.remove('is-lifting', 'is-closing-drop', 'is-closing-fade');
    feltCurtain.style.opacity = '';
    feltCurtain.style.transform = '';
  }
  if (feltMark) {
    feltMark.hidden = true;
    feltMark.classList.remove('is-morphing');
    feltMark.style.opacity = '';
    feltMark.style.transform = '';
  }
}

function overlaps(aStart, aEnd, bStart, bEnd) {
  return aStart < bEnd && aEnd > bStart;
}

function hasConflict(courtId, startMin, duration) {
  const endMin = startMin + duration;
  if (startMin < OPEN_MIN || endMin > CLOSE_MIN) return true;
  const now = new Date();
  if (activeDate < toIsoDate(now) || (activeDate === toIsoDate(now) && startMin < now.getHours() * 60 + now.getMinutes())) return true;
  const items = getScheduleForDate(activeDate);
  return items.some((it) => it.courtId === courtId && overlaps(startMin, endMin, it.startMin, it.endMin));
}

function applySmartPreselection({ advanceDate = false } = {}) {
  const slot = calculateSmartPreselection({
    date: activeDate,
    courtId: activeCourtId,
    getOpeningHours: () => ({ open: OPEN_MIN, close: CLOSE_MIN }),
    getBookings: (date) => getScheduleForDate(date),
    duration: preferredDuration,
    minDuration: SLOT_MIN,
    maxDays: advanceDate ? 30 : 1,
    interval: SLOT_MIN,
    history: bookingHistory,
  });
  if (slot) {
    if (advanceDate) activeDate = slot.date;
    selected = { courtId: slot.courtId, startMin: slot.startMin, duration: slot.duration };
  } else {
    selected = null;
  }
  isSuggestion = Boolean(slot);
  noSuggestedSlot = !slot;
}

// =========================================================================
// COURT PORTAL INTERACTION & BALL-TO-FELT TRANSITION
// =========================================================================
const fineHoverQuery = window.matchMedia('(hover: hover) and (pointer: fine)');
const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

zones.forEach((zone) => {
  const id = zone.dataset.courtId;
  let rect = null;
  let targetX = 0;
  let targetY = 0;
  let curX = 0;
  let curY = 0;
  let sheenRaf = null;

  const stopSheen = () => {
    if (sheenRaf) {
      cancelAnimationFrame(sheenRaf);
      sheenRaf = null;
    }
    rect = null;
  };

  const tickSheen = () => {
    curX += (targetX - curX) * 0.24;
    curY += (targetY - curY) * 0.24;
    zone.style.setProperty('--mx', `${curX.toFixed(1)}px`);
    zone.style.setProperty('--my', `${curY.toFixed(1)}px`);

    if (!isLaunching && (Math.abs(targetX - curX) > 0.25 || Math.abs(targetY - curY) > 0.25)) {
      sheenRaf = requestAnimationFrame(tickSheen);
    } else {
      sheenRaf = null;
    }
  };

  window.addEventListener('resize', () => { rect = null; }, { passive: true });

  zone.addEventListener('pointerenter', (event) => {
    if (event.pointerType === 'mouse' && !isLaunching) {
      stage.dataset.hoveredCourt = id;
      if (fineHoverQuery.matches && !reducedMotionQuery.matches) {
        rect = zone.getBoundingClientRect();
        curX = targetX = event.clientX - rect.left;
        curY = targetY = event.clientY - rect.top;
        zone.style.setProperty('--mx', `${curX.toFixed(1)}px`);
        zone.style.setProperty('--my', `${curY.toFixed(1)}px`);
      }
    }
  });

  zone.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'mouse' || isLaunching || !fineHoverQuery.matches || reducedMotionQuery.matches) return;
    if (!rect) rect = zone.getBoundingClientRect();
    targetX = event.clientX - rect.left;
    targetY = event.clientY - rect.top;
    if (!sheenRaf) sheenRaf = requestAnimationFrame(tickSheen);
  }, { passive: true });

  zone.addEventListener('pointerleave', (event) => {
    if (event.pointerType === 'mouse') {
      stopSheen();
      if (!isLaunching && stage.dataset.hoveredCourt === id) {
        stage.dataset.hoveredCourt = '';
      }
    }
  });

  zone.addEventListener('focus', () => {
    if (!isLaunching && zone.matches(':focus-visible')) stage.dataset.hoveredCourt = id;
  });

  zone.addEventListener('blur', () => {
    if (!isLaunching && stage.dataset.hoveredCourt === id) {
      stage.dataset.hoveredCourt = '';
    }
  });

  zone.addEventListener('click', () => {
    if (isLaunching || isClosing) return;
    stopSheen();
    isLaunching = true;
    lastTriggerEl = zone;
    activeCourtId = id;
    stage.dataset.hoveredCourt = id;
    stage.dataset.state = 'launching';
    zone.classList.add('is-launching');
    portalHint.textContent = `${zone.dataset.courtName} gewählt — Ball wird aufgeschlagen…`;

    clearTransitionTimers();
    resetFeltCurtain();

    if (window.OSKCourtRally) {
      window.OSKCourtRally.launchCourtTransition(id, {
        onProgress(_tRise, veilAlpha) {
          if (feltCurtain && veilAlpha > 0.002) {
            if (feltCurtain.hidden) {
              feltCurtain.hidden = false;
              feltCurtain.style.transform = 'translate3d(0, 0, 0)';
            }
            feltCurtain.style.opacity = veilAlpha.toFixed(3);
          }
        },
        onPeakFill(peakStampWidth) {
          showBookingView(id, { animateCurtain: true, peakStampWidth });
        },
      });
    } else {
      showBookingView(id, { animateCurtain: false });
    }
  });
});

function showBookingView(courtId, { animateCurtain = false, peakStampWidth = null, fromPopstate = false } = {}) {
  clearTransitionTimers();
  resetFeltCurtain();
  activeCourtId = COURTS.some((court) => court.id === String(courtId)) ? String(courtId) : COURTS[0].id;
  isLaunching = false;
  isClosing = false;
  applySmartPreselection({ advanceDate: true });
  bookingToast.hidden = true;

  stage.dataset.state = 'booking';
  stage.dataset.hoveredCourt = '';
  zones.forEach((z) => z.classList.remove('is-launching'));

  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const shouldLiftCurtain = Boolean(animateCurtain && feltCurtain && !prefersReduced);

  bookingView.classList.remove('is-entering');
  bookingView.hidden = false;
  scheduleScroll.scrollTop = 0;
  document.querySelectorAll('header.site-header, main#top, footer.site-footer').forEach((el) => { el.inert = true; });
  document.body.style.overflow = 'hidden';

  portalHint.textContent = `Direktbuchung · Platz ${activeCourtId}`;
  renderBookingPage();
  if (window.OSKMountainPanorama) {
    window.OSKMountainPanorama.playOnce({ delayMs: shouldLiftCurtain ? 240 : 0 });
  }
  backBtn.focus({ preventScroll: true });
  if (!fromPopstate && (!history.state || history.state.view !== 'booking')) history.pushState({ view: 'booking', courtId: activeCourtId }, '', `#buchen-platz-${activeCourtId}`);

  if (shouldLiftCurtain) {
    // Keep curtain at 100% viewport coverage while measuring the exact felt header & wordmark targets
    feltCurtain.hidden = false;
    feltCurtain.classList.remove('is-lifting', 'is-closing-drop', 'is-closing-fade');
    feltCurtain.style.opacity = '1';
    feltCurtain.style.transform = 'translate3d(0, 0, 0)';

    const headerH = bookingHeader ? bookingHeader.getBoundingClientRect().height : 84;
    const targetY = -Math.max(0, window.innerHeight - headerH);
    feltCurtain.style.setProperty('--curtain-target-y', `${Math.round(targetY)}px`);

    if (feltMark && bookingBallMark) {
      const markRect = bookingBallMark.getBoundingClientRect();
      const baseScale =
        peakStampWidth && markRect.width > 0
          ? peakStampWidth / markRect.width
          : getMarkStartScale();
      const markDx = markRect.left + markRect.width * 0.5 - window.innerWidth * 0.5;
      const markDy = markRect.top + markRect.height * 0.5 - window.innerHeight * 0.5;

      feltMark.hidden = false;
      feltMark.classList.remove('is-morphing');
      feltMark.style.setProperty('--mark-start-scale', baseScale.toFixed(4));
      feltMark.style.setProperty('--mark-dx', `${markDx.toFixed(1)}px`);
      feltMark.style.setProperty('--mark-dy', `${markDy.toFixed(1)}px`);
      feltMark.style.opacity = '1';
      feltMark.style.transform = `translate3d(-50%, -50%, 0) rotate(0rad) scale(${baseScale.toFixed(4)})`;
    }

    bookingView.classList.add('is-entering');

    // Double-rAF guarantees Frame 1 paints the full felt curtain & center mark cleanly
    // before Frame 2 glides both together into .booking-felt-header.
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (isClosing || bookingView.hidden) return;
        feltCurtain.style.opacity = '';
        feltCurtain.style.transform = '';
        feltCurtain.classList.add('is-lifting');

        if (feltMark) {
          feltMark.style.opacity = '';
          feltMark.style.transform = '';
          feltMark.classList.add('is-morphing');
        }
      });
    });

    scheduleTransition(() => {
      bookingView.classList.remove('is-entering');
      resetFeltCurtain();
    }, 590);
  } else {
    resetFeltCurtain();
  }
}

function returnToCourts({ fromPopstate = false } = {}) {
  if (bookingView.hidden || isClosing) return;
  if (!fromPopstate && history.state && history.state.view === 'booking') { history.back(); return; }
  if (feltMark) { feltMark.hidden = true; feltMark.classList.remove('is-morphing'); feltMark.style.opacity = ''; feltMark.style.transform = ''; }
  closeDatePicker();
  closeLegendPopover();
  isClosing = true;
  clearTransitionTimers();

  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const revealCourtsBehindCurtain = () => {
    bookingView.hidden = true;
    bookingView.classList.remove('is-entering');
    document.body.style.overflow = '';
    document.querySelectorAll('header.site-header, main#top, footer.site-footer').forEach((el) => { el.inert = false; });
    clearTimeout(bookingToastTimer); cancelAnimationFrame(bookingToastFrame); bookingToast.hidden = true; bookingToast.textContent = '';
    stage.dataset.state = 'courts';
    portalHint.textContent = 'Wähle einen Platz direkt am Spielfeld';
    if (window.OSKCourtRally) {
      window.OSKCourtRally.resetCourt(activeCourtId);
    }
  };

  const finishClose = () => {
    resetFeltCurtain();
    isClosing = false;
    const target = lastTriggerEl || document.querySelector(`.court-zone[data-court-id="${activeCourtId}"]`);
    if (target) target.focus({ preventScroll: true });
  };

  if (prefersReduced || !feltCurtain) {
    revealCourtsBehindCurtain();
    finishClose();
    return;
  }

  // Reverse physical mirror: felt curtain drops swiftly from the felt topbar, then dissolves to sunlit courts
  const headerH = bookingHeader ? bookingHeader.getBoundingClientRect().height : 84;
  const startY = -Math.max(0, window.innerHeight - headerH);

  feltCurtain.hidden = false;
  feltCurtain.classList.remove('is-lifting', 'is-closing-drop', 'is-closing-fade');
  feltCurtain.style.transform = `translate3d(0, ${Math.round(startY)}px, 0)`;
  feltCurtain.style.opacity = '1';

  // Force layout so the drop starts cleanly from the exact header seam position
  void feltCurtain.offsetHeight;

  feltCurtain.style.transform = '';
  feltCurtain.style.opacity = '';
  feltCurtain.classList.add('is-closing-drop');

  scheduleTransition(() => {
    revealCourtsBehindCurtain();
    feltCurtain.classList.remove('is-closing-drop');
    feltCurtain.classList.add('is-closing-fade');
  }, 240);

  scheduleTransition(() => {
    finishClose();
  }, 490);
}

// =========================================================================
// SCHEDULE GRID & SELECTION BAR RENDERING
// =========================================================================
function renderBookingPage() {
  const focused = document.activeElement;
  const focusKey = focused && focused.dataset.focusKey;
  const focusId = focused && focused.id;
  const shortDate = formatDateShort(activeDate);
  const dateParts = parseIsoDate(activeDate);
  dateLabelEl.textContent = new Intl.DateTimeFormat('de-AT', { month: 'long', year: 'numeric' }).format(new Date(dateParts.y, dateParts.m - 1, dateParts.d));
  if (datePickerTrigger) {
    datePickerTrigger.setAttribute('aria-label', `${dateLabelEl.textContent} (${shortDate}) — Kalender öffnen`);
  }
  todayBtn.hidden = activeDate === todayIso;
  prevDayBtn.disabled = activeDate === todayIso;

  renderDateStrip();
  renderCourtSwitcher();
  renderGrid();
  renderSelectionBar();
  if (isDatePickerOpen()) {
    renderCalendar();
  }
  if (focusKey) {
    const replacement = Array.from(bookingView.querySelectorAll('[data-focus-key]')).find((el) => el.dataset.focusKey === focusKey && !el.disabled);
    (replacement || backBtn).focus({ preventScroll: true });
  } else if (focusId && focused && !focused.isConnected) {
    (document.getElementById(focusId) || backBtn).focus({ preventScroll: true });
  }
}

function renderDateStrip() {
  const strip = document.getElementById('date-strip');
  strip.innerHTML = '';
  const { y, m, d } = parseIsoDate(activeDate);
  const weekday = (new Date(y, m - 1, d).getDay() + 6) % 7;
  const monday = addDays(activeDate, -weekday);
  for (let i = 0; i < 7; i++) {
    const iso = addDays(monday, i);
    const parts = parseIsoDate(iso);
    const date = new Date(parts.y, parts.m - 1, parts.d);
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.focusKey = `date-${iso}`;
    button.disabled = iso < todayIso;
    if (iso === activeDate) button.setAttribute('aria-current', 'date');
    button.className = `date-strip__day${iso === activeDate ? ' is-active' : ''}${iso === todayIso ? ' is-today' : ''}`;
    button.setAttribute('aria-label', formatDateLong(iso));
    button.setAttribute('aria-pressed', String(iso === activeDate));
    button.innerHTML = `<span>${new Intl.DateTimeFormat('de-AT', { weekday: 'short' }).format(date).replace('.', '')}</span><strong>${parts.d}</strong>`;
    button.addEventListener('click', () => selectActiveDate(iso));
    strip.appendChild(button);
  }
}

function renderCourtSwitcher() {
  const switcher = document.getElementById('court-switcher');
  const court = COURTS.find((item) => item.id === activeCourtId) || COURTS[0];
  const courtPreview = document.getElementById('court-image-preview');
  document.getElementById('active-court-name').textContent = court.name;
  document.getElementById('active-court-surface').textContent = court.surface === 'Sand' ? 'Sandplatz' : court.surface;
  document.getElementById('court-image-number').textContent = court.id.padStart(2, '0');
  if (courtPreview) {
    courtPreview.dataset.courtId = court.id;
    courtPreview.setAttribute('aria-label', `Ansicht von ${court.name}`);
  }
  switcher.innerHTML = '';
  COURTS.forEach((item) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.focusKey = `court-${item.id}`;
    button.innerHTML = `<span class="court-choice-name">${item.name}</span><span class="court-choice-surface">${item.surface === 'Sand' ? 'Sandplatz' : item.surface}</span>`;
    button.className = item.id === court.id ? 'is-active' : '';
    button.setAttribute('aria-pressed', String(item.id === court.id));
    button.addEventListener('click', () => {
      if (activeCourtId === item.id) return;
      activeCourtId = item.id;
      applySmartPreselection();
      clearTimeout(bookingToastTimer);
      bookingToast.hidden = true;
      renderBookingPage();
    });
    switcher.appendChild(button);
  });
}

function renderGrid() {
  const items = getScheduleForDate(activeDate);
  scheduleGrid.innerHTML = '';
  const periods = [
    { name: 'Vormittag', start: 7 * 60, end: 12 * 60 },
    { name: 'Nachmittag', start: 12 * 60, end: 17 * 60 },
    { name: 'Abend', start: 17 * 60, end: 21 * 60 },
  ];
  COURTS.filter((court) => court.id === activeCourtId).forEach((court) => {
    const courtItems = items.filter((item) => item.courtId === court.id);
    const card = document.createElement('article');
    card.className = 'court-card';
    periods.forEach((period) => {
      const section = document.createElement('section');
      section.className = 'time-section';
      section.innerHTML = `<h4>${period.name}</h4>`;
      const grid = document.createElement('div');
      grid.className = 'time-pills';
      SLOTS.filter((slot) => slot.startMin >= period.start && slot.startMin < period.end).forEach((slot) => {
        courtItems.filter((item) => item.kind === 'event' && Math.max(item.startMin, period.start) === slot.startMin).forEach((event) => {
          const banner = document.createElement('p');
          banner.className = 'event-banner';
          banner.textContent = `${formatMin(Math.max(event.startMin, period.start))}\u2013${formatMin(Math.min(event.endMin, period.end))} \u00b7 ${event.title || 'Vereinstermin'}`;
          grid.appendChild(banner);
        });
        const occupant = courtItems.find((item) => overlaps(slot.startMin, slot.endMin, item.startMin, item.endMin));
        if (occupant && occupant.kind === 'event') return;
        const covered = selected && selected.courtId === court.id && slot.startMin >= selected.startMin && slot.startMin < selected.startMin + selected.duration;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'time-pill';
        button.dataset.focusKey = `slot-${court.id}-${slot.startMin}`;
        button.textContent = formatMin(slot.startMin);
        const now = new Date();
        const past = activeDate < toIsoDate(now) || (activeDate === toIsoDate(now) && slot.startMin < now.getHours() * 60 + now.getMinutes());
        if (past && !occupant) {
          button.classList.add('is-unavailable');
          button.disabled = true;
          button.setAttribute('aria-label', `${court.name}, ${formatMin(slot.startMin)}, vergangen`);
        } else if (occupant) {
          const status = occupant.kind === 'own' ? (occupant.status === 'pending_payment' ? 'Offen' : 'Deine Buchung') : occupant.kind === 'block' ? (occupant.title || 'Gesperrt') : 'Belegt';
          button.classList.add(occupant.kind === 'own' ? (occupant.status === 'pending_payment' ? 'is-pending' : 'is-own') : 'is-unavailable');
          button.disabled = true;
          button.setAttribute('aria-label', `${court.name}, ${formatMin(slot.startMin)}, ${status}`);
          button.title = status;
          if (occupant.kind === 'block') { button.classList.add('is-blocked'); button.textContent += ` · ${status}`; }
        } else {
          if (covered) button.classList.add(isSuggestion ? 'is-suggested' : 'is-selected');
          button.setAttribute('aria-label', `${court.name}, ${formatMin(slot.startMin)}, ${covered ? 'ausgewählt' : 'frei'}`);
          button.setAttribute('aria-pressed', String(Boolean(covered)));
          button.addEventListener('click', () => {
            if (hasConflict(court.id, slot.startMin, preferredDuration)) {
              showBookingToast('Dieser Zeitraum ist für die gewählte Dauer nicht verfügbar.');
              return;
            }
            isSuggestion = false;
            noSuggestedSlot = false;
            selected = { courtId: court.id, startMin: slot.startMin, duration: preferredDuration };
            activeCourtId = court.id;
            clearTimeout(bookingToastTimer);
            bookingToast.hidden = true;
            renderBookingPage();
          });
        }
        grid.appendChild(button);
      });
      section.appendChild(grid);
      card.appendChild(section);
    });
    scheduleGrid.appendChild(card);
  });
}

function renderSelectionBar() {
  const activeCourt = COURTS.find((c) => c.id === activeCourtId) || COURTS[0];
  if (bookingSummaryMeta) bookingSummaryMeta.textContent = `${activeCourt ? activeCourt.name : 'Platz'} · ${activeCourt.surface === 'Sand' ? 'Sandplatz' : activeCourt.surface} · ${formatDateShort(activeDate)}`;
  const durationMarkup = `<div class="selection-duration-label">Dauer</div><div class="duration-picker" role="group" aria-label="Spieldauer wählen">${[30, 60, 90, 120].map(duration => `<button type="button" data-duration="${duration}" data-focus-key="duration-${duration}" class="${(selected ? selected.duration : preferredDuration) === duration ? 'duration-active' : ''}" aria-pressed="${(selected ? selected.duration : preferredDuration) === duration}">${duration} Min</button>`).join('')}</div>`;
  const bindDuration = () => selectionBar.querySelectorAll('[data-duration]').forEach(button => button.addEventListener('click', () => {
    const duration = Number(button.dataset.duration);
    if (selected && hasConflict(selected.courtId, selected.startMin, duration)) {
      showBookingToast('Dieser Zeitraum ist für die gewählte Dauer nicht verfügbar.');
      return;
    }
    preferredDuration = duration;
    if (selected) { selected.duration = duration; isSuggestion = false; }
    bookingToast.hidden = true;
    renderBookingPage();
  }));
  if (!selected) {
    bookingFlapValues.clear();
    selectionBar.hidden = false;
    selectionBar.classList.remove('selection-visible');
    const emptyMessage = noSuggestedSlot ? 'Kein freier Zeitraum gefunden. Bitte w\u00e4hle einen anderen Tag oder Platz.' : 'W\u00e4hle eine Startzeit im Zeitplan.';
    selectionBar.innerHTML = `<p class="selection-empty">Bitte Startzeit wählen</p>${durationMarkup}<button type="button" class="btn-primary" disabled>Buchen</button>`;
    bindDuration();
    return;
  }

  const court = COURTS.find((c) => c.id === selected.courtId);
  const endMin = selected.startMin + selected.duration;
  const startLabel = formatMin(selected.startMin);
  const endLabel = formatMin(endMin);
  const previousDuration = bookingFlapValues.get('duration');
  const durationChanged = previousDuration !== undefined && previousDuration !== selected.duration;
  bookingFlapValues.set('duration', selected.duration);
  const groups = [
    { key: 'start-hour', value: startLabel.slice(0, 2) },
    { key: 'start-minute', value: startLabel.slice(3, 5) },
    { key: 'end-hour', value: endLabel.slice(0, 2) },
    { key: 'end-minute', value: endLabel.slice(3, 5) },
  ];
  const flapMarkup = groups.map(({ key, value }) => {
    const previous = bookingFlapValues.get(key);
    bookingFlapValues.set(key, value);
    const changed = !window.matchMedia('(prefers-reduced-motion: reduce)').matches && previous !== undefined && previous !== value;
    return `<span class="split-flap"${changed ? ' data-flip="true"' : ''}>
        <span class="split-flap__readout">${value}</span>
        <span class="split-flap__upper" aria-hidden="true"><span>${previous ?? value}</span></span>
        <span class="split-flap__lower" aria-hidden="true"><span>${value}</span></span>
      </span>`;
  });

  selectionBar.hidden = false;
  selectionBar.classList.add('selection-visible');
  selectionBar.innerHTML = `
    <div class="selection-copy${isSuggestion ? ' is-suggestion' : ''}">
      ${isSuggestion ? '<span class="suggestion-label">Vorschlag &middot; Freier Zeitraum</span>' : ''}
      <div class="booking-time-readout" role="img" aria-label="${court ? court.name : 'Platz'}, ${formatDateShort(activeDate).replace(/,? \d{4}$/, '')}, ${startLabel} bis ${endLabel}, ${selected.duration} Minuten">
        <span class="booking-time-group">${flapMarkup[0]}<span class="booking-time-separator">:</span>${flapMarkup[1]}</span>
        <span class="booking-time-range" aria-hidden="true">–</span>
        <span class="booking-time-group">${flapMarkup[2]}<span class="booking-time-separator">:</span>${flapMarkup[3]}</span>
        <span class="booking-duration-badge${durationChanged ? ' is-updated' : ''}"><span class="booking-duration-text">${selected.duration} MIN</span></span>
      </div>
    </div>
    ${durationMarkup}
    <div class="selection-actions">
      <button type="button" class="btn-primary" id="confirm-booking">Buchen</button>
      <button type="button" class="selection-cancel" id="cancel-selection">Auswahl zurücksetzen</button>
    </div>
  `;

  bindDuration();
  selectionBar.querySelectorAll('.split-flap[data-flip="true"] .split-flap__lower').forEach((flap) => {
    flap.addEventListener('animationend', (event) => {
      if (event.animationName === 'split-flap-bottom') flap.parentElement?.removeAttribute('data-flip');
    }, { once: true });
  });

  const cancelBtn = document.getElementById('cancel-selection');
  if (cancelBtn) {
    cancelBtn.addEventListener('click', () => {
      selected = null;
      isSuggestion = false;
      renderBookingPage();
    });
  }

  const confirmBtn = document.getElementById('confirm-booking');
  if (confirmBtn) {
    confirmBtn.addEventListener('click', () => {
      if (!selected) return;
      if (hasConflict(selected.courtId, selected.startMin, selected.duration)) {
        selected = null;
        isSuggestion = false;
        renderBookingPage();
        showBookingToast('Dieser Zeitraum ist nicht mehr frei. Bitte wähle eine andere Zeit.');
        return;
      }
      clearTimeout(bookingToastTimer);
      const items = getScheduleForDate(activeDate);
      const bookedCourt = COURTS.find((c) => c.id === selected.courtId);
      const startStr = formatMin(selected.startMin);
      const endStr = formatMin(selected.startMin + selected.duration);

      bookingHistory.push({ date: activeDate, courtId: selected.courtId, startMin: selected.startMin });
      items.push({
        courtId: selected.courtId,
        startMin: selected.startMin,
        endMin: selected.startMin + selected.duration,
        kind: 'own',
        status: 'confirmed',
      });

      selected = null;
      isSuggestion = false;
      renderBookingPage();

      // Keep the booking workspace quiet until a booking has actually succeeded.
      const bookingCard = document.querySelector('.booking-court-card');
      if (bookingCard) {
        bookingCard.classList.remove('is-celebrating');
        // Restart the short serve animation if the user books again quickly.
        void bookingCard.offsetWidth;
        bookingCard.classList.add('is-celebrating');
        clearTimeout(bookingCelebrationTimer);
        bookingCelebrationTimer = window.setTimeout(() => bookingCard.classList.remove('is-celebrating'), 850);
      }

      showBookingToast(`Gebucht: ${bookedCourt ? bookedCourt.name : 'Platz'} · ${startStr}–${endStr}`);
    });
  }
}

// =========================================================================
// CALENDAR POPOVER (GOOGLE / APPLE CALENDAR & BOOKING APP BEHAVIOR)
// =========================================================================
const supportsNativePopover = Boolean(
  datePickerPopover && typeof datePickerPopover.showPopover === 'function'
);

let calViewYear = parseIsoDate(todayIso).y;
let calViewMonth = parseIsoDate(todayIso).m - 1; // 0..11
let calMode = 'days'; // 'days' | 'months'
let calFocusedDate = todayIso;

function isDatePickerOpen() {
  if (!datePickerPopover) return false;
  return supportsNativePopover
    ? datePickerPopover.matches(':popover-open')
    : datePickerPopover.classList.contains('is-open');
}

function positionFallbackPopover() {
  if (!datePickerPopover || !dateControlEl) return;
  const rect = dateControlEl.getBoundingClientRect();
  const top = Math.min(window.innerHeight - 16, Math.round(rect.bottom + 8));
  const right = Math.max(12, Math.round(window.innerWidth - rect.right));
  datePickerPopover.style.setProperty('--cal-fallback-top', `${top}px`);
  datePickerPopover.style.setProperty('--cal-fallback-right', `${right}px`);
}

function selectActiveDate(iso, { closeCalendar = false, restoreFocus = false } = {}) {
  if (iso < todayIso) return;
  activeDate = iso;
  applySmartPreselection();
  clearTimeout(bookingToastTimer);
  bookingToast.hidden = true;
  if (closeCalendar) {
    closeDatePicker({ restoreFocus });
  }
  renderBookingPage();
}

function syncCalendarToDate(iso) {
  const { y, m } = parseIsoDate(iso);
  calViewYear = y;
  calViewMonth = m - 1;
  calFocusedDate = iso;
  calMode = 'days';
}

function handleDatePickerOpened() {
  syncCalendarToDate(activeDate);
  if (datePickerTrigger) {
    datePickerTrigger.setAttribute('aria-expanded', 'true');
  }
  positionFallbackPopover();
  renderCalendar();
  focusCalendarDay(calFocusedDate);
}

function handleDatePickerClosed() {
  calMode = 'days';
  if (datePickerTrigger) {
    datePickerTrigger.setAttribute('aria-expanded', 'false');
  }
}

function openDatePicker() {
  if (!datePickerPopover || isDatePickerOpen()) return;
  if (supportsNativePopover) {
    datePickerPopover.showPopover();
  } else {
    datePickerPopover.classList.add('is-open');
    handleDatePickerOpened();
  }
}

function closeDatePicker({ restoreFocus = false } = {}) {
  if (!datePickerPopover || !isDatePickerOpen()) return;
  if (supportsNativePopover) {
    datePickerPopover.hidePopover();
  } else {
    datePickerPopover.classList.remove('is-open');
    handleDatePickerClosed();
  }
  if (restoreFocus && datePickerTrigger) {
    datePickerTrigger.focus({ preventScroll: true });
  }
}

function focusCalendarDay(iso) {
  if (!calDaysGrid) return;
  const target = calDaysGrid.querySelector(`button[data-iso="${iso}"]`);
  if (target) {
    target.focus({ preventScroll: true });
  }
}

function hasOwnBookingOnDate(iso) {
  if (!scheduleByDate.has(iso)) return false;
  return scheduleByDate.get(iso).some((it) => it.kind === 'own');
}

function renderCalendar() {
  if (!datePickerPopover) return;
  const isMonthMode = calMode === 'months';

  if (calViewToggleBtn) {
    calViewToggleBtn.setAttribute('aria-expanded', String(isMonthMode));
  }
  if (calMonthLabelEl) {
    calMonthLabelEl.textContent = isMonthMode
      ? String(calViewYear)
      : formatMonthYear(calViewYear, calViewMonth);
  }
  if (calPrevBtn) {
    calPrevBtn.setAttribute('aria-label', isMonthMode ? 'Vorheriges Jahr' : 'Vorheriger Monat');
  }
  if (calNextBtn) {
    calNextBtn.setAttribute('aria-label', isMonthMode ? 'Nächstes Jahr' : 'Nächster Monat');
  }
  if (calDaysView) calDaysView.hidden = isMonthMode;
  if (calMonthsView) calMonthsView.hidden = !isMonthMode;

  const tomorrowIso = addDays(todayIso, 1);
  if (calJumpTodayBtn) {
    calJumpTodayBtn.classList.toggle('is-active', activeDate === todayIso);
  }
  if (calJumpTomorrowBtn) {
    calJumpTomorrowBtn.classList.toggle('is-active', activeDate === tomorrowIso);
  }

  if (isMonthMode) {
    renderCalendarMonths();
  } else {
    renderCalendarDays();
  }
}

function renderCalendarDays() {
  if (!calDaysGrid) return;
  calDaysGrid.innerHTML = '';

  const firstOfMonth = new Date(calViewYear, calViewMonth, 1);
  // Monday-first weekday index (0 = Mo .. 6 = So)
  const firstWeekdayMon = (firstOfMonth.getDay() + 6) % 7;
  const gridStart = new Date(calViewYear, calViewMonth, 1 - firstWeekdayMon);

  // Ensure a valid roving tabindex target inside the visible 42-day grid
  const visibleIsos = [];
  for (let i = 0; i < 42; i += 1) {
    const dt = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
    visibleIsos.push(toIsoDate(dt));
  }
  const focusTargetIso = visibleIsos.includes(calFocusedDate) && calFocusedDate >= todayIso
    ? calFocusedDate
    : visibleIsos.includes(activeDate)
      ? activeDate
      : visibleIsos.includes(todayIso) ? todayIso : visibleIsos.find((iso) => iso >= todayIso);

  for (let i = 0; i < 42; i += 1) {
    const dt = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
    const iso = visibleIsos[i];
    const isOutside = dt.getMonth() !== calViewMonth;
    const isToday = iso === todayIso;
    const isSelected = iso === activeDate;
    const isPast = iso < todayIso;
    const hasOwn = hasOwnBookingOnDate(iso);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cal-day';
    btn.dataset.iso = iso;
    btn.disabled = isPast;
    btn.setAttribute('aria-pressed', String(isSelected));
    if (isToday) btn.setAttribute('aria-current', 'date');
    btn.tabIndex = iso === focusTargetIso ? 0 : -1;

    if (isOutside) btn.classList.add('is-outside');
    if (isPast) btn.classList.add('is-past');
    if (isToday) btn.classList.add('is-today');
    if (isSelected) btn.classList.add('is-selected');

    const ownLabel = hasOwn ? ', eigene Buchung vorhanden' : '';
    const todayLabel = isToday ? ', Heute' : '';
    btn.setAttribute('aria-label', `${formatDateLong(iso)}${todayLabel}${ownLabel}`);

    btn.innerHTML = hasOwn
      ? `<span>${dt.getDate()}</span><span class="cal-day__dot" aria-hidden="true"></span>`
      : `<span>${dt.getDate()}</span>`;

    btn.addEventListener('click', () => {
      selectActiveDate(iso, { closeCalendar: true, restoreFocus: true });
    });

    btn.addEventListener('focus', () => {
      calFocusedDate = iso;
      calDaysGrid.querySelectorAll('.cal-day[tabindex="0"]').forEach((el) => {
        if (el !== btn) el.tabIndex = -1;
      });
      btn.tabIndex = 0;
    });

    if (i % 7 === 0) { const row = document.createElement('div'); row.className = 'cal-week'; row.setAttribute('role', 'row'); calDaysGrid.appendChild(row); }
    const cell = document.createElement('div'); cell.className = 'cal-cell'; cell.setAttribute('role', 'gridcell'); cell.setAttribute('aria-selected', String(isSelected)); cell.appendChild(btn); calDaysGrid.lastElementChild.appendChild(cell);
  }
}

function renderCalendarMonths() {
  if (!calMonthsGrid) return;
  calMonthsGrid.innerHTML = '';

  const todayParts = parseIsoDate(todayIso);
  const activeParts = parseIsoDate(activeDate);

  SHORT_MONTH_LABELS.forEach((label, monthIdx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cal-month-btn';
    btn.textContent = label;

    const isCurrentMonth = calViewYear === todayParts.y && monthIdx === todayParts.m - 1;
    const isActiveMonth = calViewYear === activeParts.y && monthIdx === activeParts.m - 1;
    if (isCurrentMonth) btn.classList.add('is-current');
    if (isActiveMonth) btn.classList.add('is-selected');

    btn.setAttribute('aria-pressed', String(isActiveMonth));
    btn.addEventListener('click', () => {
      calViewMonth = monthIdx;
      const focusedDay = parseIsoDate(calFocusedDate).d;
      const maxDay = new Date(calViewYear, calViewMonth + 1, 0).getDate();
      calFocusedDate = toIsoDate(new Date(calViewYear, calViewMonth, Math.min(focusedDay, maxDay)));
      calMode = 'days';
      renderCalendar();
      focusCalendarDay(calFocusedDate);
    });

    calMonthsGrid.appendChild(btn);
  });
}

function moveCalendarFocus(nextIso) {
  if (nextIso < todayIso) nextIso = todayIso;
  const { y, m } = parseIsoDate(nextIso);
  calFocusedDate = nextIso;
  calViewYear = y;
  calViewMonth = m - 1;
  renderCalendar();
  focusCalendarDay(nextIso);
}

if (datePickerPopover) {
  if (supportsNativePopover) {
    datePickerPopover.addEventListener('toggle', (e) => {
      if (e.newState === 'open') {
        handleDatePickerOpened();
      } else {
        handleDatePickerClosed();
      }
    });
  } else if (datePickerTrigger) {
    datePickerTrigger.addEventListener('click', (e) => {
      e.stopPropagation();
      if (isDatePickerOpen()) {
        closeDatePicker();
      } else {
        openDatePicker();
      }
    });

    document.addEventListener('click', (e) => {
      if (!isDatePickerOpen()) return;
      if (!datePickerPopover.contains(e.target) && !datePickerTrigger.contains(e.target)) {
        closeDatePicker();
      }
    });
  }
}

if (calPrevBtn) {
  calPrevBtn.addEventListener('click', () => {
    if (calMode === 'months') {
      calViewYear -= 1;
    } else {
      calViewMonth -= 1;
      if (calViewMonth < 0) {
        calViewMonth = 11;
        calViewYear -= 1;
      }
    }
    renderCalendar();
  });
}

if (calNextBtn) {
  calNextBtn.addEventListener('click', () => {
    if (calMode === 'months') {
      calViewYear += 1;
    } else {
      calViewMonth += 1;
      if (calViewMonth > 11) {
        calViewMonth = 0;
        calViewYear += 1;
      }
    }
    renderCalendar();
  });
}

if (calViewToggleBtn) {
  calViewToggleBtn.addEventListener('click', () => {
    calMode = calMode === 'days' ? 'months' : 'days';
    renderCalendar();
    if (calMode === 'months') (calMonthsGrid.querySelector('.is-selected') || calMonthsGrid.querySelector('button'))?.focus();
  });
}

if (calJumpTodayBtn) {
  calJumpTodayBtn.addEventListener('click', () => {
    selectActiveDate(todayIso, { closeCalendar: true, restoreFocus: true });
  });
}

if (calJumpTomorrowBtn) {
  calJumpTomorrowBtn.addEventListener('click', () => {
    selectActiveDate(addDays(todayIso, 1), { closeCalendar: true, restoreFocus: true });
  });
}

if (calDaysGrid) {
  calDaysGrid.addEventListener('keydown', (e) => {
    let nextIso = null;
    if (e.key === 'ArrowRight') {
      nextIso = addDays(calFocusedDate, 1);
    } else if (e.key === 'ArrowLeft') {
      nextIso = addDays(calFocusedDate, -1);
    } else if (e.key === 'ArrowDown') {
      nextIso = addDays(calFocusedDate, 7);
    } else if (e.key === 'ArrowUp') {
      nextIso = addDays(calFocusedDate, -7);
    } else if (e.key === 'PageDown') {
      nextIso = addMonths(calFocusedDate, e.shiftKey ? 12 : 1);
    } else if (e.key === 'PageUp') {
      nextIso = addMonths(calFocusedDate, e.shiftKey ? -12 : -1);
    } else if (e.key === 'Home') {
      const { y, m, d } = parseIsoDate(calFocusedDate);
      const dt = new Date(y, m - 1, d);
      const monOffset = (dt.getDay() + 6) % 7;
      nextIso = addDays(calFocusedDate, -monOffset);
    } else if (e.key === 'End') {
      const { y, m, d } = parseIsoDate(calFocusedDate);
      const dt = new Date(y, m - 1, d);
      const sunOffset = 6 - ((dt.getDay() + 6) % 7);
      nextIso = addDays(calFocusedDate, sunOffset);
    } else if (e.key === 't' || e.key === 'T') {
      nextIso = todayIso;
    }

    if (nextIso) {
      e.preventDefault();
      moveCalendarFocus(nextIso);
    }
  });
}

window.addEventListener('resize', () => {
  if (isDatePickerOpen()) {
    positionFallbackPopover();
  }
  if (isLegendOpen()) {
    positionFallbackLegendPopover();
  }
});

// =========================================================================
// LEGEND TOGGLETIP POPOVER (HOVER ON DESKTOP, TAP ON MOBILE, KEYBOARD SAFE)
// =========================================================================
const supportsNativeInterest = 'interestForElement' in HTMLButtonElement.prototype;
const legendProbe = document.createElement('div');
legendProbe.popover = 'hint';
const supportsPopoverHint = legendProbe.popover === 'hint';

let legendOpenTimer = null;
let legendCloseTimer = null;
let legendOpenedByHover = false;

function clearLegendTimers() {
  if (legendOpenTimer) {
    window.clearTimeout(legendOpenTimer);
    legendOpenTimer = null;
  }
  if (legendCloseTimer) {
    window.clearTimeout(legendCloseTimer);
    legendCloseTimer = null;
  }
}

function isLegendOpen() {
  if (!legendPopover) return false;
  return supportsNativePopover
    ? legendPopover.matches(':popover-open')
    : legendPopover.classList.contains('is-open');
}

function positionFallbackLegendPopover() {
  if (!legendPopover || !legendTrigger) return;
  const rect = legendTrigger.getBoundingClientRect();
  const bottom = Math.max(12, Math.round(window.innerHeight - rect.top + 8));
  const left = Math.max(12, Math.min(window.innerWidth - 308, Math.round(rect.left)));
  legendPopover.style.setProperty('--legend-fallback-bottom', `${bottom}px`);
  legendPopover.style.setProperty('--legend-fallback-left', `${left}px`);
}

function openLegendPopover({ byHover = false } = {}) {
  if (!legendPopover) return;
  clearLegendTimers();
  if (isLegendOpen()) {
    if (!byHover) legendOpenedByHover = false;
    return;
  }
  legendOpenedByHover = byHover;
  positionFallbackLegendPopover();
  if (supportsNativePopover) {
    legendPopover.showPopover();
  } else {
    legendPopover.classList.add('is-open');
    if (legendTrigger) legendTrigger.setAttribute('aria-expanded', 'true');
  }
}

function closeLegendPopover({ restoreFocus = false } = {}) {
  clearLegendTimers();
  legendOpenedByHover = false;
  if (!legendPopover || !isLegendOpen()) return;
  if (supportsNativePopover) {
    legendPopover.hidePopover();
  } else {
    legendPopover.classList.remove('is-open');
    if (legendTrigger) legendTrigger.setAttribute('aria-expanded', 'false');
  }
  if (restoreFocus && legendTrigger) {
    legendTrigger.focus({ preventScroll: true });
  }
}

// Fallback for browsers where popover="hint" defaults to "manual"
if (supportsNativePopover && !supportsPopoverHint && legendPopover) legendPopover.popover = 'auto';

// Keep aria-expanded synced from the popover's toggle event (capturing, since toggle does not bubble)
if (supportsNativePopover && legendPopover && legendTrigger) {
  document.addEventListener(
    'toggle',
    (e) => {
      if (e.target !== legendPopover) return;
      const isOpen = e.newState === 'open';
      legendTrigger.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      if (isOpen) {
        positionFallbackLegendPopover();
      } else {
        legendOpenedByHover = false;
      }
    },
    true
  );
}

if (legendTrigger && legendPopover) {
  // Click / tap: pin if already opened via hover, toggle closed if already tapped/clicked open
  legendTrigger.addEventListener('click', (e) => {
    if (isLegendOpen()) {
      e.preventDefault();
      if (legendOpenedByHover) {
        clearLegendTimers();
        legendOpenedByHover = false;
      } else {
        closeLegendPopover();
      }
      return;
    }
    if (!supportsNativePopover) {
      e.preventDefault();
      openLegendPopover({ byHover: false });
    } else {
      legendOpenedByHover = false;
      positionFallbackLegendPopover();
    }
  });

  if (supportsNativeInterest) legendTrigger.addEventListener('pointerenter', (event) => { if (event.pointerType === 'mouse') legendOpenedByHover = true; });

  // Hover fallback for browsers without native interestfor support (keeps WCAG 1.4.13 hoverable bridge)
  if (!supportsNativeInterest) {
    const scheduleHoverClose = () => {
      if (!legendOpenedByHover) return;
      clearLegendTimers();
      legendCloseTimer = window.setTimeout(() => {
        if (legendOpenedByHover) closeLegendPopover();
      }, 180);
    };

    legendTrigger.addEventListener('pointerenter', (e) => {
      if (e.pointerType !== 'mouse') return;
      clearLegendTimers();
      if (!isLegendOpen()) {
        legendOpenTimer = window.setTimeout(() => {
          openLegendPopover({ byHover: true });
        }, 120);
      }
    });

    legendTrigger.addEventListener('pointerleave', (e) => {
      if (e.pointerType !== 'mouse') return;
      scheduleHoverClose();
    });

    legendPopover.addEventListener('pointerenter', (e) => {
      if (e.pointerType !== 'mouse') return;
      clearLegendTimers();
    });

    legendPopover.addEventListener('pointerleave', (e) => {
      if (e.pointerType !== 'mouse') return;
      scheduleHoverClose();
    });
  }

  // Light-dismiss fallback when native Popover API is unavailable
  if (!supportsNativePopover) {
    document.addEventListener('pointerdown', (e) => {
      if (!isLegendOpen()) return;
      if (legendPopover.contains(e.target) || legendTrigger.contains(e.target)) return;
      closeLegendPopover();
    });
  }
}

// =========================================================================
// CONTROLS & KEYBOARD NAVIGATION
// =========================================================================
backBtn.addEventListener('click', () => returnToCourts());
window.addEventListener('popstate', () => {
  if (history.state && history.state.view === 'booking') {
    if (bookingView.hidden || isClosing) showBookingView(history.state.courtId, { fromPopstate: true });
  } else if (!bookingView.hidden) returnToCourts({ fromPopstate: true });
});
scheduleScroll.addEventListener('scroll', () => { if (isDatePickerOpen() && !supportsNativePopover) positionFallbackPopover(); }, { passive: true });
bookingView.addEventListener('keydown', (event) => {
  if (event.key !== 'Tab') return;
  const focusable = Array.from(bookingView.querySelectorAll('button:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])')).filter((el) => el.tabIndex >= 0 && el.getClientRects().length && !el.closest('[hidden]'));
  if (!focusable.length) { event.preventDefault(); backBtn.focus(); return; }
  const first = focusable[0], last = focusable[focusable.length - 1];
  if (event.shiftKey && (document.activeElement === first || !bookingView.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
});

prevDayBtn.addEventListener('click', () => {
  const previous = addDays(activeDate, -7);
  selectActiveDate(previous < todayIso ? todayIso : previous);
});

nextDayBtn.addEventListener('click', () => {
  selectActiveDate(addDays(activeDate, 7));
});

todayBtn.addEventListener('click', () => {
  selectActiveDate(todayIso);
});

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (isLaunching && bookingView.hidden) { isLaunching = false; clearTransitionTimers(); resetFeltCurtain(); stage.dataset.state = 'courts'; stage.dataset.hoveredCourt = ''; zones.forEach((zone) => { zone.classList.remove('is-launching'); window.OSKCourtRally?.resetCourt(zone.dataset.courtId); }); return; }
  if (bookingView.hidden) return;
  if (isLegendOpen()) {
    e.preventDefault();
    closeLegendPopover({ restoreFocus: true });
    return;
  }
  if (isDatePickerOpen()) {
    e.preventDefault();
    if (calMode === 'months') {
      calMode = 'days';
      renderCalendar();
      focusCalendarDay(calFocusedDate);
    } else {
      closeDatePicker({ restoreFocus: true });
    }
    return;
  }
  returnToCourts();
});

// Optional direct-preview query param (?preview=booking&court=1&slot=14:00) for rapid design review
const params = new URLSearchParams(window.location.search);
if (params.get('preview') === 'booking') {
  const courtParam = params.get('court') || '1';
  const dateParam = params.get('date');
  if (dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
    const [year, month, day] = dateParam.split('-').map(Number);
    if (toIsoDate(new Date(year, month - 1, day)) === dateParam && dateParam >= todayIso) activeDate = dateParam;
  }
  showBookingView(courtParam);
  const slotParam = params.get('slot');
  if (slotParam) {
    const [hh, mm] = slotParam.split(':').map(Number);
    if (!Number.isNaN(hh) && !Number.isNaN(mm)) {
      const startMin = hh * 60 + mm;
      if (startMin % SLOT_MIN === 0 && !hasConflict(activeCourtId, startMin, SLOT_MIN)) {
        isSuggestion = false;
        selected = { courtId: activeCourtId, startMin, duration: SLOT_MIN };
        renderBookingPage();

      }
    }
  }
}

})();

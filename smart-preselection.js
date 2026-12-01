(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.calculateSmartPreselection = factory().calculateSmartPreselection;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const dateString = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const nextDate = (iso) => {
    const [year, month, day] = iso.split('-').map(Number);
    return dateString(new Date(year, month - 1, day + 1));
  };
  const roundUp = (minutes, interval) => Math.ceil(minutes / interval) * interval;

  // All dates and minutes are local to the booking calendar, not UTC timestamps.
  function calculateSmartPreselection({ date, courtId, now = new Date(), getOpeningHours, getBookings,
    duration = 60, minDuration = 30, interval = 30, buffer = 30, history = [], peakStart = 17 * 60, maxDays = 30 }) {
    if (!date || !courtId || !Number.isFinite(interval) || interval <= 0 || !Number.isFinite(minDuration) || minDuration <= 0 || !Number.isFinite(duration) || duration < minDuration) return null;
    const today = dateString(now);
    let day = date < today ? today : date;
    const historicalStarts = history.filter((item) => item.courtId === courtId && item.date <= today && Number.isFinite(item.startMin)).map((item) => item.startMin).sort((a, b) => a - b);
    const preferred = historicalStarts.length ? historicalStarts[Math.floor(historicalStarts.length / 2)] : peakStart;
    const alignedDuration = Math.floor(duration / interval) * interval;
    const alignedMinimum = Math.ceil(minDuration / interval) * interval;
    if (alignedDuration < alignedMinimum) return null;

    for (let count = 0; count < maxDays; count++, day = nextDate(day)) {
      const hours = getOpeningHours(day, courtId);
      if (!hours || !Number.isFinite(hours.open) || !Number.isFinite(hours.close) || hours.close <= hours.open) continue;
      const earliest = roundUp(Math.max(hours.open, day === today ? now.getHours() * 60 + now.getMinutes() + (now.getSeconds() || now.getMilliseconds() ? 1 : 0) + buffer : hours.open), interval);
      const bookings = (getBookings(day, courtId) || []).filter((item) => item.courtId === courtId && item.endMin > item.startMin).sort((a, b) => a.startMin - b.startMin);
      const find = (from, until = hours.close) => {
        let start = roundUp(Math.max(earliest, from), interval);
        while (start + alignedMinimum <= hours.close && start < until) {
          const overlap = bookings.find((item) => item.startMin <= start && item.endMin > start);
          if (overlap) { start = roundUp(overlap.endMin, interval); continue; }
          const next = bookings.find((item) => item.startMin > start);
          const end = Math.min(hours.close, next ? next.startMin : hours.close);
          const available = Math.floor((end - start) / interval) * interval;
          if (available >= alignedMinimum) return { date: day, courtId, startMin: start, duration: Math.min(alignedDuration, available) };
          if (!next) break;
          start = roundUp(next.endMin, interval);
        }
        return null;
      };
      // Today prioritises the next free slot. On the requested future day use a
      // typical time first, then fall back to earlier gaps. Later days open first.
      if (day !== today && day === date) {
        const preferredSlot = find(preferred);
        if (preferredSlot) return preferredSlot;
      }
      const slot = find(earliest);
      if (slot) return slot;
    }
    return null;
  }
  return { calculateSmartPreselection };
});

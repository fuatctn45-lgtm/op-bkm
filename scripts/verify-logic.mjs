import assert from 'node:assert/strict';
import test from 'node:test';

// Standalone verification tests for Bakım Takip (op-bkm) core business rules.
// Zero external dependencies — runs on Node 22+ via: node --test scripts/verify-logic.mjs

const EARLY_SHIFT_GRACE_MINUTES = 15;

function diffMinutes(start, end = new Date()) {
  if (!start) return 0;
  const ms = end.getTime() - start.getTime();
  return Math.max(0, Math.round(ms / 60000));
}

function meetsMinLogDuration(start, end, minMinutes) {
  if (minMinutes <= 0) return true;
  if (!start) return false;
  return end.getTime() - start.getTime() >= minMinutes * 60000;
}

function isGenelMachineName(machine) {
  return String(machine || '').toLocaleUpperCase('tr-TR').includes('GENEL');
}

function getShiftIdForDate(date) {
  const h = date.getHours();
  if (h < 8) return 'v1';
  if (h < 16) return 'v2';
  return 'v3';
}

function shouldExcludeEarlyShiftStart(evStartMs, evEndMs, shiftEndMs, isLive) {
  const graceMs = EARLY_SHIFT_GRACE_MINUTES * 60 * 1000;
  return (
    evStartMs !== null &&
    evStartMs >= shiftEndMs - graceMs &&
    evStartMs < shiftEndMs &&
    (isLive || (evEndMs !== null && evEndMs >= shiftEndMs))
  );
}

test('diffMinutes computes non-negative rounded minutes', () => {
  const t0 = new Date('2026-12-26T08:00:00Z');
  const t1 = new Date('2026-12-26T08:35:00Z');
  assert.equal(diffMinutes(t0, t1), 35);
  assert.equal(diffMinutes(t1, t0), 0);
  assert.equal(diffMinutes(null, t1), 0);
});

test('meetsMinLogDuration respects helper and primary thresholds', () => {
  const t0 = new Date('2026-12-26T08:00:00Z');
  const t1m = new Date('2026-12-26T08:01:00Z');
  const t2m = new Date('2026-12-26T08:02:00Z');

  // Primary threshold (0 min) always passes
  assert.equal(meetsMinLogDuration(null, t1m, 0), true);
  // Helper threshold (2 min)
  assert.equal(meetsMinLogDuration(t0, t1m, 2), false);
  assert.equal(meetsMinLogDuration(t0, t2m, 2), true);
  assert.equal(meetsMinLogDuration(null, t2m, 2), false);
});

test('isGenelMachineName detects Turkish uppercase GENEL', () => {
  assert.equal(isGenelMachineName('genel bakım'), true);
  assert.equal(isGenelMachineName('GENEL ARIZA'), true);
  assert.equal(isGenelMachineName('CNC-04'), false);
  assert.equal(isGenelMachineName(null), false);
});

test('getShiftIdForDate maps hours to v1, v2, v3 correctly', () => {
  assert.equal(getShiftIdForDate(new Date(2026, 11, 26, 0, 0)), 'v1');
  assert.equal(getShiftIdForDate(new Date(2026, 11, 26, 7, 59)), 'v1');
  assert.equal(getShiftIdForDate(new Date(2026, 11, 26, 8, 0)), 'v2');
  assert.equal(getShiftIdForDate(new Date(2026, 11, 26, 15, 59)), 'v2');
  assert.equal(getShiftIdForDate(new Date(2026, 11, 26, 16, 0)), 'v3');
  assert.equal(getShiftIdForDate(new Date(2026, 11, 26, 23, 59)), 'v3');
});

test('early shift grace rule excludes cross-shift start within 15 min of shift end', () => {
  const shiftEnd = new Date(2026, 11, 26, 8, 0, 0).getTime();
  const earlyStart = new Date(2026, 11, 26, 7, 55, 0).getTime();
  const normalStart = new Date(2026, 11, 26, 7, 30, 0).getTime();
  const endAfterShift = new Date(2026, 11, 26, 8, 30, 0).getTime();

  assert.equal(shouldExcludeEarlyShiftStart(earlyStart, endAfterShift, shiftEnd, false), true);
  assert.equal(shouldExcludeEarlyShiftStart(earlyStart, null, shiftEnd, true), true);
  assert.equal(shouldExcludeEarlyShiftStart(normalStart, endAfterShift, shiftEnd, false), false);
});

function needsMultiApproval(team) {
  const seen = new Set();
  for (const name of team || []) {
    const key = String(name || '').trim().toLocaleUpperCase('tr-TR');
    if (key) seen.add(key);
  }
  return seen.size >= 2;
}

test('multi-approval activates only when 2+ unique operators are assigned', () => {
  assert.equal(needsMultiApproval([]), false);
  assert.equal(needsMultiApproval(['Ahmet Yılmaz']), false);
  assert.equal(needsMultiApproval(['Ahmet Yılmaz', 'ahmet yılmaz']), false);
  assert.equal(needsMultiApproval(['Ahmet Yılmaz', 'Mehmet Demir']), true);
  assert.equal(needsMultiApproval(['Ahmet Yılmaz', 'Admin']), true);
});

function splitAtShiftBoundary(startMs, endMs, prevShiftStartMs, prevShiftEndMs, nextShiftEndMs, graceMs) {
  const prevEnd = Math.min(endMs, prevShiftEndMs);
  const prevStart = Math.max(startMs, prevShiftStartMs);
  const prevMins =
    startMs < prevShiftEndMs - graceMs && prevEnd > prevStart
      ? Math.max(1, Math.round((prevEnd - prevStart) / 60000))
      : 0;
  const nextStart = Math.max(startMs, prevShiftEndMs);
  const nextEnd = Math.min(endMs, nextShiftEndMs);
  const nextMins = nextEnd > nextStart ? Math.max(1, Math.round((nextEnd - nextStart) / 60000)) : 0;
  const isNextOvertime = startMs < prevShiftEndMs - graceMs && endMs > prevShiftEndMs;
  return { prevMins, nextMins, isNextOvertime };
}

test('shift-boundary auto split records normal minutes at 16:00 and counts overtime without closing fault', () => {
  const v2Start = new Date(2026, 11, 28, 8, 0, 0).getTime();
  const v2End = new Date(2026, 11, 28, 16, 0, 0).getTime();
  const v3End = new Date(2026, 11, 29, 0, 0, 0).getTime();
  const grace = 15 * 60 * 1000;

  // Engin Vardar (Ana Operatör): 12:31 -> 17:46
  const engin = splitAtShiftBoundary(
    new Date(2026, 11, 28, 12, 31, 0).getTime(),
    new Date(2026, 11, 28, 17, 46, 0).getTime(),
    v2Start,
    v2End,
    v3End,
    grace,
  );
  assert.deepEqual(engin, { prevMins: 209, nextMins: 106, isNextOvertime: true });

  // Helper (Yardımcı): 14:00 -> 17:00
  const helper = splitAtShiftBoundary(
    new Date(2026, 11, 28, 14, 0, 0).getTime(),
    new Date(2026, 11, 28, 17, 0, 0).getTime(),
    v2Start,
    v2End,
    v3End,
    grace,
  );
  assert.deepEqual(helper, { prevMins: 120, nextMins: 60, isNextOvertime: true });

  // Early start for incoming 3. Vardiya (15:55 -> 16:25): NOT split into 2. Vardiya, NOT overtime
  const early = splitAtShiftBoundary(
    new Date(2026, 11, 28, 15, 55, 0).getTime(),
    new Date(2026, 11, 28, 16, 25, 0).getTime(),
    v2Start,
    v2End,
    v3End,
    grace,
  );
  assert.equal(early.prevMins, 0);
  assert.equal(early.isNextOvertime, false);
});

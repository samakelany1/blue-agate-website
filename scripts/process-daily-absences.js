const admin = require('firebase-admin');

const serviceAccount = JSON.parse(
  process.env.FIREBASE_SERVICE_ACCOUNT_JSON
);

admin.initializeApp({
  credential: admin.credential.cert(serviceAccount)
});

const db = admin.firestore();
const TZ = 'Asia/Riyadh';
const MAX_DATES_PER_RUN = 30;

// ======================================
// DATE HELPERS
// ======================================

function keyForDate(date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date);

  const part = Object.fromEntries(parts.map(p => [p.type, p.value]));
  return `${part.year}-${part.month}-${part.day}`;
}

function dateFromKey(key) {
  return new Date(`${key}T00:00:00.000Z`);
}

function addDays(key, count = 1) {
  const date = dateFromKey(key);
  date.setUTCDate(date.getUTCDate() + count);
  return keyForDate(date);
}

function weekdayForKey(key) {
  return dateFromKey(key).getUTCDay();
}

function asDate(value) {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate();
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function dateKeyForTimestamp(value) {
  const date = asDate(value);
  return date ? keyForDate(date) : null;
}

// Subscription-month boundaries follow the activation date (e.g. 12th to 11th),
// not Gregorian calendar-month boundaries (1st to month-end).
function addMonthsToKey(key, count) {
  const [year, month, day] = key.split('-').map(Number);
  const first = new Date(Date.UTC(year, month - 1 + count, 1));
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(day, lastDay));
  return `${first.getUTCFullYear()}-${String(first.getUTCMonth() + 1).padStart(2, '0')}-${String(first.getUTCDate()).padStart(2, '0')}`;
}

function subscriptionCycleStartKey(startKey, targetKey) {
  if (!startKey || !targetKey || targetKey < startKey) return null;
  const [sy, sm] = startKey.split('-').map(Number);
  const [ty, tm] = targetKey.split('-').map(Number);
  let months = (ty - sy) * 12 + (tm - sm);
  if (addMonthsToKey(startKey, months) > targetKey) months--;
  return addMonthsToKey(startKey, Math.max(0, months));
}

// Firestore endDate is stored as the end of the day in Saudi Arabia (UTC+3).
function timestampAtKsaEndOfDay(key) {
  return admin.firestore.Timestamp.fromDate(
    new Date(`${key}T20:59:59.999Z`)
  );
}

function arrayHas(arr, key) {
  return Array.isArray(arr) && arr.includes(key);
}

function isClubClosed(calendar) {
  return calendar.closed === true || calendar.type === 'closed';
}

// Approved pause ranges are treated as approved medical/excused leave.
function isApprovedPause(member, key) {
  const ranges = Array.isArray(member.attendancePauseRanges)
    ? member.attendancePauseRanges
    : [];

  return ranges.some(range =>
    range &&
    range.approved === true &&
    typeof range.startDate === 'string' &&
    typeof range.endDate === 'string' &&
    range.startDate <= key &&
    key <= range.endDate
  );
}

// These dates are excluded from absence calculation without extending membership.
function isExcluded(member, key) {
  return arrayHas(member.excludedAbsenceDates, key) ||
    arrayHas(member.attendancePauseDates, key);
}

function numericBalance(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, n) : fallback;
}

// ======================================
// PROCESS DAILY ABSENCES
// ======================================

async function processDailyAbsences() {
  const todayKey = keyForDate(new Date());
  const yesterdayKey = addDays(todayKey, -1);
  const membersSnap = await db.collection('members').get();
  let processedMembers = 0, processedDates = 0, skippedMembers = 0, errors = 0;

  for (const memberDoc of membersSnap.docs) {
    try {
      const memberRef = memberDoc.ref;
      // Firestore transactions support document reads, not Query reads. Load absence
      // requests before the transaction and index them by date for this processing run.
      const absenceRequestsSnapshot = await memberRef.collection('absenceRequests').get();
      const absenceRequestsByDate = new Map();
      for (const requestDoc of absenceRequestsSnapshot.docs) {
        const requestData = requestDoc.data();
        if (!requestData.dateKey) continue;
        if (!absenceRequestsByDate.has(requestData.dateKey)) absenceRequestsByDate.set(requestData.dateKey, []);
        absenceRequestsByDate.get(requestData.dateKey).push(requestData);
      }
      const result = await db.runTransaction(async tx => {
        const freshSnap = await tx.get(memberRef);
        if (!freshSnap.exists) return null;
        const member = freshSnap.data();
        if (member.active === false || member.membershipActive === false || member.archived === true) return null;

        const startKey = dateKeyForTimestamp(member.startDate);
        let endKey = dateKeyForTimestamp(member.endDate);
        if (!startKey || !endKey) return null;
        const last = typeof member.attendanceLastProcessedDate === 'string' ? member.attendanceLastProcessedDate : null;
        if (!last) return null;
        if (last >= yesterdayKey) return null;

        let attendanceRemaining = numericBalance(member.attendanceDaysRemaining, 30);
        let graceRemaining = numericBalance(member.graceAbsenceDaysRemaining, 7);
        let extraGraceRemaining = numericBalance(member.graceAbsenceExtraDaysRemaining, 0);
        let graceCycleStartKey = typeof member.graceAbsenceCycleStartDate === 'string'
          ? member.graceAbsenceCycleStartDate
          : (subscriptionCycleStartKey(startKey, last) || startKey);
        let cursor = addDays(last, 1);
        const dates = [];
        while (cursor <= yesterdayKey && dates.length < MAX_DATES_PER_RUN) {
          dates.push(cursor); cursor = addDays(cursor, 1);
        }
        if (!dates.length) return null;

        const calendarSnaps = [];
        for (const key of dates) {
          calendarSnaps.push(await tx.get(db.collection('clubCalendar').doc(key)));
        }
        // Re-read request documents inside the transaction. This prevents a race
        // with the admin approval screen and makes balanceApplied a true idempotency guard.
        const freshRequestsByDate = new Map();
        const requestReads = [];
        for (const key of dates) {
          for (const requestDoc of (absenceRequestsByDate.get(key) || [])) {
            requestReads.push({ key, doc: requestDoc, promise: tx.get(requestDoc.ref) });
          }
        }
        const requestReadResults = await Promise.all(requestReads.map(item => item.promise));
        requestReadResults.forEach((snap, index) => {
          const item = requestReads[index];
          if (!snap.exists) return;
          if (!freshRequestsByDate.has(item.key)) freshRequestsByDate.set(item.key, []);
          freshRequestsByDate.get(item.key).push({ id: item.doc.id, ref: item.doc.ref, ...snap.data() });
        });

        let lastProcessed = last;
        let closedCompensationDays = 0;
        let absenceCompensationDays = 0;
        let approvedLeaveDays = 0;
        let ordinaryGraceDays = 0; // kept in logs for compatibility; ordinary days no longer consume grace
        let ordinaryMembershipDays = 0;
        let processed = 0;

        for (let i = 0; i < dates.length; i++) {
          const key = dates[i];
          if (key < startKey) { lastProcessed = key; processed++; continue; }
          if (key > endKey) break;
          const dateRequests = freshRequestsByDate.get(key) || [];
          const pendingLeave = dateRequests.some(request => (request.status || 'pending') === 'pending');
          // Do not advance past a pending request: administration must decide first.
          // This prevents a pending day from being charged as an ordinary subscription day.
          if (pendingLeave) break;

          const dateCycleStart = subscriptionCycleStartKey(startKey, key);
          if (dateCycleStart && dateCycleStart !== graceCycleStartKey) {
            graceRemaining = 7;
            graceCycleStartKey = dateCycleStart;
          }
          const calendar = calendarSnaps[i].exists ? calendarSnaps[i].data() : {};
          const approvedRequest = dateRequests.find(request => request.status === 'approved');
          const approvedLeave = !!approvedRequest;
          const approvedLeaveAlreadyApplied = !!(approvedRequest && approvedRequest.balanceApplied === true);
          const isFriday = weekdayForKey(key) === 5;

          // Fridays are the club's normal weekly closure; no compensation is added.
          if (isFriday) {
            lastProcessed = key; processed++; continue;
          }

          // A recorded club-wide closure extends the membership end date by one calendar day.
          if (isClubClosed(calendar)) {
            // Some future closure dates are compensated immediately by the admin panel.
            // Skip those dates here so the scheduled processor cannot extend twice.
            if (!arrayHas(member.compensatedClosureDates, key)) {
              const beforeEndKey = endKey;
              endKey = addDays(endKey, 1);
              closedCompensationDays++;
              const adjustmentRef = memberRef.collection('subscriptionAdjustments').doc(`closure_${key}`);
              tx.set(adjustmentRef, {
                type: 'closure',
                days: 1,
                reason: calendar.reason || calendar.closureType || 'إغلاق النادي',
                closureType: calendar.closureType || 'other',
                closureDate: key,
                beforeEndDate: beforeEndKey,
                afterEndDate: endKey,
                createdAt: admin.firestore.FieldValue.serverTimestamp(),
                createdBy: calendar.closureCreatedBy || 'system',
                visibleToMember: true
              }, { merge: true });
            }
            lastProcessed = key; processed++; continue;
          }

          if (isExcluded(member, key) || isApprovedPause(member, key)) {
            lastProcessed = key; processed++; continue;
          }

          if (approvedLeave) {
            // An approved request protects the subscription day only when an allowance day exists.
            // Already-applied requests must never be charged a second time.
            if (!approvedLeaveAlreadyApplied) {
              let membershipDayCharged = false;
              let baseAbsenceDaysUsed = 0;
              let extraAbsenceDaysUsed = 0;
              if (graceRemaining > 0) {
                graceRemaining--;
                baseAbsenceDaysUsed = 1;
              } else if (extraGraceRemaining > 0) {
                extraGraceRemaining--;
                extraAbsenceDaysUsed = 1;
              } else {
                attendanceRemaining = Math.max(0, attendanceRemaining - 1);
                ordinaryMembershipDays++;
                membershipDayCharged = true;
              }
              const requestDoc = dateRequests.find(request => request.status === 'approved');
              if (requestDoc) {
                if (!membershipDayCharged) {
                  const beforeEndKey = endKey;
                  endKey = addDays(endKey, 1);
                  absenceCompensationDays++;
                  const adjustmentRef = memberRef.collection('subscriptionAdjustments').doc(`absence_${key}`);
                  tx.set(adjustmentRef, {
                    type: 'absence', days: 1, dateKey: key,
                    reason: 'تعويض يوم غياب معتمد من رصيد الغياب',
                    beforeEndDate: beforeEndKey, afterEndDate: endKey,
                    requestId: requestDoc.id, visibleToMember: true,
                    createdAt: admin.firestore.FieldValue.serverTimestamp(), createdBy: 'system'
                  }, { merge: true });
                }
                tx.update(requestDoc.ref, {
                  balanceApplied: true,
                  balanceAppliedAt: admin.firestore.FieldValue.serverTimestamp(),
                  membershipDayCharged,
                  baseAbsenceDaysUsed,
                  extraAbsenceDaysUsed
                });
              }
            }
            approvedLeaveDays++;
          } else {
            // No approved leave request: every scheduled day consumes one subscription day,
            // regardless of actual attendance. The 7-day allowance is reserved for approved requests.
            attendanceRemaining = Math.max(0, attendanceRemaining - 1);
            ordinaryMembershipDays++;
          }

          lastProcessed = key; processed++;
        }

        if (!processed) return null;
        const update = {
          attendanceDaysRemaining: attendanceRemaining,
          graceAbsenceDaysRemaining: graceRemaining,
          graceAbsenceCycleStartDate: graceCycleStartKey,
          absenceAllowanceDays: 7,
          absenceAllowanceDaysRemaining: graceRemaining,
          graceAbsenceDaysConsumed: Math.max(0, 7 - graceRemaining),
          graceAbsenceExtraDaysRemaining: extraGraceRemaining,
          attendanceLastProcessedDate: lastProcessed,
          attendanceAbsenceProcessedAt: admin.firestore.FieldValue.serverTimestamp(),
          attendancePlanVersion: 2
        };
        if (closedCompensationDays > 0 || absenceCompensationDays > 0) {
          update.endDate = timestampAtKsaEndOfDay(endKey);
          update.compensatedClosureDates = admin.firestore.FieldValue.arrayUnion(...dates.filter(key => {
            const cal = calendarSnaps[dates.indexOf(key)];
            return cal && cal.exists && isClubClosed(cal.data()) && !arrayHas(member.compensatedClosureDates, key);
          }));
          update.subscriptionExtensionDaysTotal = admin.firestore.FieldValue.increment(closedCompensationDays + absenceCompensationDays);
        }
        tx.set(memberRef, update, { merge: true });
        return { datesProcessed: processed, attendanceDaysRemaining: attendanceRemaining,
          graceAbsenceDaysRemaining: graceRemaining, graceAbsenceExtraDaysRemaining: extraGraceRemaining, approvedLeaveDays, ordinaryGraceDays,
          ordinaryMembershipDays, closedCompensationDays, absenceCompensationDays, endDateKey: endKey };
      });

      if (result) {
        processedMembers++; processedDates += result.datesProcessed;
        console.log('Member processed:', memberDoc.id, result);
      } else skippedMembers++;
    } catch (error) {
      errors++; console.error('Failed to process member:', memberDoc.id, error);
    }
  }

  console.log('Daily absence run completed', { yesterdayKey, processedMembers, processedDates, skippedMembers, errors });
  if (errors > 0) throw new Error(`Processing finished with ${errors} member error(s).`);
}

// ======================================
// RUN
// ======================================

processDailyAbsences()
  .then(() => {
    console.log('Daily absence processing finished.');
    process.exit(0);
  })
  .catch(error => {
    console.error('Daily absence processing failed:', error);
    process.exit(1);
  });

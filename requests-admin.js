// Blue Agate - Admin review for absence requests only
(function () {
  let allRequests = [];
  let activeFilter = "pending";
  const el = id => document.getElementById(id);

  function escapeHtml(value) {
    return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
  }
  function dateLabel(key) {
    if (!key) return "—";
    const [y, m, d] = key.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString("ar-SA", { year: "numeric", month: "long", day: "numeric" });
  }
  function statusLabel(status) {
    return ({ pending: "قيد المراجعة", approved: "مقبول", rejected: "مرفوض" })[status] || "غير معروف";
  }
  function ksaDateKey(value) {
    if (!value) return null;
    const date = typeof value.toDate === "function" ? value.toDate() : new Date(value);
    if (Number.isNaN(date.getTime())) return null;
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
    const values = Object.fromEntries(parts.map(p => [p.type, p.value]));
    return `${values.year}-${values.month}-${values.day}`;
  }
  function addMonthsToKey(key, count) {
    const [year, month, day] = key.split("-").map(Number);
    const first = new Date(Date.UTC(year, month - 1 + count, 1));
    const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
    first.setUTCDate(Math.min(day, lastDay));
    return `${first.getUTCFullYear()}-${String(first.getUTCMonth() + 1).padStart(2, "0")}-${String(first.getUTCDate()).padStart(2, "0")}`;
  }
  function addDaysToKey(key, count = 1) {
    const date = new Date(`${key}T00:00:00.000Z`);
    date.setUTCDate(date.getUTCDate() + count);
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
  }
  function timestampAtKsaEndOfDay(key) {
    return firebase.firestore.Timestamp.fromDate(new Date(`${key}T20:59:59.999Z`));
  }
  function cycleStartForDate(startKey, targetKey) {
    if (!startKey || !targetKey || targetKey < startKey) return null;
    const [sy, sm] = startKey.split("-").map(Number), [ty, tm] = targetKey.split("-").map(Number);
    let months = (ty - sy) * 12 + (tm - sm);
    if (addMonthsToKey(startKey, months) > targetKey) months--;
    return addMonthsToKey(startKey, Math.max(0, months));
  }
  function showMessage(message, type = "info") {
    const box = el("admin-requests-message");
    if (!box) return;
    box.textContent = message;
    box.className = `admin-message ${type}`;
    box.hidden = false;
  }
  async function isAdmin(user) {
    if (!user) return false;
    const snap = await firebase.firestore().collection("admins").doc(user.uid).get();
    return snap.exists && snap.data().role === "admin";
  }
  async function loadRequests() {
    const list = el("admin-requests-list");
    if (!list) return;
    list.innerHTML = '<div class="empty-state">جاري تحميل الطلبات...</div>';
    try {
      const db = firebase.firestore();
      const membersSnap = await db.collection("members").get();
      const tasks = [];
      for (const memberDoc of membersSnap.docs) {
        const snap = await memberDoc.ref.collection("absenceRequests").get();
        snap.forEach(doc => tasks.push({
          id: doc.id,
          uid: memberDoc.id,
          memberName: memberDoc.data().name || doc.data().memberName || "عضوة",
          requestType: "absence",
          ref: doc.ref,
          ...doc.data()
        }));
      }
      tasks.sort((a, b) => {
        const at = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
        const bt = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
        return bt - at;
      });
      allRequests = tasks;
      renderRequests();
    } catch (error) {
      console.error("Load admin absence requests error:", error);
      list.innerHTML = '<div class="empty-state error-state">تعذر تحميل الطلبات. تأكدي من صلاحيات Firestore.</div>';
    }
  }
  function renderRequests() {
    const list = el("admin-requests-list");
    if (!list) return;
    const filtered = activeFilter === "pending"
      ? allRequests.filter(r => (r.status || "pending") === "pending") : allRequests;
    if (!filtered.length) {
      list.innerHTML = '<div class="empty-state">لا توجد طلبات في هذا التصنيف.</div>';
      return;
    }
    list.innerHTML = filtered.map(r => {
      const actions = (r.status || "pending") === "pending"
        ? `<div class="admin-request-actions">
             <button class="approve-request-btn" type="button" data-review="${escapeHtml(r.id)}">موافقة</button>
             <button class="reject-request-btn" type="button" data-review="${escapeHtml(r.id)}">رفض</button>
           </div>
           <label class="request-note-label">تعليق الإدارة (اختياري)</label>
           <input class="request-review-input" data-note="${escapeHtml(r.id)}" maxlength="300" placeholder="اكتبي تعليقًا للمشتركة إن رغبتِ">`
        : `<span class="request-status status-${escapeHtml(r.status)}">${statusLabel(r.status)}</span>
           ${r.reviewNote ? `<p class="request-review-note">الملاحظة: ${escapeHtml(r.reviewNote)}</p>` : ""}`;
      return `<article class="admin-request-item">
        <div class="admin-request-top">
          <div><strong>طلب غياب</strong><span class="admin-request-member">${escapeHtml(r.memberName)} • ${escapeHtml(r.uid)}</span></div>
          <span class="request-status status-${escapeHtml(r.status || "pending")}">${statusLabel(r.status || "pending")}</span>
        </div>
        <p class="request-date">${dateLabel(r.dateKey)}</p>
        <p class="admin-request-reason">${escapeHtml(r.reason || "")}</p>
        ${actions}
      </article>`;
    }).join("");
    list.querySelectorAll("[data-review]").forEach(btn => {
      btn.addEventListener("click", () => reviewRequest(btn.dataset.review,
        btn.classList.contains("approve-request-btn") ? "approved" : "rejected"));
    });
  }
  async function reviewRequest(id, status) {
    const request = allRequests.find(r => r.id === id);
    if (!request) return;
    const noteInput = document.querySelector(`[data-note="${CSS.escape(id)}"]`);
    const reviewNote = noteInput ? noteInput.value.trim() : "";
    const user = firebase.auth().currentUser;
    if (!(await isAdmin(user))) {
      showMessage("ليس لديكِ صلاحية مراجعة الطلبات.", "error");
      return;
    }
    try {
      const snap = await request.ref.get();
      if (!snap.exists || (snap.data().status || "pending") !== "pending") {
        showMessage("تمت مراجعة هذا الطلب مسبقًا.", "error");
        await loadRequests();
        return;
      }
      const db = firebase.firestore();
      const memberRef = db.collection("members").doc(request.uid);
      await db.runTransaction(async tx => {
        const pushRef = db.collection("pushQueue").doc(`absence-review-${request.uid}-${id}`);
        const [freshRequest, memberSnap, pushSnap] = await Promise.all([
          tx.get(request.ref), tx.get(memberRef), tx.get(pushRef)
        ]);
        if (!freshRequest.exists || (freshRequest.data().status || "pending") !== "pending") {
          throw new Error("REQUEST_ALREADY_REVIEWED");
        }
        const requestData = freshRequest.data();
        const update = {
          status,
          reviewNote,
          reviewedAt: firebase.firestore.FieldValue.serverTimestamp(),
          reviewedBy: user.uid
        };
        const todayParts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
        const todayValues = Object.fromEntries(todayParts.map(p => [p.type, p.value]));
        const todayKey = `${todayValues.year}-${todayValues.month}-${todayValues.day}`;
        if (status === "approved" && memberSnap.exists) {
          const member = memberSnap.data();
          if (member.archived === true) throw new Error("MEMBER_ARCHIVED");
          if (typeof member.attendanceLastProcessedDate === "string" && requestData.dateKey <= member.attendanceLastProcessedDate) {
            throw new Error("ABSENCE_DATE_ALREADY_PROCESSED");
          }
          const requestDate = new Date(`${requestData.dateKey}T00:00:00.000Z`);
          if (requestDate.getUTCDay() === 5) throw new Error("FRIDAY_CLOSED");
          const calendarRef = db.collection("clubCalendar").doc(requestData.dateKey);
          const calendarSnap = await tx.get(calendarRef);
          const absenceAdjustmentRef = memberRef.collection("subscriptionAdjustments").doc(`absence_${requestData.dateKey}`);
          const absenceAdjustmentSnap = await tx.get(absenceAdjustmentRef);
          if (absenceAdjustmentSnap.exists) throw new Error("ABSENCE_ADJUSTMENT_EXISTS");
          const calendar = calendarSnap.exists ? calendarSnap.data() : {};
          if (calendar.closed === true || calendar.type === "closed") throw new Error("CLUB_CLOSED");
          const startKey = ksaDateKey(member.startDate);
          const cycleStart = startKey ? cycleStartForDate(startKey, requestData.dateKey) : null;
          if (!cycleStart) throw new Error("DATE_OUTSIDE_SUBSCRIPTION");
          const storedCycle = typeof member.graceAbsenceCycleStartDate === "string" ? member.graceAbsenceCycleStartDate : cycleStart;
          let baseRemaining = storedCycle === cycleStart ? Math.max(0, Number(member.graceAbsenceDaysRemaining ?? member.absenceAllowanceDaysRemaining ?? 7)) : 7;
          let extraRemaining = Math.max(0, Number(member.graceAbsenceExtraDaysRemaining || 0));
          let membershipDayCharged = false;
          let baseAbsenceDaysUsed = 0;
          let extraAbsenceDaysUsed = 0;
          if (baseRemaining > 0) { baseRemaining--; baseAbsenceDaysUsed = 1; }
          else if (extraRemaining > 0) { extraRemaining--; extraAbsenceDaysUsed = 1; }
          else { membershipDayCharged = true; }
          const memberUpdate = {
            graceAbsenceDaysRemaining: baseRemaining,
            absenceAllowanceDaysRemaining: baseRemaining,
            graceAbsenceCycleStartDate: cycleStart,
            graceAbsenceDaysConsumed: Math.max(0, 7 - baseRemaining),
            graceAbsenceExtraDaysRemaining: extraRemaining
          };
          if (membershipDayCharged) {
            memberUpdate.attendanceDaysRemaining = Math.max(0, Number(member.attendanceDaysRemaining ?? 30) - 1);
          } else {
            // A day paid from the absence allowance is a compensated day:
            // move the membership end date forward so the member keeps the full term.
            const beforeEndKey = ksaDateKey(member.endDate);
            if (!beforeEndKey) throw new Error("INVALID_MEMBERSHIP_END_DATE");
            const afterEndKey = addDaysToKey(beforeEndKey, 1);
            memberUpdate.endDate = timestampAtKsaEndOfDay(afterEndKey);
            memberUpdate.subscriptionExtensionDaysTotal = firebase.firestore.FieldValue.increment(1);
            memberUpdate.subscriptionLastAdjustmentAt = firebase.firestore.FieldValue.serverTimestamp();
            if (!absenceAdjustmentSnap.exists) {
              tx.set(absenceAdjustmentRef, {
                type: "absence", days: 1, dateKey: requestData.dateKey,
                reason: "تعويض يوم غياب معتمد من رصيد الغياب",
                beforeEndDate: beforeEndKey, afterEndDate: afterEndKey,
                requestId: request.ref.id, visibleToMember: true,
                createdAt: firebase.firestore.FieldValue.serverTimestamp(), createdBy: user.uid
              });
            }
          }
          tx.update(memberRef, memberUpdate);
          update.balanceApplied = true;
          update.balanceAppliedAt = firebase.firestore.FieldValue.serverTimestamp();
          update.membershipDayCharged = membershipDayCharged;
          update.baseAbsenceDaysUsed = baseAbsenceDaysUsed;
          update.extraAbsenceDaysUsed = extraAbsenceDaysUsed;
        }
        tx.update(request.ref, update);

        // Queue the decision notification in the same transaction as the review.
        // This prevents a notification from being queued unless the decision is saved,
        // and the deterministic document ID prevents duplicate notifications.
        if (!pushSnap.exists) {
          const decisionTitle = status === "approved" ? "تمت الموافقة على طلب غيابك" : "تم رفض طلب غيابك";
          const dateText = dateLabel(requestData.dateKey);
          const decisionText = status === "approved" ? "تمت الموافقة على طلب غيابك" : "نعتذر، تم رفض طلب غيابك";
          const notificationBody = `${decisionText} بتاريخ ${dateText}.${reviewNote ? ` تعليق الإدارة: ${reviewNote}` : ""}`;
          tx.set(pushRef, {
            title: decisionTitle,
            body: notificationBody,
            uids: [request.uid],
            status: "pending",
            createdAt: firebase.firestore.FieldValue.serverTimestamp()
          });
        }
      });
      showMessage(status === "approved" ? "تمت الموافقة وإضافة إشعار للمشتركة. إذا توفر رصيد تعويضي، خُصم منه اليوم ومُدد تاريخ نهاية الاشتراك يومًا واحدًا. وإذا نفد الرصيد، يُحتسب اليوم من مدة الاشتراك." : "تم رفض الطلب وإضافة إشعار للمشتركة.", "success");
      await loadRequests();
    } catch (error) {
      console.error("Review absence request error:", error);
      const message = ({
        ABSENCE_DATE_ALREADY_PROCESSED: "هذا التاريخ تمت معالجته بالفعل ولا يمكن تعديله بأمان.",
        MEMBER_ARCHIVED: "لا يمكن اعتماد طلب لحساب مؤرشف.",
        FRIDAY_CLOSED: "الجمعة إجازة أسبوعية ولا يُخصم عنها غياب.",
        CLUB_CLOSED: "النادي مغلق في هذا التاريخ ولا يُخصم عنه غياب.",
        DATE_OUTSIDE_SUBSCRIPTION: "تاريخ الطلب خارج مدة الاشتراك.",
        INVALID_MEMBERSHIP_END_DATE: "تاريخ نهاية الاشتراك غير صالح؛ راجعي بيانات العضوية قبل اعتماد الطلب.",
        ABSENCE_ADJUSTMENT_EXISTS: "يوجد سجل تعويض سابق لهذا التاريخ؛ أوقفت الموافقة لمنع إضافة يوم مرتين، وتحتاج الحالة لمراجعة الإدارة."
      })[error.message] || "تعذرت مراجعة الطلب. تحققي من قواعد Firestore ثم حاولي مجددًا.";
      showMessage(message, "error");
    }
  }
  function init() {
    if (!el("admin-requests-list")) return;
    const refresh = el("refresh-admin-requests");
    if (refresh) refresh.addEventListener("click", loadRequests);
    document.querySelectorAll("[data-request-filter]").forEach(btn => {
      btn.addEventListener("click", () => {
        activeFilter = btn.dataset.requestFilter;
        document.querySelectorAll("[data-request-filter]").forEach(b => b.classList.toggle("active", b === btn));
        renderRequests();
      });
    });
    firebase.auth().onAuthStateChanged(async user => { if (await isAdmin(user)) loadRequests(); });
  }
  document.addEventListener("DOMContentLoaded", init);
})();

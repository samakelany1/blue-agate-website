// Blue Agate - Admin Dashboard
// صلاحية الإدارة يتم التحقق منها من Firestore: admins/{UID} مع role = "admin".

let allMembers = [];
let currentEditingUid = null;
let allTrainers = [];

function adminMessage(message, type = "info") {
  const box = document.getElementById("admin-login-message");
  if (!box) return;
  box.textContent = message;
  box.className = `admin-message ${type}`;
  box.hidden = false;
}

function editorMessage(message, type = "info") {
  const box = document.getElementById("editor-message");
  if (!box) return;
  box.textContent = message;
  box.className = `admin-message ${type}`;
  box.hidden = false;
}

function addMemberMessage(message, type = "info") {
  const box = document.getElementById("add-member-message");
  if (!box) return;
  box.textContent = message;
  box.className = `admin-message ${type}`;
  box.hidden = false;
}

function toDateObject(value) {
  if (!value) return null;
  if (typeof value.toDate === "function") return value.toDate();
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatDate(value) {
  const d = toDateObject(value);
  if (!d) return "غير مضاف";
  return d.toLocaleDateString("ar-SA", { year: "numeric", month: "long", day: "numeric" });
}

function dateKeyToArabic(key) {
  const d = new Date(`${key}T00:00:00`);
  if (Number.isNaN(d.getTime())) return key;
  return d.toLocaleDateString("ar-SA", { weekday: "short", day: "numeric", month: "short" });
}

function subscriptionState(endDateValue) {
  const end = toDateObject(endDateValue);
  if (!end) return "unknown";
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  end.setHours(23, 59, 59, 999);
  return end < today ? "expired" : "active";
}

async function isCurrentUserAdmin(user) {
  if (!user) return false;
  const doc = await firebase.firestore().collection("admins").doc(user.uid).get();
  return doc.exists && doc.data().role === "admin";
}

function localDateToTimestamp(dateString, endOfDay = false) {
  return firebase.firestore.Timestamp.fromDate(new Date(`${dateString}T${endOfDay ? "23:59:59" : "00:00:00"}`));
}

function dateToInputDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function previousDateKey(dateString) {
  const d = new Date(`${dateString}T00:00:00`);
  if (Number.isNaN(d.getTime())) return null;
  d.setDate(d.getDate() - 1);
  return dateToInputDate(d);
}

function todayInputDate() {
  return dateToInputDate(new Date());
}

function addCalendarMonths(date, months) {
  const result = new Date(date.getTime());
  const originalDay = result.getDate();
  result.setDate(1);
  result.setMonth(result.getMonth() + months);
  const lastDay = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
  result.setDate(Math.min(originalDay, lastDay));
  return result;
}

function subscriptionMonths(type) {
  const durations = { "شهر": 1, "شهرين": 2, "3 شهور": 3, "4 شهور": 4 };
  return durations[type] || 0;
}

function calculateEndDate(startString, type) {
  const start = new Date(`${startString}T00:00:00`);
  if (Number.isNaN(start.getTime())) return "";

  const months = subscriptionMonths(type);
  if (!months) return "";

  const end = addCalendarMonths(start, months);
  end.setDate(end.getDate() - 1);
  return dateToInputDate(end);
}

function nextRenewalStart(member) {
  const end = toDateObject(member.endDate);
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  if (end) {
    end.setHours(0, 0, 0, 0);
    if (end >= today) {
      end.setDate(end.getDate() + 1);
      return end;
    }
  }
  return today;
}

async function loadMembers() {
  const list = document.getElementById("members-list");
  list.innerHTML = '<div class="empty-state">جاري تحميل المشتركات...</div>';

  try {
    const snapshot = await firebase.firestore().collection("members").orderBy("name").get();
    allMembers = [];
    snapshot.forEach(doc => allMembers.push({ uid: doc.id, ...doc.data() }));
    updateStats();
    renderMembers();
  } catch (error) {
    console.error(error);
    list.innerHTML = '<div class="empty-state error-state">تعذر تحميل المشتركات. تأكدي من نشر قواعد Firestore الجديدة.</div>';
  }
}

function updateStats() {
  const active = allMembers.filter(m => subscriptionState(m.endDate) === "active").length;
  const expired = allMembers.filter(m => subscriptionState(m.endDate) === "expired").length;
  document.getElementById("members-count").textContent = allMembers.length;
  document.getElementById("active-count").textContent = active;
  document.getElementById("expired-count").textContent = expired;
}

function renderMembers() {
  const list = document.getElementById("members-list");
  const term = document.getElementById("member-search").value.trim().toLowerCase();
  const filtered = allMembers.filter(member => {
    const text = [member.name, member.email, member.phone, member.membershipType].filter(Boolean).join(" ").toLowerCase();
    return text.includes(term);
  });

  if (!filtered.length) {
    list.innerHTML = '<div class="empty-state">لا توجد عضوات مطابقة للبحث.</div>';
    return;
  }

  list.innerHTML = filtered.map(member => {
    const state = subscriptionState(member.endDate);
    const stateText = state === "active" ? "نشط" : state === "expired" ? "منتهي" : "غير مكتمل";
    const stateClass = state === "active" ? "active" : state === "expired" ? "expired" : "unknown";
    return `<button class="member-row" type="button" data-uid="${escapeHtml(member.uid)}">
      <div class="member-main"><strong>${escapeHtml(member.name || "بدون اسم")}</strong><span>${escapeHtml(member.email || member.phone || "بدون بيانات تواصل")}</span></div>
      <div class="member-meta"><span class="status-pill ${stateClass}">${stateText}</span><span>${escapeHtml(member.membershipType || "نوع الاشتراك غير مضاف")}</span></div>
    </button>`;
  }).join("");

  list.querySelectorAll(".member-row").forEach(row => row.addEventListener("click", () => openMemberEditor(row.dataset.uid)));
}

function escapeHtml(value) {
  return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
}

async function openMemberEditor(uid) {
  const member = allMembers.find(m => m.uid === uid);
  if (!member) return;
  currentEditingUid = uid;
  document.getElementById("add-member").hidden = true;
  document.getElementById("member-editor").hidden = false;
  document.getElementById("editing-member-id").textContent = `UID: ${uid}`;
  document.getElementById("edit-uid").value = uid;
  document.getElementById("edit-name").value = member.name || "";
  document.getElementById("edit-email").value = member.email || "";
  document.getElementById("edit-phone").value = member.phone || "";
  document.getElementById("edit-membership").value = member.membershipType || "";
  document.getElementById("edit-start").value = firestoreDateToInput(member.startDate);
  document.getElementById("edit-end").value = firestoreDateToInput(member.endDate);
  editorMessage("", "info");
  document.getElementById("editor-message").hidden = true;
  await loadMemberAttendance(uid);
  document.getElementById("member-editor").scrollIntoView({ behavior: "smooth", block: "start" });
}

function firestoreDateToInput(value) {
  const d = toDateObject(value);
  if (!d) return "";
  return dateToInputDate(d);
}

async function saveMember(event) {
  event.preventDefault();
  if (!currentEditingUid) return;
  const button = event.submitter;
  if (button) button.disabled = true;
  try {
    const data = {
      name: document.getElementById("edit-name").value.trim(),
      email: document.getElementById("edit-email").value.trim(),
      phone: document.getElementById("edit-phone").value.trim(),
      membershipType: document.getElementById("edit-membership").value
    };
    const months = subscriptionMonths(data.membershipType);
    data.subscriptionMonths = months || null;
    data.absenceAllowanceDays = months ? months * 7 : 0;

    const start = document.getElementById("edit-start").value;
    const end = document.getElementById("edit-end").value;
    const existingMember = allMembers.find(m => m.uid === currentEditingUid);
    const subscriptionChanged = !existingMember ||
      data.membershipType !== (existingMember.membershipType || "") ||
      start !== firestoreDateToInput(existingMember.startDate) ||
      end !== firestoreDateToInput(existingMember.endDate);

    data.startDate = start ? localDateToTimestamp(start) : null;
    data.endDate = end ? localDateToTimestamp(end, true) : null;

    if (subscriptionChanged) {
      data.absenceAllowanceDaysRemaining = data.absenceAllowanceDays;
      data.attendanceLastProcessedDate = start ? previousDateKey(start) : null;
    }

    await firebase.firestore().collection("members").doc(currentEditingUid).set(data, { merge: true });
    editorMessage("تم حفظ بيانات العضوة بنجاح ✓", "success");
    await loadMembers();
  } catch (error) {
    console.error(error);
    editorMessage("تعذر حفظ البيانات. تأكدي من قواعد Firestore.", "error");
  } finally {
    if (button) button.disabled = false;
  }
}

function openAddMember() {
  currentEditingUid = null;
  document.getElementById("member-editor").hidden = true;
  document.getElementById("add-member").hidden = false;
  document.getElementById("add-member-form").reset();
  document.getElementById("new-start").value = todayInputDate();
  document.getElementById("new-end").value = "";
  addMemberMessage("", "info");
  document.getElementById("add-member-message").hidden = true;
  document.getElementById("add-member").scrollIntoView({ behavior: "smooth", block: "start" });
}

function updateNewEndDate() {
  const start = document.getElementById("new-start").value;
  const type = document.getElementById("new-membership").value;
  const end = calculateEndDate(start, type);
  if (end) document.getElementById("new-end").value = end;
}

async function createMemberAccount(event) {
  event.preventDefault();
  const button = event.submitter;
  if (button) button.disabled = true;

  const name = document.getElementById("new-name").value.trim();
  const email = document.getElementById("new-email").value.trim();
  const phone = document.getElementById("new-phone").value.trim();
  const membershipType = document.getElementById("new-membership").value;
  const start = document.getElementById("new-start").value;
  const end = document.getElementById("new-end").value;
  const password = document.getElementById("new-password").value;

  if (!name || !email || !password) {
    addMemberMessage("أكملي الاسم والبريد وكلمة المرور.", "error");
    if (button) button.disabled = false;
    return;
  }

  let secondaryApp = null;
  try {
    addMemberMessage("جاري إنشاء حساب المشتركة...", "info");
    secondaryApp = firebase.app().name === "[DEFAULT]" ? firebase.initializeApp(firebaseConfig, `memberCreator_${Date.now()}`) : null;
    const authApp = secondaryApp || firebase.app();
    const result = await authApp.auth().createUserWithEmailAndPassword(email, password);
    const uid = result.user.uid;

    await firebase.firestore().collection("members").doc(uid).set({
      uid,
      name,
      email,
      phone,
      membershipType,
      subscriptionMonths: subscriptionMonths(membershipType) || null,
      absenceAllowanceDays: subscriptionMonths(membershipType) ? subscriptionMonths(membershipType) * 7 : 0,
      absenceAllowanceDaysRemaining: subscriptionMonths(membershipType) ? subscriptionMonths(membershipType) * 7 : 0,
      attendanceLastProcessedDate: start ? previousDateKey(start) : null,
      startDate: start ? localDateToTimestamp(start) : null,
      endDate: end ? localDateToTimestamp(end, true) : null,
      createdAt: firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true });

    if (secondaryApp) await secondaryApp.delete();
    addMemberMessage("تم إنشاء المشتركة وحساب الدخول بنجاح ✓", "success");
    document.getElementById("add-member-form").reset();
    document.getElementById("new-start").value = todayInputDate();
    await loadMembers();
  } catch (error) {
    console.error(error);
    if (secondaryApp) {
      try { await secondaryApp.delete(); } catch (_) {}
    }
    const message = error.code === "auth/email-already-in-use"
      ? "هذا البريد مستخدم بالفعل في حساب آخر. استخدمي بريدًا مختلفًا."
      : error.code === "auth/weak-password"
        ? "كلمة المرور ضعيفة. استخدمي 6 أحرف على الأقل."
        : "تعذر إنشاء المشتركة. تأكدي من قواعد Firestore وبيانات الحساب.";
    addMemberMessage(message, "error");
  } finally {
    if (button) button.disabled = false;
  }
}

async function renewSubscription(months) {
  if (!currentEditingUid) return;
  const member = allMembers.find(m => m.uid === currentEditingUid);
  if (!member) return;

  const labels = { 1: "شهر", 2: "شهرين", 3: "3 شهور", 4: "4 شهور" };
  const label = labels[months];
  if (!label) return;

  const startDate = nextRenewalStart(member);
  const startString = dateToInputDate(startDate);
  const endString = calculateEndDate(startString, label);
  if (!endString) {
    editorMessage("تعذر حساب نهاية الاشتراك. اختاري مدة اشتراك صالحة.", "error");
    return;
  }

  const allowance = months * 7;
  const confirmed = window.confirm(`تجديد اشتراك ${member.name || "العضوة"} لمدة ${label}؟\n\nالبداية: ${formatDate(startString)}\nالنهاية: ${formatDate(endString)}\nرصيد الغياب المسموح: ${allowance} أيام`);
  if (!confirmed) return;

  const buttons = [...document.querySelectorAll(".renew-btn")];
  buttons.forEach(btn => { btn.disabled = true; });

  try {
    await firebase.firestore().collection("members").doc(currentEditingUid).set({
      membershipType: label,
      subscriptionMonths: months,
      absenceAllowanceDays: allowance,
      absenceAllowanceDaysRemaining: allowance,
      attendanceLastProcessedDate: previousDateKey(startString),
      startDate: localDateToTimestamp(startString),
      endDate: localDateToTimestamp(endString, true),
      lastRenewedAt: firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true });

    editorMessage(`تم تجديد الاشتراك بنجاح ✓ لمدة ${label}، من ${formatDate(startString)} إلى ${formatDate(endString)}. رصيد الغياب ${allowance} أيام.`, "success");
    await loadMembers();
    await loadMemberAttendance(currentEditingUid);
  } catch (error) {
    console.error(error);
    editorMessage("تعذر تجديد الاشتراك. تأكدي من صلاحيات Firestore.", "error");
  } finally {
    buttons.forEach(btn => { btn.disabled = false; });
  }
}

async function loadMemberAttendance(uid) {
  const list = document.getElementById("editor-attendance-list");
  const total = document.getElementById("editor-attendance-total");
  const streakEl = document.getElementById("editor-attendance-streak");
  list.innerHTML = '<div class="mini-empty">جاري التحميل...</div>';
  try {
    const snapshot = await firebase.firestore().collection("members").doc(uid).collection("attendance").orderBy("dateKey", "desc").get();
    const records = snapshot.docs
      .map(doc => ({ id: doc.id, ...doc.data() }))
      .filter(item => item.dateKey)
      .sort((a, b) => String(b.dateKey).localeCompare(String(a.dateKey)));
    const dates = new Set(records.map(item => item.dateKey));

    // Keep the admin preview identical to the member-facing streak rule.
    const toUtcDate = key => {
      const [year, month, day] = key.split("-").map(Number);
      return new Date(Date.UTC(year, month - 1, day));
    };
    const keyOf = date => date.toISOString().slice(0, 10);
    const previousClubDay = date => {
      const previous = new Date(date);
      previous.setUTCDate(previous.getUTCDate() - 1);
      if (previous.getUTCDay() === 5) previous.setUTCDate(previous.getUTCDate() - 1);
      return previous;
    };
    const nowParts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit"
    }).formatToParts(new Date());
    const nowValues = Object.fromEntries(nowParts.map(part => [part.type, part.value]));
    let cursor = toUtcDate(`${nowValues.year}-${nowValues.month}-${nowValues.day}`);
    if (cursor.getUTCDay() === 5) cursor = previousClubDay(cursor);
    let streak = 0, misses = 0;
    while (streak + misses <= 500) {
      if (dates.has(keyOf(cursor))) {
        streak++;
        misses = 0;
      } else if (++misses >= 2) {
        break;
      }
      cursor = previousClubDay(cursor);
    }

    total.textContent = `${records.length} تسجيل ستريك`;
    if (streakEl) streakEl.textContent = `الستريك الحالي: ${streak} يوم`;
    list.innerHTML = records.length ? records.map(item => `
      <div class="admin-attendance-row">
        <span>${dateKeyToArabic(item.dateKey)} ✓</span>
        <button type="button" class="attendance-delete-btn" data-attendance-date="${item.dateKey}" aria-label="حذف تسجيل ستريك ${item.dateKey}">حذف تسجيل الستريك</button>
      </div>
    `).join("") : '<div class="mini-empty">لا توجد تسجيلات ستريك.</div>';

    list.querySelectorAll(".attendance-delete-btn").forEach(button => {
      button.addEventListener("click", () => removeMemberAttendance(uid, button.dataset.attendanceDate, button));
    });
  } catch (error) {
    console.error(error);
    list.innerHTML = '<div class="mini-empty">تعذر تحميل سجل الستريك.</div>';
    if (streakEl) streakEl.textContent = "تعذر حساب الستريك";
  }
}

async function removeMemberAttendance(uid, dateKey, button) {
  if (!uid || !dateKey) return;
  if (!window.confirm(`هل أنتِ متأكدة من حذف تسجيل الستريك بتاريخ ${dateKey}؟ سيُعاد احتساب السلسلة بعد الحذف.`)) return;
  if (button) button.disabled = true;
  try {
    await firebase.firestore()
      .collection("members").doc(uid)
      .collection("attendance").doc(dateKey)
      .delete();
    editorMessage("تم حذف تسجيل الستريك وإعادة احتساب السلسلة ✓", "success");
    await loadMemberAttendance(uid);
  } catch (error) {
    console.error("Delete member attendance error:", error);
    editorMessage("تعذر حذف تسجيل الستريك. تحققي من صلاحيات Firestore.", "error");
    if (button) button.disabled = false;
  }
}


function trainerMessage(message, type = "info") {
  const box = document.getElementById("add-trainer-message");
  if (!box) return;
  box.textContent = message;
  box.className = `admin-message ${type}`;
  box.hidden = false;
}

function openAddTrainer() {
  document.getElementById("add-trainer").hidden = false;
  document.getElementById("add-trainer-form").reset();
  document.getElementById("add-trainer-message").hidden = true;
  document.getElementById("add-trainer").scrollIntoView({ behavior: "smooth", block: "start" });
}

async function createTrainerAccount(event) {
  event.preventDefault();
  const button = event.submitter;
  if (button) button.disabled = true;
  const name = document.getElementById("new-trainer-name").value.trim();
  const email = document.getElementById("new-trainer-email").value.trim();
  const password = document.getElementById("new-trainer-password").value;
  const phone = document.getElementById("new-trainer-phone").value.trim();
  let secondaryApp = null;
  try {
    trainerMessage("جاري إنشاء حساب المدربة...", "info");
    secondaryApp = firebase.initializeApp(firebaseConfig, `trainerCreator_${Date.now()}`);
    const result = await secondaryApp.auth().createUserWithEmailAndPassword(email, password);
    const uid = result.user.uid;
    await firebase.firestore().collection("staff").doc(uid).set({
      uid, name, email, phone, role: "trainer", active: true,
      createdAt: firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true });
    await secondaryApp.delete();
    secondaryApp = null;
    trainerMessage("تم إنشاء حساب المدربة بنجاح ✓", "success");
    document.getElementById("add-trainer-form").reset();
    await loadTrainers();
  } catch (error) {
    console.error(error);
    if (secondaryApp) { try { await secondaryApp.delete(); } catch (_) {} }
    const message = error.code === "auth/email-already-in-use"
      ? "هذا البريد مستخدم بالفعل. استخدمي بريدًا مختلفًا."
      : error.code === "auth/weak-password"
        ? "كلمة المرور ضعيفة. استخدمي 6 أحرف على الأقل."
        : "تعذر إنشاء حساب المدربة. تأكدي من قواعد Firestore.";
    trainerMessage(message, "error");
  } finally {
    if (button) button.disabled = false;
  }
}

async function loadTrainers() {
  const list = document.getElementById("trainers-list");
  if (!list) return;
  list.innerHTML = '<div class="empty-state">جاري تحميل المدربات...</div>';
  try {
    const snapshot = await firebase.firestore().collection("staff").where("role", "==", "trainer").get();
    allTrainers = snapshot.docs.map(doc => ({ uid: doc.id, ...doc.data() }))
      .sort((a,b) => String(a.name || "").localeCompare(String(b.name || ""), "ar"));
    if (!allTrainers.length) {
      list.innerHTML = '<div class="empty-state">لا توجد مدربات مضافات حتى الآن.</div>';
      return;
    }
    list.innerHTML = allTrainers.map(trainer => `
      <div class="member-row trainer-row">
        <div class="member-main">
          <strong>${escapeHtml(trainer.name || "بدون اسم")}</strong>
          <span>${escapeHtml(trainer.email || "بدون بريد")}</span>
        </div>
        <div class="member-meta">
          <span class="status-pill ${trainer.active === false ? "expired" : "active"}">${trainer.active === false ? "موقفة" : "مفعلة"}</span>
        </div>
      </div>`).join("");
  } catch (error) {
    console.error(error);
    list.innerHTML = '<div class="empty-state error-state">تعذر تحميل المدربات. تأكدي من قواعد Firestore.</div>';
  }
}

function showAdminPanel() {
  document.getElementById("admin-login-section").hidden = true;
  document.getElementById("admin-panel").hidden = false;
  document.getElementById("admin-logout").hidden = false;
  loadMembers();
  loadTrainers();
}

function showAdminLogin() {
  document.getElementById("admin-login-section").hidden = false;
  document.getElementById("admin-panel").hidden = true;
  document.getElementById("admin-logout").hidden = true;
}

async function loginAdmin(event) {
  event.preventDefault();
  const email = document.getElementById("admin-email").value.trim();
  const password = document.getElementById("admin-password").value;
  try {
    const result = await firebase.auth().signInWithEmailAndPassword(email, password);
    if (!(await isCurrentUserAdmin(result.user))) {
      await firebase.auth().signOut();
      adminMessage("هذا الحساب ليس لديه صلاحية دخول لوحة التحكم.", "error");
      return;
    }
    showAdminPanel();
  } catch (error) {
    console.error(error);
    adminMessage("تعذر تسجيل الدخول. تأكدي من البريد وكلمة المرور وصلاحية Admin.", "error");
  }
}

async function initAdmin() {
  firebase.initializeApp(firebaseConfig);
  document.getElementById("admin-login-form").addEventListener("submit", loginAdmin);
  document.getElementById("member-search").addEventListener("input", renderMembers);
  document.getElementById("refresh-members").addEventListener("click", loadMembers);
  document.getElementById("member-form").addEventListener("submit", saveMember);
  document.getElementById("open-add-member").addEventListener("click", openAddMember);
  document.getElementById("open-add-trainer").addEventListener("click", openAddTrainer);
  document.getElementById("close-add-trainer").addEventListener("click", () => { document.getElementById("add-trainer").hidden = true; });
  document.getElementById("add-trainer-form").addEventListener("submit", createTrainerAccount);
  document.getElementById("close-add-member").addEventListener("click", () => { document.getElementById("add-member").hidden = true; });
  document.getElementById("add-member-form").addEventListener("submit", createMemberAccount);
  document.getElementById("new-membership").addEventListener("change", updateNewEndDate);
  document.getElementById("new-start").addEventListener("change", updateNewEndDate);
  document.getElementById("renew-one-month").addEventListener("click", () => renewSubscription(1));
  document.getElementById("renew-two-months").addEventListener("click", () => renewSubscription(2));
  document.getElementById("renew-three-months").addEventListener("click", () => renewSubscription(3));
  document.getElementById("renew-four-months").addEventListener("click", () => renewSubscription(4));
  document.getElementById("close-editor").addEventListener("click", () => { document.getElementById("member-editor").hidden = true; currentEditingUid = null; });
  document.getElementById("admin-logout").addEventListener("click", () => firebase.auth().signOut());

  firebase.auth().onAuthStateChanged(async user => {
    if (!user) { showAdminLogin(); return; }
    try {
      if (await isCurrentUserAdmin(user)) showAdminPanel();
      else { await firebase.auth().signOut(); adminMessage("هذا الحساب ليس حساب إدارة.", "error"); }
    } catch (error) {
      console.error(error);
      await firebase.auth().signOut();
      adminMessage("تعذر التحقق من صلاحية الإدارة.", "error");
    }
  });
}

document.addEventListener("DOMContentLoaded", initAdmin);


// =========================
// Trainer weekly schedule
// =========================
const TRAINER_DAYS = [
  {id:0, name:"الأحد"},
  {id:1, name:"الاثنين"},
  {id:2, name:"الثلاثاء"},
  {id:3, name:"الأربعاء"},
  {id:4, name:"الخميس"},
  {id:5, name:"الجمعة"},
  {id:6, name:"السبت"}
];

const TRAINER_CLASSES = [
  "علوي",
  "بطن وكور",
  "سفلي",
  "HIIT",
  "كارديو",
  "ظهر وجوانب",
  "بيلاتس",
  "فل بودي",
  "يوغا"
];

let currentScheduleTrainer = null;

function classOptions(selected = "") {
  return TRAINER_CLASSES.map(name =>
    `<option value="${escapeHtml(name)}" ${name === selected ? "selected" : ""}>${escapeHtml(name)}</option>`
  ).join("");
}

function renderScheduleEditor(rows = []) {
  const editor = document.getElementById("weekly-schedule-editor");
  if (!editor) return;

  editor.innerHTML = TRAINER_DAYS.map(day => {
    const dayRows = rows.filter(r => Number(r.day) === day.id);
    const slots = dayRows.length ? dayRows : [];
    return `
      <div class="schedule-day-card" data-day="${day.id}">
        <div class="schedule-day-head">
          <h4>${day.name}</h4>
          <span class="muted-text">${slots.length ? `${slots.length} كلاس` : "لا يوجد كلاس"}</span>
        </div>
        <div class="schedule-slots">
          ${slots.map(r => scheduleSlotHtml(day.id, r.time || "", r.className || "")).join("")}
        </div>
        <button type="button" class="add-slot-btn" onclick="addScheduleSlot(${day.id})">+ إضافة كلاس</button>
      </div>
    `;
  }).join("");
}

function scheduleSlotHtml(day, time = "", className = "") {
  return `
    <div class="schedule-slot" data-day="${day}">
      <input type="text" class="schedule-time" placeholder="مثال: 4:30 م" value="${escapeHtml(time)}">
      <select class="schedule-class">${classOptions(className)}</select>
      <button type="button" onclick="this.closest('.schedule-slot').remove(); updateDayCount(this.closest('.schedule-day-card'))">حذف</button>
    </div>
  `;
}

function addScheduleSlot(day) {
  const card = document.querySelector(`.schedule-day-card[data-day="${day}"]`);
  if (!card) return;
  const slots = card.querySelector(".schedule-slots");
  slots.insertAdjacentHTML("beforeend", scheduleSlotHtml(day, "", ""));
  updateDayCount(card);
}

function updateDayCount(card) {
  if (!card) return;
  const count = card.querySelectorAll(".schedule-slot").length;
  const badge = card.querySelector(".schedule-day-head .muted-text");
  if (badge) badge.textContent = count ? `${count} كلاس` : "لا يوجد كلاس";
}

async function openTrainerSchedule(uid) {
  const trainer = allTrainers.find(t => t.uid === uid);
  if (!trainer) return;

  currentScheduleTrainer = trainer;
  document.getElementById("schedule-trainer-name").textContent = trainer.name || "المدربة";
  document.getElementById("trainer-schedule-panel").hidden = false;
  document.getElementById("schedule-message").hidden = true;
  document.getElementById("weekly-schedule-editor").innerHTML = '<div class="empty-state">جاري تحميل الجدول...</div>';
  document.getElementById("trainer-schedule-panel").scrollIntoView({behavior:"smooth", block:"start"});

  try {
    const snap = await firebase.firestore()
      .collection("staff").doc(uid).collection("schedule").get();
    const rows = snap.docs.map(d => ({id:d.id, ...d.data()}));
    renderScheduleEditor(rows);
  } catch (error) {
    console.error(error);
    document.getElementById("schedule-message").textContent = "تعذر تحميل جدول المدربة. تأكدي من قواعد Firestore.";
    document.getElementById("schedule-message").className = "admin-message error";
    document.getElementById("schedule-message").hidden = false;
    renderScheduleEditor([]);
  }
}

function scheduleMessage(message, type = "info") {
  const box = document.getElementById("schedule-message");
  if (!box) return;
  box.textContent = message;
  box.className = `admin-message ${type}`;
  box.hidden = false;
}

async function saveTrainerSchedule() {
  if (!currentScheduleTrainer) return;

  const button = document.getElementById("save-trainer-schedule");
  button.disabled = true;

  try {
    const batch = firebase.firestore().batch();
    const ref = firebase.firestore()
      .collection("staff").doc(currentScheduleTrainer.uid).collection("schedule");

    const old = await ref.get();
    old.forEach(doc => batch.delete(doc.ref));

    const cards = document.querySelectorAll(".schedule-day-card");
    let count = 0;

    cards.forEach(card => {
      const day = Number(card.dataset.day);
      card.querySelectorAll(".schedule-slot").forEach(slot => {
        const time = slot.querySelector(".schedule-time").value.trim();
        const className = slot.querySelector(".schedule-class").value;
        if (!time || !className) return;

        const docRef = ref.doc();
        batch.set(docRef, {
          day,
          dayName: TRAINER_DAYS.find(d => d.id === day)?.name || "",
          time,
          className,
          active: true
        });
        count++;
      });
    });

    await batch.commit();
    scheduleMessage(`تم حفظ جدول ${currentScheduleTrainer.name || "المدربة"} بنجاح ✓ (${count} كلاس أسبوعيًا)`, "success");
  } catch (error) {
    console.error(error);
    scheduleMessage("تعذر حفظ الجدول. تأكدي من قواعد Firestore ثم حاولي مرة أخرى.", "error");
  } finally {
    button.disabled = false;
  }
}

// Replace the trainer list rendering so each trainer opens her schedule.
const originalLoadTrainers = loadTrainers;
loadTrainers = async function() {
  await originalLoadTrainers();
  const list = document.getElementById("trainers-list");
  if (!list) return;
  list.querySelectorAll(".trainer-row").forEach((row, index) => {
    const trainer = allTrainers[index];
    if (!trainer) return;
    row.classList.add("schedule-open");
    row.title = "اضغطي لفتح جدول المدربة";
    row.addEventListener("click", () => openTrainerSchedule(trainer.uid));
  });
};

document.addEventListener("DOMContentLoaded", () => {
  const closeBtn = document.getElementById("close-trainer-schedule");
  const saveBtn = document.getElementById("save-trainer-schedule");
  if (closeBtn) closeBtn.addEventListener("click", () => {
    document.getElementById("trainer-schedule-panel").hidden = true;
    currentScheduleTrainer = null;
  });
  if (saveBtn) saveBtn.addEventListener("click", saveTrainerSchedule);
});
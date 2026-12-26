(() => {
  const $ = id => document.getElementById(id);

  const db = () => firebase.firestore();

  const stamp = () =>
    firebase.firestore.FieldValue.serverTimestamp();

  let user = null;
  let admin = false;

  const esc = s => {
    const e = document.createElement('span');
    e.textContent = s || '';
    return e.innerHTML;
  };

  const msg = (id, s) => {
    if ($(id)) $(id).textContent = s;
  };

  async function load() {
    if (!user) return;

    const snap = await db()
      .collection('clubEvents')
      .orderBy('startAt')
      .get();

    if ($('events-list')) {
      const list = $('events-list');
      list.replaceChildren();

      for (const doc of snap.docs) {
        const e = doc.data();
        const date = e.startAt.toDate();

        if (date <= new Date()) continue;

        const reg = db()
          .collection('clubEvents')
          .doc(doc.id)
          .collection('registrations')
          .doc(user.uid);

        const r = await reg.get();
        const card = document.createElement('article');

        card.innerHTML = `
          ${e.image ? `<img src="${esc(e.image)}" alt="">` : ''}
          <h3>${esc(e.title)}</h3>
          <p>${esc(e.description)}</p>
          <p>
            ${esc(date.toLocaleString('ar-SA', {
              timeZone: 'Asia/Riyadh'
            }))} — ${esc(e.location)}
          </p>
          <button type="button">
            ${r.exists ? 'إلغاء تأكيد الحضور' : 'تأكيد الحضور'}
          </button>
          <p></p>
        `;

        card.querySelector('button').onclick = async ev => {
          ev.target.disabled = true;

          try {
            if (r.exists) {
              await reg.delete();
            } else {
              await reg.set({
                uid: user.uid,
                createdAt: stamp()
              });
            }

            await load();
          } catch (err) {
            card.querySelector('p:last-child').textContent =
              err.message;

            ev.target.disabled = false;
          }
        };

        list.append(card);
      }

      if (!list.children.length) {
        list.textContent = 'لا توجد فعاليات قادمة.';
      }
    }

    if (admin && $('admin-events-list')) {
      const list = $('admin-events-list');
      list.replaceChildren();

      for (const doc of snap.docs) {
        const e = doc.data();
        const card = document.createElement('article');

        card.innerHTML = `
          <h3>${esc(e.title)}</h3>
          <p>${esc(e.startAt.toDate().toLocaleString('ar-SA'))}</p>
          <button type="button">عرض المؤكدات وتصدير Excel</button>
          <button type="button">تعديل</button>
          <button type="button">حذف</button>
          <div></div>
        `;

        const buttons = card.querySelectorAll('button');

        buttons[0].onclick = async () => {
          const regs = await doc.ref
            .collection('registrations')
            .get();

          const members = await Promise.all(
            regs.docs.map(r =>
              db().collection('members').doc(r.id).get()
            )
          );

          const rows = members.map((m, i) => [
            m.data()?.name || regs.docs[i].id,
            m.data()?.phone || '',
            regs.docs[i].data().createdAt
              ?.toDate()
              .toISOString() || ''
          ]);

          const result = card.querySelector('div');

          result.textContent =
            `عدد المؤكدات: ${rows.length} — ` +
            rows.map(r => r[0]).join('، ');

          const b = document.createElement('button');
          b.textContent = 'تنزيل CSV';

          b.onclick = () => {
            const csv =
              '\uFEFF' +
              [
                ['الاسم', 'الهاتف', 'تاريخ التأكيد'],
                ...rows
              ]
                .map(r =>
                  r
                    .map(v =>
                      '"' + String(v).replaceAll('"', '""') + '"'
                    )
                    .join(',')
                )
                .join('\n');

            const url = URL.createObjectURL(
              new Blob([csv], {
                type: 'text/csv;charset=utf-8'
              })
            );

            const a = document.createElement('a');
            a.href = url;
            a.download = 'event-attendance.csv';
            a.click();

            URL.revokeObjectURL(url);
          };

          result.append(b);
        };

        buttons[1].onclick = () => {
          const f = $('event-form');

          f.dataset.id = doc.id;
          f.elements.title.value = e.title;
          f.elements.description.value = e.description;
          f.elements.image.value = e.image || '';
          f.elements.location.value = e.location || '';

          const d = e.startAt.toDate();

          f.elements.start.value = new Date(
            d.getTime() - d.getTimezoneOffset() * 60000
          )
            .toISOString()
            .slice(0, 16);

          f.scrollIntoView();
        };

        buttons[2].onclick = async () => {
          if (!confirm('حذف الفعالية؟')) return;

          const regs = await doc.ref
            .collection('registrations')
            .get();

          const batch = db().batch();

          regs.forEach(r => batch.delete(r.ref));
          batch.delete(doc.ref);

          await batch.commit();
          await load();
        };

        list.append(card);
      }
    }
  }

  async function enable() {
    if (!user) {
      return msg('push-status', 'سجّلي الدخول أولاً');
    }

    if (!firebase.apps.length) {
      return msg('push-status', 'لم يتم تهيئة Firebase.');
    }

    if (!window.BLUE_AGATE_VAPID_KEY) {
      return msg(
        'push-status',
        'الإشعارات تحتاج إعداد المفتاح العام في Firebase.'
      );
    }

    if (
      !('serviceWorker' in navigator) ||
      !('Notification' in window)
    ) {
      return msg(
        'push-status',
        'هذا المتصفح لا يدعم الإشعارات. في الآيفون ثبّتي الموقع أولاً.'
      );
    }

    try {
      if (
        (await Notification.requestPermission()) !== 'granted'
      ) {
        throw Error('لم يتم السماح بالإشعارات');
      }

      const sw = await navigator.serviceWorker.register(
        './firebase-messaging-sw.js'
      );

      const token = await firebase.messaging().getToken({
        vapidKey: window.BLUE_AGATE_VAPID_KEY,
        serviceWorkerRegistration: sw
      });

      const hash = Array.from(
        new Uint8Array(
          await crypto.subtle.digest(
            'SHA-256',
            new TextEncoder().encode(token)
          )
        )
      )
        .map(x => x.toString(16).padStart(2, '0'))
        .join('');

      await db()
        .collection('pushTokens')
        .doc(user.uid + '_' + hash)
        .set({
          uid: user.uid,
          token,
          updatedAt: stamp()
        });

      if (!window.blueAgateForegroundListener) {
        firebase.messaging().onMessage(p => {
          const d = p.data || {};

          msg(
            'push-status',
            (d.title || 'إشعار جديد') +
              ' — ' +
              (d.body || '')
          );
        });

        window.blueAgateForegroundListener = true;
      }

      msg(
        'push-status',
        'تم تفعيل الإشعارات على هذا الجهاز.'
      );
    } catch (e) {
      msg('push-status', e.message);
      console.error('Push activation error:', e);
    }
  }

  $('enable-push')?.addEventListener('click', enable);

  $('event-form')?.addEventListener('submit', async ev => {
    ev.preventDefault();

    if (!user || !admin) {
      return msg(
        'event-admin-status',
        'يجب تسجيل الدخول بحساب الإدارة.'
      );
    }

    const f = ev.target;

    const e = {
      title: f.elements.title.value,
      description: f.elements.description.value,
      image: f.elements.image.value,
      location: f.elements.location.value,
      startAt: firebase.firestore.Timestamp.fromDate(
        new Date(f.elements.start.value)
      )
    };

    if (e.startAt.toDate() <= new Date()) {
      return msg(
        'event-admin-status',
        'اختاري موعداً مستقبلياً'
      );
    }

    try {
      const ref = f.dataset.id
        ? db().collection('clubEvents').doc(f.dataset.id)
        : db().collection('clubEvents').doc();

      const batch = db().batch();

      batch.set(ref, e);

      if (!f.dataset.id) {
        batch.set(
          db().collection('pushQueue').doc(),
          {
            title: 'فعالية جديدة: ' + e.title,
            body: 'تم نشر فعالية جديدة في النادي',
            uids: [],
            createdAt: stamp(),
            status: 'pending'
          }
        );
      }

      await batch.commit();

      f.reset();
      delete f.dataset.id;

      msg('event-admin-status', 'تم حفظ الفعالية');

      await load();
    } catch (err) {
      msg('event-admin-status', err.message);
      console.error(err);
    }
  });

  const pushForm = $('push-form');
  const audience = $('push-audience');
  const email = $('push-email');

  let target = null;

  function active(m) {
    const now = Date.now();

    const start = m.startDate?.toDate?.();
    const end = m.endDate?.toDate?.();

    return (
      m.active !== false &&
      m.archived !== true &&
      m.membershipActive !== false &&
      start &&
      end &&
      start.getTime() <= now &&
      end.getTime() >= now
    );
  }

  async function preview() {
    if (!audience || !user || !admin) return;

    const wrap = $('push-email-wrap');

    if (wrap) {
      wrap.hidden = audience.value !== 'single';
    }

    if (email) {
      email.required = audience.value === 'single';
    }

    target = null;

    msg('push-preview', 'جاري التحقق…');

    try {
      let members = [];

      if (audience.value === 'single') {
        if (!email?.value.trim()) {
          msg(
            'push-preview',
            'أدخلي البريد الإلكتروني للمشتركة.'
          );

          return;
        }

        const q = await db()
          .collection('members')
          .where('email', '==', email.value.trim())
          .get();

        members = q.docs;

        if (members.length !== 1) {
          throw Error(
            members.length
              ? 'يوجد أكثر من حساب بهذا البريد.'
              : 'البريد غير موجود.'
          );
        }
      } else {
        const q = await db()
          .collection('members')
          .get();

        members = q.docs.filter(d =>
          d.data().archived !== true &&
          (
            audience.value !== 'active' ||
            active(d.data())
          )
        );
      }

      if (!members.length) {
        throw Error('لا توجد مشتركات مطابقات.');
      }

      target = {
        audience: audience.value,
        email: email?.value.trim() || '',
        members: members.length
      };

      msg(
        'push-preview',
        `عدد الحسابات المستهدفة: ${members.length} (الأجهزة المفعلة تظهر في سجل الإرسال)`
      );
    } catch (e) {
      msg('push-preview', e.message);
      console.error('Push preview error:', e);
    }
  }

  audience?.addEventListener('change', preview);
  email?.addEventListener('change', preview);

  pushForm?.addEventListener('submit', async ev => {
    ev.preventDefault();

    if (!user || !admin) {
      return msg(
        'push-admin-status',
        'يجب تسجيل الدخول بحساب الإدارة.'
      );
    }

    const f = ev.target;

    await preview();

    if (!target) return;

    const title = f.elements.title.value.trim();
    const body = f.elements.body.value.trim();

    if (!title || !body) return;

    if (
      target.audience !== 'single' &&
      !confirm(
        `إرسال الإشعار إلى ${target.members} حساب؟`
      )
    ) {
      return;
    }

    try {
      await db().collection('pushQueue').add({
        title,
        body,
        audience: target.audience,
        email: target.email,
        uids: [],
        createdAt: stamp(),
        status: 'pending'
      });

      f.elements.title.value = '';
      f.elements.body.value = '';

      msg(
        'push-admin-status',
        'تمت جدولة الإشعار. تابعي نتيجة الإرسال بعد تشغيل مهمة GitHub.'
      );
    } catch (e) {
      msg('push-admin-status', e.message);
      console.error('Push queue error:', e);
    }
  });

  document.addEventListener('DOMContentLoaded', () => {
    // التأكد من وجود مكتبة Firebase.
    if (typeof firebase === 'undefined') {
      const error = 'لم يتم تحميل مكتبة Firebase.';

      msg('push-admin-status', error);
      msg('event-admin-status', error);
      msg('events-list', error);

      console.error(error);
      return;
    }

    // التأكد من تهيئة التطبيق قبل استدعاء Auth.
    if (!firebase.apps || !firebase.apps.length) {
      const error =
        'لم يتم تهيئة Firebase. تحققي من ملف firebase-config.js.';

      msg('push-admin-status', error);
      msg('event-admin-status', error);
      msg('events-list', error);

      console.error(error);
      return;
    }

    // تسجيل Service Worker بعد التأكد من تهيئة التطبيق.
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .register('./firebase-messaging-sw.js')
        .catch(error => {
          console.warn(
            'Service Worker registration:',
            error
          );
        });
    }

    firebase.auth().onAuthStateChanged(async u => {
      user = u;
      admin = false;
      target = null;

      if (!u) {
        msg('push-preview', 'سجّلي الدخول أولاً.');
        return;
      }

      try {
        const adminDoc = await db()
          .collection('admins')
          .doc(u.uid)
          .get();

        admin = adminDoc.data()?.role === 'admin';
      } catch (e) {
        console.warn('Admin role lookup:', e);
      }

      // تشغيل التحقق بعد تسجيل الدخول وتحديد الصلاحية فقط.
      if (pushForm && admin) {
        await preview();
      }

      try {
        await load();
      } catch (e) {
        msg('event-admin-status', e.message);

        msg(
          'events-list',
          'تعذر تحميل الفعاليات. تأكدي من تحديث صلاحيات Firebase.'
        );

        console.error('Events loading error:', e);
      }
    });
  });
})();

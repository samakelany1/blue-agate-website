const admin = require('firebase-admin');

const creds = JSON.parse(
  process.env.FIREBASE_SERVICE_ACCOUNT_JSON
);

// طباعة إيميل حساب الخدمة فقط
console.log('Service account:', creds.client_email);

admin.initializeApp({
  credential: admin.credential.cert(creds)
});

const db = admin.firestore();
const now = new Date();

const stamp = () =>
  admin.firestore.FieldValue.serverTimestamp();

function active(m) {
  const a = m.startDate?.toDate?.();
  const b = m.endDate?.toDate?.();

  return (
    m.active !== false &&
    m.archived !== true &&
    m.membershipActive !== false &&
    a &&
    b &&
    a <= now &&
    b >= now
  );
}

async function recipients(q) {
  if (!q.audience) return q.uids || [];

  let snap;

  if (q.audience === 'single') {
    snap = await db
      .collection('members')
      .where('email', '==', q.email)
      .get();
  } else {
    snap = await db.collection('members').get();
  }

  const docs = snap.docs.filter(d =>
    d.data().archived !== true &&
    (q.audience !== 'active' || active(d.data()))
  );

  if (q.audience === 'single' && docs.length !== 1) {
    throw Error('Email not found or ambiguous');
  }

  return docs.map(d => d.id);
}

async function send(title, body, uids) {
  if (!Array.isArray(uids) || !uids.length) {
    return {
      success: 0,
      failure: 0,
      devices: 0
    };
  }

  // Firestore supports up to 30 values in an in query. Keep a margin.
  const docs = [];
  const uniqueUids = [...new Set(uids)];
  for (let i = 0; i < uniqueUids.length; i += 30) {
    const snap = await db.collection('pushTokens').where('uid', 'in', uniqueUids.slice(i, i + 30)).get();
    docs.push(...snap.docs);
  }

  let success = 0;
  let failure = 0;

  for (let i = 0; i < docs.length; i += 500) {
    const chunk = docs.slice(i, i + 500);

    const r = await admin.messaging().sendEachForMulticast({
      tokens: chunk.map(d => d.data().token),
      data: {
        title,
        body
      }
    });

    success += r.successCount;
    failure += r.failureCount;

    await Promise.all(
      r.responses.map((v, j) =>
        !v.success &&
        [
          'messaging/registration-token-not-registered',
          'messaging/invalid-registration-token'
        ].includes(v.error?.code)
          ? chunk[j].ref.delete()
          : null
      )
    );
  }

  return {
    success,
    failure,
    devices: docs.length
  };
}

async function claim(id, title, body, uids) {
  const ref = db.collection('pushQueue').doc(id);

  const ok = await db.runTransaction(async t => {
    const d = await t.get(ref);

    if (d.exists) return false;

    t.create(ref, {
      title,
      body,
      uids,
      status: 'processing',
      createdAt: stamp()
    });

    return true;
  });

  if (ok) {
    try {
      const result = await send(title, body, uids);

      await ref.update({
        status: result.failure ? 'partial' : 'sent',
        result,
        sentAt: stamp()
      });

    } catch (e) {
      await ref.update({
        status: 'failed',
        error: String(e)
      });

      throw e;
    }
  }
}

(async () => {
  const q = await db
    .collection('pushQueue')
    .where('status', '==', 'pending')
    .get();

  for (const d of q.docs) {
    const claimed = await db.runTransaction(async t => {
      const x = await t.get(d.ref);

      if (
        !x.exists ||
        x.data().status !== 'pending'
      ) {
        return false;
      }

      t.update(d.ref, {
        status: 'processing'
      });

      return true;
    });

    if (!claimed) continue;

    try {
      const data = d.data();

      const uids = await recipients(data);

      const result = await send(
        data.title,
        data.body,
        uids
      );

      await d.ref.update({
        status: result.failure ? 'partial' : 'sent',
        result,
        sentAt: stamp()
      });

      console.log(d.id, result);

    } catch (e) {
      await d.ref.update({
        status: 'failed',
        error: String(e)
      });

      console.error(d.id, e);
      process.exitCode = 1;
    }
  }

  const end = new Date(
    now.getTime() + 86400000
  );

  const events = await db
    .collection('clubEvents')
    .where('startAt', '>', now)
    .where('startAt', '<=', end)
    .get();

  for (const e of events.docs) {
    const regs = await e.ref
      .collection('registrations')
      .get();

    await claim(
      'event_' + e.id,
      'تذكير بفعالية ' + e.data().title,
      'فعاليتك خلال أقل من 24 ساعة',
      regs.docs.map(d => d.id)
    );
  }

  const members = await db
    .collection('members')
    .where('endDate', '>', now)
    .where('endDate', '<=', end)
    .get();

  for (const m of members.docs) {
    await claim(
      'subscription_' +
        m.id +
        '_' +
        m.data().endDate.toMillis(),

      'اشتراكك قريب من الانتهاء',

      'باقي أقل من 24 ساعة على انتهاء اشتراكك.',

      [m.id]
    );
  }

})().catch(e => {
  console.error(e);
  process.exitCode = 1;
});

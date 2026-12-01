'use strict';
const admin = require('firebase-admin');
const serviceAccount = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
if (!serviceAccount) throw new Error('Missing FIREBASE_SERVICE_ACCOUNT_JSON secret');
admin.initializeApp({credential: admin.credential.cert(JSON.parse(serviceAccount))});
const db = admin.firestore();
const dayKey = d => d.toISOString().slice(0,10);
(async()=>{
  const now=new Date(); const today=dayKey(now); const templates=await db.collection('operationTasks').where('isRecurringTemplate','==',true).get();
  const batch=db.batch(); let created=0;
  for(const doc of templates.docs){const t=doc.data();if(!t.seriesId||!t.repeat||t.repeat==='none')continue;
    const start=new Date((t.startDate||today)+'T12:00:00Z'); const due=new Date((t.dueDate||t.startDate||today)+'T12:00:00Z');
    const cursor=new Date(start); cursor.setDate(cursor.getDate()+1);
    // Create at most one upcoming occurrence per run; deterministic IDs make retries safe.
    for(let i=0;i<370;i++){
      if(t.repeat==='daily'){} else if(t.repeat==='weekly' && cursor.getUTCDay()!==start.getUTCDay()){cursor.setUTCDate(cursor.getUTCDate()+1);continue;} else if(t.repeat==='monthly' && cursor.getUTCDate()!==start.getUTCDate()){cursor.setUTCDate(cursor.getUTCDate()+1);continue;}
      const date=dayKey(cursor); if(date>today)break; cursor.setUTCDate(cursor.getUTCDate()+1);
      if(date<today)continue;
      const id=`${t.seriesId}__${date}`; const ref=db.collection('operationTasks').doc(id); const exists=await ref.get();if(exists.exists)continue;
      const dueOffset=Math.max(0,Math.round((due-start)/86400000));const occurrenceDue=new Date(cursor);occurrenceDue.setUTCDate(occurrenceDue.getUTCDate()-1+dueOffset);
      batch.create(ref,{...t,title:t.title,seriesId:t.seriesId,isRecurringTemplate:false,occurrenceDate:date,startDate:date,dueDate:dayKey(occurrenceDue),status:'new',createdAt:admin.firestore.FieldValue.serverTimestamp(),createdBy:'system',templateId:doc.id,updatedAt:admin.firestore.FieldValue.serverTimestamp()});created++;break;
    }
  }
  if(created)await batch.commit();
  // In-app reminders for due-soon and overdue assigned tasks; deterministic IDs prevent duplicate alerts.
  const active=await db.collection('operationTasks').where('status','in',['new','received','in_progress','needs_changes']).get();
  const notify=db.batch();let alerts=0;const tomorrow=new Date(now);tomorrow.setUTCDate(tomorrow.getUTCDate()+1);const tomorrowKey=dayKey(tomorrow);
  for(const d of active.docs){const t=d.data();const kind=t.dueDate<today?'overdue':t.dueDate===tomorrowKey?'due_soon':'';if(!kind)continue;
    for(const uid of (t.assigneeUids||[])){const id=`${d.id}_${uid}_${kind}_${today}`;const r=db.collection('operationNotifications').doc(id);notify.set(r,{recipientUid:uid,taskId:d.id,title:kind==='overdue'?'مهمة متأخرة':'تذكير بموعد التسليم',message:t.title||'مهمة تشغيلية',kind,createdAt:admin.firestore.FieldValue.serverTimestamp(),read:false},{merge:true});alerts++;}
  }
  if(alerts)await notify.commit();
  console.log(`operations: ${created} occurrences created; ${alerts} reminders upserted`);
  await admin.app().delete();
})().catch(async e=>{console.error(e);await admin.app().delete();process.exit(1);});

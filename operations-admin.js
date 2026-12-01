/* Blue Agate Operations - isolated module; does not touch memberships, absence or streak data. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const db = () => firebase.firestore();
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const today = () => new Date().toISOString().slice(0,10);
  let user = null, staff = [], tasks = [], editing = null;
  const statusNames = {new:'جديدة',received:'تم الاستلام',in_progress:'قيد التنفيذ',pending_review:'بانتظار المراجعة',needs_changes:'تحتاج تعديل',completed:'مكتملة ومعتمدة',overdue:'متأخرة'};
  const departments = ['الإدارة','الاستقبال','التدريب','المسبح','النظافة والصيانة','التسويق','أخرى'];
  function msg(t, bad=false){ const el=$('op-admin-message'); if(el){el.hidden=!t;el.textContent=t||'';el.classList.toggle('error',bad);} }
  function setPanel(){ const p=$('operations-admin-panel'); if(p) p.hidden=false; }
  function render(){
    const list=$('op-admin-task-list'); if(!list)return;
    const q=($('op-admin-search')?.value||'').trim().toLowerCase(), st=$('op-admin-status-filter')?.value||'';
    const rows=tasks.filter(t=>(!st||t.status===st)&&(!q||[t.title,t.department,...(t.assigneeNames||[])].join(' ').toLowerCase().includes(q)));
    $('op-stat-total').textContent=tasks.length; $('op-stat-done').textContent=tasks.filter(t=>t.status==='completed').length;
    $('op-stat-review').textContent=tasks.filter(t=>t.status==='pending_review').length;
    $('op-stat-late').textContent=tasks.filter(t=>t.status!=='completed'&&t.dueDate&&t.dueDate<today()).length;
    list.innerHTML=rows.length?rows.map(t=>`<article class="op-task"><div><b>${esc(t.title)}</b><small>${esc(t.department||'—')} • ${esc(t.type||'مهمة')} • الاستحقاق: ${esc(t.dueDate||'—')}</small><small>المسؤولات: ${esc((t.assigneeNames||[]).join('، ')||'غير مسندة')}</small><p>${esc(t.description||'')}</p></div><div class="op-task-side"><span class="op-status">${esc(statusNames[t.status]||t.status)}</span><button type="button" data-edit="${t.id}">تعديل</button>${t.status==='pending_review'?`<button type="button" data-approve="${t.id}">اعتماد</button><button type="button" data-return="${t.id}">إرجاع للتعديل</button>`:''}</div></article>`).join(''):'<p class="op-empty">لا توجد مهام مطابقة.</p>';
  }
  async function load(){
    try{
      const [ts,ss]=await Promise.all([db().collection('operationTasks').orderBy('createdAt','desc').limit(500).get(),db().collection('staff').where('role','==','trainer').get()]);
      tasks=ts.docs.map(d=>({id:d.id,...d.data()})); staff=ss.docs.filter(d=>d.data().active!==false).map(d=>({uid:d.id,name:d.data().name||d.data().fullName||d.data().displayName||d.data().email||d.id}));
      $('op-assignees').innerHTML=staff.map(s=>`<label class="op-check"><input type="checkbox" value="${esc(s.uid)}" data-name="${esc(s.name)}"> ${esc(s.name)}</label>`).join('')||'<small>لا توجد حسابات مدربات نشطة.</small>';
      render();
    }catch(e){msg('تعذر تحميل خطة التشغيل: '+e.message,true);}
  }
  function resetForm(){editing=null;$('op-task-form')?.reset();$('op-form-title').textContent='إضافة مهمة';document.querySelectorAll('#op-assignees input').forEach(x=>x.checked=false);}
  function fillForm(t){editing=t.id;const f=$('op-task-form');['title','description','department','type','priority','startDate','dueDate','expectedResult','repeat'].forEach(k=>{if(f.elements[k])f.elements[k].value=t[k]||''});document.querySelectorAll('#op-assignees input').forEach(x=>x.checked=(t.assigneeUids||[]).includes(x.value));$('op-form-title').textContent='تعديل المهمة';f.scrollIntoView({behavior:'smooth',block:'start'});}
  async function audit(taskId, action, note='') { await db().collection('operationTaskEvents').add({taskId,action,note,actorUid:user.uid,actorName:user.email||'الإدارة',createdAt:firebase.firestore.FieldValue.serverTimestamp()}); }
  async function save(e){e.preventDefault();const f=e.currentTarget;const chosen=[...document.querySelectorAll('#op-assignees input:checked')];const ids=chosen.map(x=>x.value), names=chosen.map(x=>x.dataset.name);const data={title:f.elements.title.value.trim(),description:f.elements.description.value.trim(),department:f.elements.department.value,type:f.elements.type.value,priority:f.elements.priority.value,startDate:f.elements.startDate.value,dueDate:f.elements.dueDate.value,expectedResult:f.elements.expectedResult.value.trim(),repeat:f.elements.repeat.value,assigneeUids:ids,assigneeNames:names,updatedAt:firebase.firestore.FieldValue.serverTimestamp(),updatedBy:user.uid};
    if(!data.title||!data.dueDate){msg('أدخلي اسم المهمة وتاريخ الاستحقاق.',true);return;}
    try{if(editing){await db().collection('operationTasks').doc(editing).update(data);await audit(editing,'updated');}else{data.status='new';data.createdAt=firebase.firestore.FieldValue.serverTimestamp();data.createdBy=user.uid;data.month=data.startDate.slice(0,7)||today().slice(0,7);data.isRecurringTemplate=data.repeat!=='none';data.seriesId=data.repeat!=='none'?db().collection('operationTasks').doc().id:null;const planId=data.month;await db().collection('operationPlans').doc(planId).set({month:planId,title:`خطة التشغيل ${planId}`,status:'active',updatedAt:firebase.firestore.FieldValue.serverTimestamp(),updatedBy:user.uid},{merge:true});const ref=await db().collection('operationTasks').add(data);await audit(ref.id,'created');}
      msg('تم حفظ المهمة بنجاح.');resetForm();await load();
    }catch(err){msg('تعذر حفظ المهمة: '+err.message,true);}}
  async function changeStatus(id,status,note){try{await db().collection('operationTasks').doc(id).update({status,updatedAt:firebase.firestore.FieldValue.serverTimestamp(),reviewedBy:user.uid,...(status==='completed'?{approvedAt:firebase.firestore.FieldValue.serverTimestamp()}:{})});await audit(id,status,note);msg(status==='completed'?'تم اعتماد المهمة.':'تم تحديث حالة المهمة.');await load();}catch(e){msg('تعذر تحديث الحالة: '+e.message,true);}}
  function exportCsv(){const cols=['title','department','type','priority','startDate','dueDate','status','assigneeNames'];const lines=[cols.join(','),...tasks.map(t=>cols.map(k=>'"'+String(k==='assigneeNames'?(t[k]||[]).join('، '):k==='status'?(statusNames[t[k]]||t[k]):t[k]||'').replace(/"/g,'""')+'"').join(','))];const blob=new Blob(['\ufeff'+lines.join('\n')],{type:'text/csv;charset=utf-8;'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='blue-agate-operations.csv';a.click();URL.revokeObjectURL(a.href);}
  function init(){if(!$('operations-admin-panel')||!window.firebase?.auth)return;firebase.auth().onAuthStateChanged(async u=>{if(!u)return;try{const a=await db().collection('admins').doc(u.uid).get();if(!a.exists||a.data().role!=='admin')return;user=u;setPanel();await load();}catch(e){msg(e.message,true);}});
    $('op-task-form')?.addEventListener('submit',save);$('op-task-reset')?.addEventListener('click',resetForm);$('op-admin-refresh')?.addEventListener('click',load);$('op-admin-search')?.addEventListener('input',render);$('op-admin-status-filter')?.addEventListener('change',render);$('op-export-csv')?.addEventListener('click',exportCsv);$('op-print')?.addEventListener('click',()=>window.print());
    $('op-admin-task-list')?.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;const t=tasks.find(x=>x.id===b.dataset.edit);if(t)fillForm(t);if(b.dataset.approve)changeStatus(b.dataset.approve,'completed','اعتماد الإدارة');if(b.dataset.return)changeStatus(b.dataset.return,'needs_changes','إعادة للمسؤولة للتعديل');});
  }
  document.addEventListener('DOMContentLoaded',init);
})();

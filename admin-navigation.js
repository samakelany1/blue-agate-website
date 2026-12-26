
(() => {
 const panel=document.getElementById('admin-panel');
 if(!panel)return;
 const original=[...panel.children];
 const byHeading=(title)=>original.find(el=>el.querySelector('h2,h3')?.textContent.trim()===title);
 const groups={
  overview:[original.find(e=>e.classList.contains('dashboard-head')),original.find(e=>e.classList.contains('stats-grid'))],
  members:[byHeading('المشتركات'),document.getElementById('add-member'),document.getElementById('member-editor')],
  requests:[original.find(e=>e.classList.contains('admin-requests-card')),document.getElementById('global-streak-log-card')],
  operations:[document.getElementById('operations-admin-panel')],
  events:[document.getElementById('events-admin')],
  content:[document.getElementById('content-management-panel')],
  settings:[byHeading('المدربات'),original.find(e=>e.classList.contains('maintenance-card')),byHeading('إضافة أيام هدية لمشتركة'),byHeading('إدارة بيانات التواصل')]
 };
 const items=[['overview','الرئيسية','▦'],['members','المشتركات','♙'],['requests','الطلبات والستريك','☷'],['operations','خطة التشغيل','✓'],['events','الفعاليات والإشعارات','◷'],['content','محتوى الموقع','▤'],['settings','الإعدادات والمدربات','⚙']];
 const shell=document.createElement('div');shell.className='admin-shell';
 const nav=document.createElement('nav');nav.className='admin-nav';nav.setAttribute('aria-label','أقسام لوحة التحكم');
 const workspace=document.createElement('div');workspace.className='admin-workspace';
 panel.append(shell);shell.append(nav,workspace);
 nav.innerHTML='<div class="admin-nav-title">إدارة النادي</div>'+items.map(([key,title,icon])=>`<button type="button" data-admin-view="${key}"><span aria-hidden="true">${icon}</span>${title}</button>`).join('');
 Object.entries(groups).forEach(([key,nodes])=>nodes.filter(Boolean).forEach(node=>{node.dataset.adminGroup=key;workspace.append(node)}));
 const overview=document.createElement('section');overview.className='admin-overview';overview.dataset.adminGroup='overview';
 overview.innerHTML='<h2>وصول سريع</h2><div class="admin-shortcuts">'+items.slice(1).map(([key,title])=>`<button type="button" class="admin-shortcut" data-admin-view="${key}">${title}<small>فتح القسم</small></button>`).join('')+'</div>';
 workspace.append(overview);
 function show(key,scroll=true){
  if(!groups[key])return;
  workspace.querySelectorAll('[data-admin-group]').forEach(el=>el.classList.toggle('admin-view-hidden',el.dataset.adminGroup!==key));
  nav.querySelectorAll('button').forEach(btn=>{if(btn.dataset.adminView===key)btn.setAttribute('aria-current','page');else btn.removeAttribute('aria-current')});
  if(scroll)window.scrollTo({top:0,behavior:'smooth'});
 }
 shell.addEventListener('click',e=>{const btn=e.target.closest('[data-admin-view]');if(btn)show(btn.dataset.adminView)});
 show('overview',false);
})();

// Blue Agate - Firebase Cloud Messaging service worker.
// This file must be served from the site root as JavaScript.
self.addEventListener('notificationclick', event => {
  event.notification.close();
  let target;
  try { target = new URL(event.notification.data?.url || '/index.html', self.location.origin); }
  catch (_) { target = new URL('/index.html', self.location.origin); }
  if (target.origin !== self.location.origin) target = new URL('/index.html', self.location.origin);
  event.waitUntil((async () => {
    const clients = await self.clients.matchAll({type:'window', includeUncontrolled:true});
    const existing = clients.find(c => new URL(c.url).origin === self.location.origin);
    if (existing) {
      if (existing.url !== target.href && existing.navigate) await existing.navigate(target.href);
      return existing.focus();
    }
    return self.clients.openWindow(target.href);
  })());
});

// Try a known compatible Firebase release if the primary CDN asset fails.
// Do not use module syntax in a classic service worker.
let firebaseLoadError;
for (const version of ['10.12.5','10.12.2']) {
  try {
    importScripts('https://www.gstatic.com/firebasejs/'+version+'/firebase-app-compat.js');
    importScripts('https://www.gstatic.com/firebasejs/'+version+'/firebase-messaging-compat.js');
    if (self.firebase?.messaging) { firebaseLoadError = null; break; }
    throw new Error('Firebase Messaging unavailable');
  } catch (e) { firebaseLoadError = e; }
}
if (firebaseLoadError || !self.firebase?.messaging) {
  throw new Error('Blue Agate: Firebase Messaging failed to load: '+String(firebaseLoadError));
}
const blueAgateConfig = {
  apiKey:'AIzaSyBE1LOOUuorMDrSpBkIFcAwfuGgXvvwb-c',
  authDomain:'blue-agate-fitness.firebaseapp.com',
  projectId:'blue-agate-fitness',
  storageBucket:'blue-agate-fitness.firebasestorage.app',
  messagingSenderId:'137347457225',
  appId:'1:137347457225:web:fbbda73eefb8ab39c32d18'
};
if (!self.firebase.apps.length) self.firebase.initializeApp(blueAgateConfig);
self.firebase.messaging().onBackgroundMessage(payload => {
  // FCM displays notification payloads itself; only show data-only messages here.
  if (payload.notification) return;
  const data = payload.data || {};
  return self.registration.showNotification(data.title || 'نادي العقيق الأزرق', {
    body:data.body || 'لديك إشعار جديد',
    icon:'/icon-192.png', badge:'/icon-192.png',
    tag:data.tag || 'blue-agate-notification',
    data:{url:data.url || '/index.html'}
  });
});

// =====================================================
// Blue Agate Fitness - Firebase Push Notifications
// firebase-messaging-sw.js
// =====================================================

// التعامل مع الضغط على الإشعار
// يجب تسجيل هذا الحدث قبل تحميل مكتبات Firebase

self.addEventListener("notificationclick", (event) => {

  event.notification.close();

  const notificationData = event.notification.data || {};

  let targetUrl;

  try {

    targetUrl = new URL(
      notificationData.url || "/index.html",
      self.location.origin
    );

  } catch (error) {

    targetUrl = new URL(
      "/index.html",
      self.location.origin
    );

  }

  // منع فتح روابط خارج موقع النادي

  if (targetUrl.origin !== self.location.origin) {
    return;
  }

  event.waitUntil(

    self.clients.matchAll({
      type: "window",
      includeUncontrolled: true
    }).then(async (clients) => {

      // البحث عن نافذة مفتوحة للموقع

      const existingClient = clients.find(
        (client) =>
          client.url.startsWith(self.location.origin)
      );

      if (existingClient) {

        await existingClient.focus();

        if (existingClient.navigate) {
          await existingClient.navigate(targetUrl.href);
        }

        return;

      }

      // فتح الموقع إذا لم يكن مفتوحًا

      return self.clients.openWindow(targetUrl.href);

    })

  );

});


// =====================================================
// تحميل مكتبات Firebase
// =====================================================

try {

  importScripts(
    "https://www.gstatic.com/firebasejs/10.12.5/firebase-app-compat.js",
    "https://www.gstatic.com/firebasejs/10.12.5/firebase-messaging-compat.js"
  );

  console.log("Firebase libraries loaded successfully");

} catch (error) {

  console.error(
    "Firebase importScripts failed:",
    error
  );

  throw error;

}


// =====================================================
// إعدادات Firebase
// =====================================================

const firebaseConfig = {

  apiKey: "AIzaSyBE1LOOUuorMDrSpBkIFcAwfuGgXvvwb-c",

  authDomain:
    "blue-agate-fitness.firebaseapp.com",

  projectId:
    "blue-agate-fitness",

  storageBucket:
    "blue-agate-fitness.firebasestorage.app",

  messagingSenderId:
    "137347457225",

  appId:
    "1:137347457225:web:fbbda73eefb8ab39c32d18"

};


// =====================================================
// تشغيل Firebase
// =====================================================

if (!firebase.apps.length) {

  firebase.initializeApp(firebaseConfig);

}


// =====================================================
// استقبال الإشعارات في الخلفية
// =====================================================

const messaging = firebase.messaging();

messaging.onBackgroundMessage((payload) => {

  console.log(
    "Background notification received:",
    payload
  );

  const data = payload.data || {};

  // Firebase يعرض الإشعار تلقائيًا إذا كانت
  // الرسالة تحتوي على notification payload.
  // لا نعرض إشعارًا ثانيًا حتى لا يتكرر.

  if (payload.notification) {
    return;
  }

  const title =
    data.title || "نادي العقيق الأزرق";

  const options = {

    body:
      data.body || "لديك إشعار جديد",

    icon:
      "/icon-192.png",

    badge:
      "/icon-192.png",

    tag:
      data.tag || "blue-agate-notification",

    data: {

      url:
        data.url || "/index.html"

    },

    renotify:
      false

  };

  return self.registration.showNotification(
    title,
    options
  );

});


// =====================================================
// مراقبة أخطاء Service Worker
// =====================================================

self.addEventListener("error", (event) => {

  console.error(
    "Blue Agate Service Worker Error:",
    event.message,
    event.error
  );

});


self.addEventListener(
  "unhandledrejection",
  (event) => {

    console.error(
      "Blue Agate Service Worker Promise Error:",
      event.reason
    );

  }
);

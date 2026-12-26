// تحميل مكتبات Firebase
importScripts(
  "https://www.gstatic.com/firebasejs/10.12.5/firebase-app-compat.js",
  "https://www.gstatic.com/firebasejs/10.12.5/firebase-messaging-compat.js"
);

// إعدادات مشروع Firebase الخاص بالنادي
const firebaseConfig = {
  apiKey: "AIzaSyBE1LOOUuorMDrSpBkIFcAwfuGgXvvwb-c",
  authDomain: "blue-agate-fitness.firebaseapp.com",
  projectId: "blue-agate-fitness",
  storageBucket: "blue-agate-fitness.firebasestorage.app",
  messagingSenderId: "137347457225",
  appId: "1:137347457225:web:fbbda73eefb8ab39c32d18"
};

// تشغيل Firebase
if (!firebase.apps.length) {
  firebase.initializeApp(firebaseConfig);
}

// استقبال الإشعارات في الخلفية
const messaging = firebase.messaging();

messaging.onBackgroundMessage((payload) => {
  const data = payload.data || {};

  return self.registration.showNotification(
    data.title || "نادي العقيق الأزرق",
    {
      body: data.body || "لديك إشعار جديد",
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      data: {
        url: data.url || "/index.html"
      }
    }
  );
});

// فتح الموقع عند الضغط على الإشعار
self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const url = new URL(
    event.notification.data?.url || "/index.html",
    self.location.origin
  );

  if (url.origin !== self.location.origin) {
    return;
  }

  event.waitUntil(
    self.clients.matchAll({
      type: "window",
      includeUncontrolled: true
    }).then((clients) => {
      const existingClient = clients.find(
        (client) => client.url === url.href
      );

      if (existingClient) {
        return existingClient.focus();
      }

      return self.clients.openWindow(url.href);
    })
  );
});

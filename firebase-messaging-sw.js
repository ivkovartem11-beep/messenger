importScripts('https://www.gstatic.com/firebasejs/9.23.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/9.23.0/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: "AIzaSyC8JSPKoofqlqdg5ie3-7kBoD7uTpPxufI",
  authDomain: "messenger-16f8e.firebaseapp.com",
  projectId: "messenger-16f8e",
  storageBucket: "messenger-16f8e.firebasestorage.app",
  messagingSenderId: "719773454393",
  appId: "1:719773454393:web:d3e36f5756de9bdea9fde8"
});

const messaging = firebase.messaging();

// Это сработает, когда придет пуш-уведомление (даже если сайт закрыт)
messaging.onBackgroundMessage((payload) => {
  console.log('[SW] Получено фоновое сообщение:', payload);
  
  const notificationTitle = payload.notification?.title || 'Новое сообщение';
  const notificationOptions = {
    body: payload.notification?.body || 'У тебя новое сообщение в мессенджере',
    icon: '/icon.png' // Можешь потом добавить картинку
  };

  self.registration.showNotification(notificationTitle, notificationOptions);
});

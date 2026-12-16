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

// Обработка push, когда приложение в фоне или закрыто
messaging.onBackgroundMessage((payload) => {
  const { title, body, icon } = payload.notification || {};
  self.registration.showNotification(title || 'Новое сообщение', {
    body: body || '',
    icon: icon || '/icon.png',
    badge: '/badge.png',
    data: payload.data || {}
  });
});

// Клик по уведомлению — открыть приложение
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(clients.openWindow('/'));
});

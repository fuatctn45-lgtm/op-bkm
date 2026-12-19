/* eslint-disable no-undef */
/* Firebase Cloud Messaging Background Push Service Worker (Bakim Takip) */
importScripts('https://www.gstatic.com/firebasejs/11.6.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/11.6.0/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: 'AIzaSyAEqlYUevIJCcLrJa-05MXx5ik-QFouq9o',
  authDomain: 'arizabildirim-89dfa.firebaseapp.com',
  projectId: 'arizabildirim-89dfa',
  storageBucket: 'arizabildirim-89dfa.firebasestorage.app',
  messagingSenderId: '106785239667',
  appId: '1:106785239667:web:ca2fda0cd262550d537006',
});

var messaging = firebase.messaging();

messaging.onBackgroundMessage(function (payload) {
  // If payload contains a 'notification' object, the FCM Web SDK / browser
  // already automatically displays it. Calling showNotification here causes
  // duplicate (double) notifications on screen.
  if (payload && payload.notification && (payload.notification.title || payload.notification.body)) {
    return Promise.resolve();
  }

  var data = (payload && payload.data) || {};
  var targetTab = data.tab || '';
  var isTeamChat = data.type === 'team_chat' || targetTab === 'chat';
  var title = data.title || (isTeamChat ? 'Sistem Mesajı' : 'Arıza Bildirimi');
  var body = data.body || (isTeamChat ? 'Sohbet alanında yeni mesaj var.' : 'Müdahale etmek için uygulamayı açın.');
  var tag = data.tag || (isTeamChat ? 'ekip-sohbeti-' + Date.now() : data.faultId || 'bakim-takip-ariza');

  // Resolve base app URL cleanly for both root (/) and GitHub Pages (/op-bkm/)
  var baseScope = self.registration.scope.replace(/firebase-cloud-messaging-push-scope\/?$/, '');
  var iconUrl = baseScope + 'notification-icon.png?v=akg3';
  var badgeUrl = baseScope + 'notification-badge.png?v=akg3';

  var targetUrl = data.url || (targetTab ? baseScope + '?tab=' + encodeURIComponent(targetTab) : baseScope);

  return self.registration.showNotification(title, {
    body: body,
    icon: iconUrl,
    badge: badgeUrl,
    tag: tag,
    renotify: isTeamChat,
    requireInteraction: true,
    vibrate: [250, 100, 250, 100, 400],
    data: {
      url: targetUrl,
      faultId: data.faultId || '',
      tab: targetTab,
      type: data.type || '',
    },
  });
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  var baseScope = self.registration.scope.replace(/firebase-cloud-messaging-push-scope\/?$/, '');
  var notifData = (event.notification && event.notification.data) || {};
  var targetTab = notifData.tab || '';
  var targetUrl = notifData.url || (targetTab ? baseScope + '?tab=' + encodeURIComponent(targetTab) : baseScope);

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (windowClients) {
      for (var i = 0; i < windowClients.length; i++) {
        var client = windowClients[i];
        if (client.url && client.url.indexOf(baseScope) === 0 && 'focus' in client) {
          if (targetTab && typeof client.postMessage === 'function') {
            client.postMessage({ type: 'OPEN_TAB', tab: targetTab });
          }
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});

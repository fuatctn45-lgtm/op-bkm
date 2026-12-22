/* eslint-disable no-undef */
/* Firebase Cloud Messaging Background Push Service Worker (Bakim Takip) */

self.addEventListener('install', function () {
  self.skipWaiting();
});

self.addEventListener('activate', function (event) {
  event.waitUntil(self.clients.claim());
});

function resolveAppBaseScope() {
  var raw = (self.registration && self.registration.scope) || self.location.origin + '/';
  var cleaned = raw.replace(/firebase-cloud-messaging-push-scope\/?$/, '');
  return cleaned.charAt(cleaned.length - 1) === '/' ? cleaned : cleaned + '/';
}

function extractNotificationMeta(notification) {
  var notifData = (notification && notification.data) || {};
  var fcmMsg = notifData.FCM_MSG || {};
  var fcmData = fcmMsg.data || {};
  var fcmOptions = fcmMsg.fcmOptions || {};
  var fcmNotif = fcmMsg.notification || {};

  var targetTab = notifData.tab || fcmData.tab || '';
  if (!targetTab && (notifData.type === 'team_chat' || fcmData.type === 'team_chat')) {
    targetTab = 'chat';
  }
  var faultId = notifData.faultId || fcmData.faultId || '';
  var rawUrl =
    notifData.url ||
    fcmData.url ||
    fcmOptions.link ||
    fcmNotif.click_action ||
    '';

  return {
    tab: targetTab,
    faultId: faultId,
    rawUrl: rawUrl,
  };
}

function resolveTargetUrl(baseScope, meta) {
  var fallback = meta.tab
    ? baseScope + '?tab=' + encodeURIComponent(meta.tab)
    : baseScope;
  if (!meta.rawUrl) return fallback;
  try {
    var parsed = new URL(meta.rawUrl, baseScope);
    if (parsed.origin === self.location.origin) {
      if (meta.tab && !parsed.searchParams.get('tab')) {
        parsed.searchParams.set('tab', meta.tab);
      }
      return parsed.href;
    }
  } catch (e) {
    // Fall back to baseScope if rawUrl cannot be parsed
  }
  return fallback;
}

// Register notificationclick BEFORE loading Firebase Messaging SDK so Android Chrome
// always runs our click handler without Firebase compat SDK dropping or racing it.
self.addEventListener('notificationclick', function (event) {
  if (typeof event.stopImmediatePropagation === 'function') {
    event.stopImmediatePropagation();
  }
  event.notification.close();

  var baseScope = resolveAppBaseScope();
  var baseScopeNoSlash = baseScope.replace(/\/+$/, '');
  var meta = extractNotificationMeta(event.notification);
  var targetUrl = resolveTargetUrl(baseScope, meta);

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then(function (windowClients) {
        var matchedClient = null;
        for (var i = 0; i < windowClients.length; i++) {
          var client = windowClients[i];
          if (!client || !client.url) continue;
          var matchesBase =
            client.url.indexOf(baseScope) === 0 ||
            client.url === baseScopeNoSlash ||
            client.url.indexOf(baseScopeNoSlash + '?') === 0 ||
            client.url.indexOf(baseScopeNoSlash + '#') === 0;
          if (matchesBase) {
            matchedClient = client;
            if (client.focused || client.visibilityState === 'visible') {
              break;
            }
          }
        }

        if (!matchedClient) {
          for (var j = 0; j < windowClients.length; j++) {
            var anyClient = windowClients[j];
            if (anyClient && anyClient.url && anyClient.url.indexOf(self.location.origin) === 0) {
              matchedClient = anyClient;
              break;
            }
          }
        }

        if (matchedClient) {
          var openPayload = {
            type: 'OPEN_TAB',
            tab: meta.tab || 'faults',
            faultId: meta.faultId || '',
          };
          if (typeof matchedClient.postMessage === 'function') {
            try {
              matchedClient.postMessage(openPayload);
            } catch (e) {
              // Ignore postMessage failure
            }
          }

          if (typeof matchedClient.focus === 'function') {
            return matchedClient
              .focus()
              .then(function (focusedClient) {
                var activeClient = focusedClient || matchedClient;
                if (activeClient && typeof activeClient.postMessage === 'function') {
                  try {
                    activeClient.postMessage(openPayload);
                  } catch (e) {
                    // Ignore postMessage failure
                  }
                }
                if (!focusedClient && self.clients.openWindow) {
                  return self.clients.openWindow(targetUrl);
                }
                return activeClient;
              })
              .catch(function () {
                if (self.clients.openWindow) {
                  return self.clients.openWindow(targetUrl);
                }
                return undefined;
              });
          }
        }

        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      })
      .catch(function () {
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      }),
  );
});

var messaging = null;
try {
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

  messaging = firebase.messaging();
} catch (e) {
  messaging = null;
}

if (messaging) messaging.onBackgroundMessage(function (payload) {
  // If payload contains a 'notification' object, the FCM Web SDK / browser
  // already automatically displays it. Calling showNotification here causes
  // duplicate (double) notifications on screen.
  if (payload && payload.notification && (payload.notification.title || payload.notification.body)) {
    return Promise.resolve();
  }

  var data = (payload && payload.data) || {};
  var targetTab = data.tab || '';
  var isTeamChat = data.type === 'team_chat' || targetTab === 'chat';
  var rawMachine = String(data.machine || '').trim();
  var rawJobType = String(data.jobType || '').trim();
  var normJob = rawJobType.toLocaleUpperCase('tr-TR');
  var dot = '🔵';
  if (normJob.indexOf('ELEKTRİK') !== -1 || normJob.indexOf('ELEKTRIK') !== -1) dot = '🟡';
  else if (normJob.indexOf('MEKANİK') !== -1 || normJob.indexOf('MEKANIK') !== -1) dot = '🔵';
  else if (normJob.indexOf('GÜVENL') !== -1 || normJob.indexOf('GUVENL') !== -1 || normJob.indexOf('İSG') !== -1 || normJob.indexOf('ISG') !== -1) dot = '🔴';
  else if (normJob.indexOf('PLANLI') !== -1) dot = '🟠';
  else if (normJob.indexOf('TEKRAR') !== -1 || normJob.indexOf('EKRAR') !== -1) dot = '🟣';
  else if (normJob.indexOf('HAKKINDA') !== -1 || normJob.indexOf('BAKIM HAK') !== -1) dot = '⚪';
  var defaultFaultTitle = rawMachine ? dot + ' ' + rawMachine.toLocaleUpperCase('tr-TR') : 'Arıza Bildirimi';
  var defaultFaultBody = rawJobType ? rawJobType.toLocaleUpperCase('tr-TR') : 'Yeni arıza geldi.';
  var title = data.title || (isTeamChat ? 'Sistem Mesajı' : defaultFaultTitle);
  var body = data.body || (isTeamChat ? 'Sistem mesajı geldi.' : defaultFaultBody);
  var tag = data.tag || (isTeamChat ? 'ekip-sohbeti-' + Date.now() : data.faultId || 'bakim-takip-ariza');

  // Resolve base app URL cleanly for both root (/) and GitHub Pages (/op-bkm/)
  var baseScope = resolveAppBaseScope();
  var iconUrl = baseScope + 'notification-icon.png?v=akg3';
  var badgeUrl = baseScope + 'notification-badge.png?v=akg3';

  var targetUrl = resolveTargetUrl(baseScope, {
    tab: targetTab,
    faultId: data.faultId || '',
    rawUrl: data.url || '',
  });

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

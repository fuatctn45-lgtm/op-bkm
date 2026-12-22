/* eslint-disable no-undef */
/* Workbox PWA Service Worker Notification Click Handler (Bakim Takip) */

self.addEventListener('notificationclick', function (event) {
  event.notification.close();

  var rawScope = (self.registration && self.registration.scope) || self.location.origin + '/';
  var baseScope = rawScope.charAt(rawScope.length - 1) === '/' ? rawScope : rawScope + '/';
  var baseScopeNoSlash = baseScope.replace(/\/+$/, '');

  var notifData = (event.notification && event.notification.data) || {};
  var fcmMsg = notifData.FCM_MSG || {};
  var fcmData = fcmMsg.data || {};
  var fcmOptions = fcmMsg.fcmOptions || {};

  var targetTab = notifData.tab || fcmData.tab || '';
  if (!targetTab && (notifData.type === 'team_chat' || fcmData.type === 'team_chat')) {
    targetTab = 'chat';
  }
  var faultId = notifData.faultId || fcmData.faultId || '';
  var rawUrl = notifData.url || fcmData.url || fcmOptions.link || '';

  var targetUrl = targetTab
    ? baseScope + '?tab=' + encodeURIComponent(targetTab)
    : baseScope;

  if (rawUrl) {
    try {
      var parsed = new URL(rawUrl, baseScope);
      if (parsed.origin === self.location.origin) {
        if (targetTab && !parsed.searchParams.get('tab')) {
          parsed.searchParams.set('tab', targetTab);
        }
        targetUrl = parsed.href;
      }
    } catch (e) {
      // Keep fallback targetUrl
    }
  }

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
            tab: targetTab || 'faults',
            faultId: faultId,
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

/* Steadfast partner app: shows alerts pushed by the server, even when the page is closed. */
'use strict';
importScripts('/i18n.js');

self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (event) { event.waitUntil(self.clients.claim()); });

self.addEventListener('push', function (event) {
  var data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = {}; }
  var alert = data.alert;
  if (!alert || !alert.kind) return;
  var lang = data.lang === 'ar' ? 'ar' : 'en';
  var i18n = self.SteadfastI18n;
  var body = alert.severity === 'urgent' ? i18n.t(lang, 'alert.tip') : '';
  event.waitUntil(
    self.registration.showNotification(i18n.alertText(lang, alert), {
      body: body,
      lang: lang,
      dir: lang === 'ar' ? 'rtl' : 'ltr',
      icon: '/icon.svg',
      badge: '/icon.svg',
      tag: alert.deviceId + ':' + alert.kind,
      renotify: alert.severity === 'urgent',
      requireInteraction: alert.kind === 'request',
      data: { url: '/#device=' + encodeURIComponent(alert.deviceId) },
    })
  );
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  var url = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
      for (var i = 0; i < list.length; i++) {
        if ('focus' in list[i]) { list[i].navigate(url); return list[i].focus(); }
      }
      return self.clients.openWindow(url);
    })
  );
});

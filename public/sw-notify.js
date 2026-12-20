/* Importado pelo service worker gerado: abre o app na conversa ao tocar na notificação. */
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || self.registration.scope;
  event.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const c of all) {
        if (c.url.startsWith(self.registration.scope)) {
          await c.focus();
          c.postMessage({ type: "open-url", url });
          return;
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});

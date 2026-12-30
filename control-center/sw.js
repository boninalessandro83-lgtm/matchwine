// Scope: /control-center/ only. Never cache administrative pages, API
// responses, authentication requests, covers or personal data.
self.addEventListener("install",event=>event.waitUntil(self.skipWaiting()));
self.addEventListener("activate",event=>event.waitUntil(self.clients.claim()));
self.addEventListener("fetch",event=>{
  // The dashboard deliberately has no offline access to authenticated data.
  // Leave navigation untouched to preserve its mode and OAuth redirects.
  if(event.request.mode==="navigate")return;
  event.respondWith(fetch(event.request,{cache:"no-store"}));
});

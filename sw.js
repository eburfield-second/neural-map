// An earlier version of this app kept an offline copy through this file, and the Home Screen app could open to a blank page.
// This version removes itself and that copy. Safari's own cache and the saved map in phone.js remain.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(caches.delete("brain-shell").then(() => self.registration.unregister())));

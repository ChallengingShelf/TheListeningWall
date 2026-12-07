/* =====================================================================
   THE LISTENING WALL — sw.js (service worker: install + offline)

   Keeps a copy of the site on the visitor's device so it opens without a
   connection and can be added to a phone's home screen.

   - Pages, scripts and styles: always fetched fresh when online (so your
     uploads show up straight away); the saved copy is used offline.
   - Cover photos, textures and icons: shown from the saved copy at once,
     then refreshed in the background.
   - Only this site's own files are ever stored: requests to other sites
     (Spotify links) pass straight through, untouched and unsaved.
   - Only complete, successful answers are saved (no errors, no
     redirects, no partial files), and the photo store has a size limit.
   - Nothing is sent anywhere.
   ===================================================================== */

"use strict";

/* ------------------------------------------------------------------ */
/* 1. Settings                                                         */
/* ------------------------------------------------------------------ */

// Change the number to throw away every saved copy (rarely needed: code is always fetched fresh)
const CACHE_VERSION = "v4";
const CACHE_NAME_PREFIX = "listening-wall-";
const SITE_CACHE_NAME = `${CACHE_NAME_PREFIX}site-${CACHE_VERSION}`;
const PHOTO_CACHE_NAME = `${CACHE_NAME_PREFIX}photos-${CACHE_VERSION}`;

// Saved when the service worker installs, so the site opens offline even before it's browsed
const SITE_FILES = [
    "./",
    "index.html",
    "styles.css",
    "theme.js",
    "config.js",
    "albums.js",
    "app.js",
    "favicon.svg",
    "manifest.webmanifest",
    "textures/wood-grain.jpg",
    "textures/wood-grain-vertical.jpg",
    "icons/icon-192.png",
    "icons/apple-touch-icon.png",
    "fonts/instrument-serif-latin-400-normal.woff2",
    "fonts/instrument-serif-latin-400-italic.woff2",
    "fonts/archivo-narrow-latin-400-normal.woff2",
    "fonts/archivo-narrow-latin-500-normal.woff2",
    "fonts/archivo-narrow-latin-600-normal.woff2",
    "fonts/archivo-narrow-latin-700-normal.woff2",
];

const PHOTO_PATTERN = /\.(?:jpe?g|png|webp|gif|avif|svg)$/i;
// Most photos kept on a device (a 73-CD collection uses about 150); the oldest go first
const PHOTO_CACHE_LIMIT = 600;

/* ------------------------------------------------------------------ */
/* 2. Install + tidy up old copies                                     */
/* ------------------------------------------------------------------ */

self.addEventListener("install", (InstallEvent) => {
    InstallEvent.waitUntil((async () => {
        const SiteCache = await caches.open(SITE_CACHE_NAME);
        // One missing file shouldn't stop the rest being saved
        await Promise.allSettled(SITE_FILES.map((FilePath) => SiteCache.add(new Request(FilePath, { cache: "reload" }))));
        await self.skipWaiting();
    })());
});

self.addEventListener("activate", (ActivateEvent) => {
    ActivateEvent.waitUntil((async () => {
        const CacheNames = await caches.keys();
        await Promise.all(CacheNames
            .filter((CacheName) => CacheName.startsWith(CACHE_NAME_PREFIX) && CacheName !== SITE_CACHE_NAME && CacheName !== PHOTO_CACHE_NAME)
            .map((CacheName) => caches.delete(CacheName)));
        await self.clients.claim();
    })());
});

/* ------------------------------------------------------------------ */
/* 3. Answering requests                                               */
/* ------------------------------------------------------------------ */

// Only a complete, successful answer from this site itself
function IsWorthSaving(NetworkResponse) {
    return Boolean(NetworkResponse) && NetworkResponse.status === 200 && NetworkResponse.type === "basic" && !NetworkResponse.redirected;
}

async function TrimPhotoCache(PhotoCache) {
    const SavedRequests = await PhotoCache.keys();
    const ExtraCount = SavedRequests.length - PHOTO_CACHE_LIMIT;
    for (let RequestIndex = 0; RequestIndex < ExtraCount; RequestIndex++) await PhotoCache.delete(SavedRequests[RequestIndex]);
}

// Fresh from the network; the saved copy if there's no connection
async function NetworkFirst(IncomingRequest, IsPageRequest) {
    const SiteCache = await caches.open(SITE_CACHE_NAME);
    try {
        const NetworkResponse = await fetch(IncomingRequest);
        if (IsWorthSaving(NetworkResponse)) SiteCache.put(IncomingRequest, NetworkResponse.clone());
        return NetworkResponse;
    } catch (NetworkError) {
        const SavedResponse = await SiteCache.match(IncomingRequest, { ignoreSearch: true });
        if (SavedResponse) return SavedResponse;
        if (IsPageRequest) {
            const SavedPage = await SiteCache.match("index.html") || await SiteCache.match("./");
            if (SavedPage) return SavedPage;
        }
        throw NetworkError;
    }
}

// The saved copy straight away (photos rarely change), refreshed in the background
async function SavedThenRefresh(IncomingRequest, CacheName) {
    const PhotoCache = await caches.open(CacheName);
    const SavedResponse = await PhotoCache.match(IncomingRequest);
    const NetworkUpdate = fetch(IncomingRequest)
        .then((NetworkResponse) => {
            if (IsWorthSaving(NetworkResponse)) PhotoCache.put(IncomingRequest, NetworkResponse.clone()).then(() => TrimPhotoCache(PhotoCache));
            return NetworkResponse;
        })
        .catch(() => null);
    if (SavedResponse) return SavedResponse;
    const NetworkResponse = await NetworkUpdate;
    return NetworkResponse || Response.error();
}

self.addEventListener("fetch", (FetchEvent) => {
    const IncomingRequest = FetchEvent.request;
    if (IncomingRequest.method !== "GET" || IncomingRequest.headers.has("range")) return;
    const RequestUrl = new URL(IncomingRequest.url);
    // Only this site's own files, inside the site's folder; everything else goes straight through
    if (RequestUrl.origin !== self.location.origin || !RequestUrl.pathname.startsWith(new URL(self.registration.scope).pathname)) return;

    if (IncomingRequest.mode === "navigate") {
        FetchEvent.respondWith(NetworkFirst(IncomingRequest, true));
        return;
    }
    if (PHOTO_PATTERN.test(RequestUrl.pathname)) {
        FetchEvent.respondWith(SavedThenRefresh(IncomingRequest, PHOTO_CACHE_NAME));
        return;
    }
    FetchEvent.respondWith(NetworkFirst(IncomingRequest, false));
});

/* =====================================================================
   THE LISTENING WALL — sw.js (service worker: install + offline)

   Keeps a copy of the site on the visitor's device so it opens without a
   connection and can be added to a phone's home screen.

   - Pages, scripts and styles: fetched fresh when online (so your uploads
     show up straight away); the saved copy is used offline, or if the
     connection is too slow to answer within a few seconds.
   - Cover photos, textures and icons: shown from the saved copy at once.
     A saved photo is checked for a newer version at most once a day, so
     a visit doesn't re-download the whole collection.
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
const CACHE_VERSION = "v6";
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
    "icons/favicon-32.png",
    "icons/favicon-48.png",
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
// Most photos kept on a device (a 77-CD collection uses about 230); the oldest go first
const PHOTO_CACHE_LIMIT = 600;
// How long a saved photo is trusted before it is checked again (in the background)
const PHOTO_RECHECK_MS = 24 * 60 * 60 * 1000;
// How long to wait for the network before using the saved copy of a page, script or style
const NETWORK_WAIT_MS = 3000;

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

// Fresh from the network; the saved copy if there's no connection or it's too slow to answer
async function NetworkFirst(IncomingRequest, IsPageRequest) {
    const SiteCache = await caches.open(SITE_CACHE_NAME);
    const NetworkAnswer = fetch(IncomingRequest).then((NetworkResponse) => {
        if (IsWorthSaving(NetworkResponse)) SiteCache.put(IncomingRequest, NetworkResponse.clone());
        return NetworkResponse;
    });
    NetworkAnswer.catch(() => { /* handled below; this stops a late failure being reported as unhandled */ });
    try {
        const SlowNetwork = new Promise((Resolve, Reject) => setTimeout(async () => {
            // Too slow: use the saved copy if there is one (the fresh one is still saved when it arrives)
            const SavedResponse = await SiteCache.match(IncomingRequest, { ignoreSearch: true });
            if (SavedResponse) Resolve(SavedResponse);
        }, NETWORK_WAIT_MS));
        return await Promise.race([NetworkAnswer, SlowNetwork]);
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

function FetchAndSavePhoto(IncomingRequest, PhotoCache) {
    return fetch(IncomingRequest)
        .then((NetworkResponse) => {
            if (IsWorthSaving(NetworkResponse)) PhotoCache.put(IncomingRequest, NetworkResponse.clone()).then(() => TrimPhotoCache(PhotoCache));
            return NetworkResponse;
        })
        .catch(() => null);
}

// When the saved copy was fetched (the server's Date header), so it can be rechecked now and then
function GetSavedAgeMs(SavedResponse) {
    const SavedAt = Date.parse(SavedResponse.headers.get("date") || "");
    return Number.isNaN(SavedAt) ? Infinity : Date.now() - SavedAt;
}

// The saved copy straight away (photos rarely change); checked for a newer one once a day at most
async function SavedThenRefresh(IncomingRequest, CacheName) {
    const PhotoCache = await caches.open(CacheName);
    const SavedResponse = await PhotoCache.match(IncomingRequest);
    if (SavedResponse) {
        if (GetSavedAgeMs(SavedResponse) > PHOTO_RECHECK_MS) FetchAndSavePhoto(IncomingRequest, PhotoCache);
        return SavedResponse;
    }
    const NetworkResponse = await FetchAndSavePhoto(IncomingRequest, PhotoCache);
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

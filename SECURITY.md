# Security

## Reporting a problem

Please report security problems **privately**, not in a public issue:
use **Security → Report a vulnerability** on this repository
(<https://github.com/ChallengingShelf/TheListeningWall/security/advisories/new>).

Include what you found, where, and the steps to see it. You'll get a reply as soon as possible,
and credit in the fix if you'd like it. Please give a reasonable time to fix a problem before
talking about it publicly, and don't access anyone else's data or disrupt the site while testing.

## How the site is built to be safe

The Listening Wall is a static site: no server code, no database, no accounts, no forms, no cookies
and no analytics. It collects nothing about visitors.

- **Content Security Policy** (in `index.html`, as GitHub Pages can't send headers): every file must come
  from the site itself; scripts only from its own `.js` files; no inline scripts, frames, plugins, forms,
  `<base>` changes or plain-http requests.
- **Trusted Types** are required, and the code never turns text into HTML: everything from `albums.js` and
  `config.js` is shown with `textContent`, so a title can't become code.
- **Links and paths are checked** before use: Spotify links must be real `https://open.spotify.com/` addresses;
  photo and texture paths must be plain files on this site (no web addresses, no `javascript:` or `data:`, no `../`).
  Settings that pick from a list fall back to the default if they don't match.
- **No third parties**: the fonts are served from the site itself (`fonts/`), so visitor details aren't sent to a
  font company. Links out open in a new tab with `noopener noreferrer`, and the page sends no referrer.
- **Offline copy** (`sw.js`): stores only the site's own, complete, successful files, never anything from another
  site, with a size limit on photos.
- **Stored on the visitor's device**: only the day / night choice (`localStorage`), checked against the two
  allowed values when read.
- **Photos**: cover photos carry no location or camera data. Remove it from new photos before uploading
  (on a phone: share or export with location off; on Windows: *Properties → Details → Remove Properties*).

## Limits of a static host

GitHub Pages can't send HTTP security headers, so these can't be set: `frame-ancestors` / `X-Frame-Options`
(stopping other sites framing this one), `Permissions-Policy` and HSTS preload. The site has no logins or actions
worth tricking someone into, so framing is low risk. GitHub Pages already serves everything over HTTPS.

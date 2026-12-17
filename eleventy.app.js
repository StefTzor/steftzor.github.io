/**
 * The signed-in app at app.tzortzoglou.eu.
 *
 * A second Eleventy config rather than more pages in the first one, because the two sites are
 * deployed to different places by different pipelines: tzortzoglou.eu is static on GitHub Pages,
 * this is a container on the VPS. Everything they must agree about - cache-busting, the CSP
 * transform, the icon shortcode, the fonts and the stylesheet - comes from eleventy.common.js,
 * so there is exactly one copy of each.
 *
 * The auth pages live HERE and not on the public site. Browser auth state is per-origin, so a
 * login at tzortzoglou.eu would not be a login at app.tzortzoglou.eu; splitting them across two
 * origins breaks sign-in rather than merely being untidy.
 *
 *   npm run build:app   ->  _app/
 */
const shared = require("./eleventy.common");

module.exports = function (eleventyConfig) {
  shared(eleventyConfig, {
    cspOverrides: {
      // Still no third-party analytics host here. The app IS counted now - see
      // app/scripts/hit.js - but it is counted by the API this app already talks to, so nothing
      // behind the login phones out to anywhere it did not already go and connect-src below is
      // unchanged. The rule that kept GoatCounter out was never "do not count"; it was "do not
      // let a page behind a login report to a host that has no other business with it".
      "script-src": ["'self'", "https://www.gstatic.com"],
      // tiles.openfreemap.org is the basemap: the style document, the vector tiles, the glyph
      // ranges and the sprite metadata all come from that one origin, and all of them are fetched
      // rather than loaded as elements. The browser reaches both tile hosts directly rather than
      // through the API - because tiles are requested one per tile as you pan, and proxying them
      // would mean serving them.
      //
      // tiles.maps.eox.at is the satellite basemap, offered behind a toggle on /f1/ and /world/. It is
      // listed in BOTH connect-src and img-src for the same reason the other one is: MapLibre
      // decides for itself whether a raster tile arrives through fetch or as an image element,
      // and which it picks is a function of the browser rather than of this code. Allowing one
      // and not the other produces a map that works in some browsers.
      //
      // These two are the only TILE hosts, and the only entries on the upstream list the browser
      // fetches for itself rather than through the API. **Not the only third parties**, which is
      // what this comment claimed twice before getting it right: gstatic serves the Firebase
      // modules four lines above in script-src, and the three googleapis hosts in this very array
      // are talked to from the page - a host proxied through the API would never need to be in a
      // browser's CSP at all, so their presence here is the proof. They are documented in
      // /privacy/ 3 and 5; it is only the upstream list they are absent from.
      //
      // Adding the second tile host is why /privacy/ 3.3 and /cookies/ 4 both grew a row: a
      // request this code cannot make on a reader's behalf is one they can only learn about by
      // being told.
      "connect-src": ["'self'", "https://api.tzortzoglou.eu",
        "https://identitytoolkit.googleapis.com", "https://securetoken.googleapis.com",
        "https://firestore.googleapis.com", "https://tiles.openfreemap.org",
        "https://tiles.maps.eox.at"],
      // blob: because the private view fetches its photos over an authenticated request and
      // renders them from createObjectURL - a blob: URL is not covered by 'self', so without
      // this the images are blocked and the page looks broken for the one person it is for.
      // The basemap host serves the sprite sheet and a shaded-relief raster layer as images.
      "img-src": ["'self'", "data:", "blob:", "https://tiles.openfreemap.org",
        "https://tiles.maps.eox.at"],
      // MapLibre renders in a Worker, and there was no worker-src directive at all before this -
      // which means workers fell back to default-src 'self' and the blob: path was blocked.
      // 'self' covers the module worker it loads as a sibling of /vendor/maplibre-gl.mjs; blob:
      // covers the fallback it constructs when that URL is not usable. Both, because which one
      // runs is the library's decision and not ours.
      "worker-src": ["'self'", "blob:"],
    },
  });

  // MapLibre, self-hosted, exactly as the fonts and the icons are. A CDN would put a third party
  // in script-src on every page that draws a map, and this repo spent a whole pass removing the
  // last of those. Copied as a directory because the four files must stay siblings: the library
  // resolves its worker as `new URL('./maplibre-gl-worker.mjs', import.meta.url)`, so renaming or
  // flattening any of them breaks it at runtime and not at build time.
  eleventyConfig.addPassthroughCopy("vendor");

  eleventyConfig.addPassthroughCopy({
    "app/scripts/auth.js": "scripts/auth.js",
    "app/scripts/action.js": "scripts/action.js",
    "app/scripts/signed-out.js": "scripts/signed-out.js",
    "app/scripts/profile.js": "scripts/profile.js",
    "app/scripts/contact-widget.js": "scripts/contact-widget.js",
    "app/scripts/palette.js": "scripts/palette.js",
    "app/scripts/departures.js": "scripts/departures.js",
    "app/scripts/transit.js": "scripts/transit.js",
    "app/scripts/stop-format.js": "scripts/stop-format.js",
    "app/scripts/rows.js": "scripts/rows.js",
    "app/scripts/f1.js": "scripts/f1.js",
    "app/scripts/f1-page.js": "scripts/f1-page.js",
    "app/scripts/f1-teams.js": "scripts/f1-teams.js",
    "scripts/chrome.js": "scripts/chrome.js",
    "app/scripts/shell.js": "scripts/shell.js",
    "app/scripts/api-base.js": "scripts/api-base.js",
    "app/scripts/hit.js": "scripts/hit.js",
    "app/scripts/forms.js": "scripts/forms.js",
    "app/scripts/email.js": "scripts/email.js",
    "app/scripts/app.js": "scripts/app.js",
    "app/scripts/queues.js": "scripts/queues.js",
    "app/scripts/sky-phase.js": "scripts/sky-phase.js",
    "app/scripts/stop-search.js": "scripts/stop-search.js",
    "app/scripts/private.js": "scripts/private.js",
    "app/scripts/admin-status.js": "scripts/admin-status.js",
    "app/scripts/admin-accounts.js": "scripts/admin-accounts.js",
    "app/scripts/admin-account.js": "scripts/admin-account.js",
    "app/scripts/admin-overview.js": "scripts/admin-overview.js",
    "app/scripts/admin-analytics.js": "scripts/admin-analytics.js",
    "app/scripts/admin-health.js": "scripts/admin-health.js",
    "app/scripts/health-state.js": "scripts/health-state.js",
    "app/scripts/admin-ops.js": "scripts/admin-ops.js",
    "app/scripts/ops-state.js": "scripts/ops-state.js",
    "app/scripts/admin-webhooks.js": "scripts/admin-webhooks.js",
    "app/scripts/admin-chat.js": "scripts/admin-chat.js",
    "app/scripts/sports.js": "scripts/sports.js",
    "app/scripts/sports-today.js": "scripts/sports-today.js",
    "app/scripts/sports-common.js": "scripts/sports-common.js",
    "app/scripts/sports-league.js": "scripts/sports-league.js",
    "app/scripts/admin-data.js": "scripts/admin-data.js",
    "app/scripts/admin-erasure.js": "scripts/admin-erasure.js",
    "app/scripts/map.js": "scripts/map.js",
    "app/scripts/live-buses.js": "scripts/live-buses.js",
    "app/scripts/live-buses-core.js": "scripts/live-buses-core.js",
    "app/scripts/world.js": "scripts/world.js",
    "app/scripts/world-core.js": "scripts/world-core.js",
    "app/scripts/world-icons.js": "scripts/world-icons.js",
    "app/scripts/world-pano.js": "scripts/world-pano.js",
    "app/scripts/world-home.js": "scripts/world-home.js",
    "app/scripts/docs.js": "scripts/docs.js",
    "app/scripts/admin-messages.js": "scripts/admin-messages.js",
    "app/scripts/admin-invites.js": "scripts/admin-invites.js",
    "app/scripts/chat.js": "scripts/chat.js",
    "app/scripts/remember.js": "scripts/remember.js",
  });

  // Generated when the container starts, by docker/10-firebase-config.sh.
  eleventyConfig.ignores.add("app/scripts/firebase-config.js");

  return {
    dir: {
      input: "app/pages",
      // Both resolve relative to dir.input, so both need to climb out of it - and they climb
      // to the project root, not to app/, because the chrome is shared with the public site and
      // there is one copy of it. Getting this wrong fails silently: the layout is simply never
      // found and the page renders bare.
      includes: "../../_includes",
      layouts: "../../_includes",
      output: "_app",
    },
    pathPrefix: "/",
  };
};

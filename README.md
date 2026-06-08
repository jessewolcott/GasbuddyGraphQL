# GasBuddy GraphQL Dashboard

A local dashboard for exploring GasBuddy's (undocumented) GraphQL API at
`https://www.gasbuddy.com/graphql`: build/run queries, inspect the JSON
response and its inferred shape, map fields onto **station name, address,
Regular/Midgrade/Premium prices, distance and last-updated timestamps**, and
save favorite queries for reuse in scripts or Home Assistant.

## Run it

```
npm install
npm start
```

Then open **http://localhost:4488**. Everything (proxy, favorites, your
connection settings) runs on your machine — nothing is sent anywhere except to
GasBuddy itself.

## ⚠️ Important: getting real price data

GasBuddy's `/graphql` endpoint is reachable without logging in, but it
requires a CSRF token (`gbcsrf`) tied to a real browser session — and GasBuddy
puts its `/home` page (where that token lives) behind a Cloudflare JS
challenge ("Just a moment…") that a plain server-side `fetch()` can't solve.

**The dashboard handles this automatically.** On startup (and roughly every 25
minutes after, or whenever GasBuddy returns a 401/403) the server tries, in
order:

1. **Manual override**, if you've saved one in Connection settings — always
   wins.
2. **A lightweight HTTP fetch** of `/home` — fast, no browser overhead. Works
   only on networks Cloudflare doesn't challenge.
3. **A headless-browser bypass** — launches a real (headless) Chromium via
   [Playwright](https://playwright.dev/), lets Cloudflare's challenge resolve
   exactly like it would in your own browser, and reads the `gbcsrf` token plus
   the cookies (including `cf_clearance`) the challenge issues. Slower (a few
   seconds), but fully automatic — this is the same technique tools like
   [`py-gasbuddy`](https://github.com/bbBricer/py-gasbuddy) use via
   FlareSolverr.

This automatic bypass reliably gets a token GasBuddy *accepts* — so the
"CSRF token block" itself is fully solved with zero manual steps, and station
name/address/GPS/distance/ratings all flow through cleanly. The **Connection
settings** panel at the bottom of the dashboard shows which strategy is
currently active and how fresh the token is, plus a **Refresh token now**
button for on-demand refreshes.

**One caveat the automatic bypass can't get around:** GasBuddy separately
gates *price* fields (`formattedPrice: "- - -"`, `postedTime: null`,
`price: 0`) behind something more than a valid, accepted token — it appears to
require a session GasBuddy considers an established, "trusted" browser. In
testing, this redaction happened identically whether the token came from a
headless bypass, a headful (visible) browser, *or* a fresh browser that
performed a real on-site search — a brand-new automated session simply can't
fake the history a long-used daily-driver browser has. The **only** reliable
way to get real prices today is the manual override below: a token copied from
a browser session you've actually been browsing GasBuddy with.

### One-time setup for the headless-browser bypass

The bypass needs a Chromium build Playwright can launch. If you already have
Playwright/Chromium cached on your machine (e.g. from another project or the
Playwright VS Code extension), the dashboard will reuse it automatically —
otherwise, run this once:

```
npx playwright install chromium
```

(~150–300MB download, one time only). If this hasn't been run and Cloudflare
blocks the lightweight fetch too, the token-status panel will tell you, and
you can fall back to the manual override below in the meantime.

### Manual override (fallback)

If the headless-browser bypass can't run on your machine (e.g. a locked-down
server with no sandboxed-browser support) or GasBuddy blocks it outright, open
the **Manual override** section in Connection settings and paste a token/cookie
captured from your own browser:

1. In Chrome/Edge/Firefox, open `https://www.gasbuddy.com/home` and let the
   page finish loading normally (you're solving the Cloudflare challenge as a
   real browser).
2. Open DevTools → **Network** tab, then search for stations on the site (or
   just refresh) so a request to `graphql` shows up.
3. Click that request and look at **Request Headers**:
   - Copy the value of the `gbcsrf` header → paste into **Manual CSRF token**.
   - Copy the entire value of the `cookie` header → paste into **Manual cookie
     header**.
4. Click **Save override**. The connection status should flip to "Connected",
   and price fields will now contain real values.

A saved override always takes priority over the automatic refresh — useful if
GasBuddy starts blocking the headless browser specifically. These values
expire/rotate periodically (Cloudflare's `cf_clearance` cookie in particular);
when prices start coming back as `"- - -"` again, either repeat the steps above
or click **Clear override** to hand control back to the automatic refresh.

## Using the dashboard

### 1. Search location (GPS)
Enter latitude/longitude (or click **Use my location** for the browser's
Geolocation API) plus an optional ZIP/city. **Apply to query variables**
merges `lat` / `lng` / `search` into the Variables JSON below — these are
exactly the variables GasBuddy's `LocationBySearchTerm` query expects, and
they're also what the dashboard uses as the "from" point when computing
distance to each station.

### 2. Query builder
- **Load example** ships three starting points: a GPS-based nearby-stations
  search (with prices), a single-station lookup by ID, and a minimal
  connection-check query (`{ __typename }`).
- Edit the **operation name**, **query**, and **variables JSON** freely — this
  is a real GraphQL client, not a fixed form.
- **Run query** posts to the local proxy at `/api/graphql`, which attaches the
  CSRF token/cookie and forwards to `https://www.gasbuddy.com/graphql`.

### 3. Response viewer
Three views of the same response: **Formatted JSON** (syntax highlighted),
**Response schema** (a quick inferred type tree — handy since GasBuddy doesn't
publish a schema/introspection), and **Raw**.

### 4. Field mapping
Because GasBuddy's response shape varies by query, you tell the dashboard
where to find each value using small dot-paths:

| Syntax | Meaning | Example |
|---|---|---|
| `a.b.c` | object key access | `address.line1` |
| `list[0]` | array index | `results[0]` |
| `list[]` | map over every element | `prices[].fuelProduct` |
| `list[key=value]` | first array element where `key` equals `value` | `prices[fuelProduct=regular_gas].credit.formattedPrice` |

The **Path to the list of stations** field points at an array (or a single
station object, e.g. `data.station` for a by-ID lookup); each field path below
is then resolved *relative to each station*. Defaults are pre-filled for the
shapes GasBuddy actually returns (see the bundled examples), and **Map
fields** re-renders the table — which also happens automatically right after a
query runs.

The resulting table shows, per station:
- **Distance** — both the value GasBuddy itself returns (`distance`, a
  pre-formatted string like `"0.51mi"`) *and* a straight-line distance the
  dashboard computes itself via the haversine formula from your search
  lat/lng to the station's `latitude`/`longitude`. Use whichever you trust —
  GasBuddy's is presumably driving-aware/rounded, the computed one is exact
  great-circle distance.
- **Regular / Midgrade / Premium** — `formattedPrice` for each grade (e.g.
  `$3.29`), or `- - -` when no one has reported that grade recently (this is
  real GasBuddy data, not an error).
- **Last updated** — the price's `postedTime`, shown as relative time
  ("2 hours ago") with the absolute local timestamp in a tooltip.

### 5. Favorite queries
**Save as favorite** stores the current query, variables, operation name *and*
field mapping (so reloading a favorite restores the whole picture). From the
list you can **Load** (into the builder), **Run** (load + execute), **Export**,
or **Delete**.

### 6. Export → scripts & Home Assistant
Each favorite's **Export** dialog gives you:

- **curl** — one command that replays the saved query through the local proxy
  (`POST /api/graphql`), and, if the favorite has a field mapping, a second
  command that hits `POST /api/favorites/<id>/run` to get back **flat,
  pre-mapped JSON** like:
  ```json
  { "mapped": [ { "name": "BP", "regularPrice": "$4.39", "lastUpdated": "2026-06-06T03:33:35.080Z", "apiDistance": "0.90mi", … } ], "raw": { "data": { … } } }
  ```
- **Home Assistant** — a ready-to-paste `rest` sensor pointed at
  `/api/favorites/<id>/run` on *this* machine, with `json_attributes_path` /
  `json_attributes` wired to your mapped field names and a `value_template`
  defaulting to the first station's regular price. Run the dashboard as a
  background service (see below) so Home Assistant always has somewhere to
  call — **it never has to know about GraphQL, CSRF tokens, or Cloudflare**.
  The export also includes a `variables` override example for swapping in
  fresh GPS coordinates (e.g. from a `device_tracker`) at call time.
- **Raw JSON** — the favorite's full definition, for anything else (cron jobs,
  Node-RED, custom scripts…).

## Keeping it running for automation

For Home Assistant (or any always-on automation) to reach the dashboard, run
it as a persistent background service on a machine that's always on — e.g.
with `pm2`, a Windows scheduled task / service wrapper (`nssm`), or a small
systemd unit on Linux — and set `PORT` if 4488 conflicts with something else:

```
PORT=4488 npm start
```

## Notes & limitations

- GasBuddy's GraphQL schema is **not public** — the bundled example queries
  and field-mapping defaults reflect the shapes its website currently uses
  (`LocationBySearchTerm`, `GetStation`), reverse-engineered from its own
  network traffic. GasBuddy can change these at any time without notice.
- Favorites and connection settings are stored locally in `data/` as plain
  JSON (`favorites.json`, `settings.json`) — back them up if you like, or just
  edit them by hand.
- The "Distance (from API)" field returns a pre-formatted string (e.g.
  `"0.51mi"`); the dashboard's own computed distance is a plain number of
  miles, which is easier to use in templates/automations (no string parsing).
- The automatic CSRF bypass launches a real headless Chromium (via
  `playwright-core`) for a few seconds at a time — first on startup, then
  roughly every 25 minutes, and on-demand via **Refresh token now** or after a
  401/403. This briefly uses some CPU/memory but the browser is closed
  immediately after each refresh; nothing stays running in the background.

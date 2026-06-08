"use strict";

const express = require("express");
const fs = require("fs/promises");
const path = require("path");
const { applyMapping } = require("./lib/mapping");
const tokenRefresher = require("./lib/tokenRefresher");

const PORT = process.env.PORT || 4488;
const GRAPHQL_URL = "https://www.gasbuddy.com/graphql";
const HOME_URL = "https://www.gasbuddy.com/home";
const FAVORITES_FILE = path.join(__dirname, "data", "favorites.json");
const SETTINGS_FILE = path.join(__dirname, "data", "settings.json");

// GasBuddy serves its GraphQL endpoint behind Cloudflare and requires a CSRF
// token that is embedded in the home page as `window.gbcsrf = "...""`.
// A plain server-side fetch of that page gets a Cloudflare JS-challenge page
// instead of the real one, so token acquisition tries three strategies, in
// order, the first time a token is needed and whenever GasBuddy rejects a
// request with 401/403 (tokens rotate / expire periodically):
//   1. Manual override — a token/cookie the user pasted from their own
//      browser's DevTools (Connection settings). Always wins if present.
//   2. Lightweight HTTP fetch of /home — fast, no browser overhead. Works
//      only if Cloudflare isn't challenging this server's requests.
//   3. Headless-browser bypass (lib/tokenRefresher) — launches a real
//      Chromium, lets Cloudflare's challenge resolve, and reads the token +
//      cookies it produces. Slower (a few seconds) but fully automatic.
const CSRF_PATTERN = /window\.gbcsrf\s*=\s*"([^"]+)"/;
const AUTO_REFRESH_INTERVAL_MS = 25 * 60 * 1000; // keep ahead of cf_clearance expiry

let cachedCsrfToken = null;
let cachedCookie = null;
let tokenSource = "none"; // "manual" | "http" | "headless-browser" | "none"
let tokenFetchedAt = null;
let csrfFetchPromise = null;

const BROWSER_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
    "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
};

function graphqlHeaders(token, cookie) {
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
    Origin: "https://www.gasbuddy.com",
    Referer: HOME_URL,
    "apollo-require-preflight": "true",
    "User-Agent": BROWSER_HEADERS["User-Agent"],
  };
  if (token) headers.gbcsrf = token;
  if (cookie) headers.Cookie = cookie;
  return headers;
}

// Strategy 2: quick, cheap — works only when Cloudflare lets this server
// through to /home without a JS challenge.
async function tryHttpTokenFetch() {
  const response = await fetch(HOME_URL, { headers: BROWSER_HEADERS });
  const html = await response.text();
  const match = CSRF_PATTERN.exec(html);
  if (!match) return null;

  const setCookie = response.headers.get("set-cookie");
  return { token: match[1], cookieHeader: setCookie || null };
}

// Strategy 3: slow but robust — a real headless browser solves the challenge.
async function tryHeadlessBrowserTokenFetch() {
  if (!tokenRefresher.isAvailable()) return null;
  const { token, cookieHeader } = await tokenRefresher.fetchFreshToken();
  return { token, cookieHeader };
}

async function refreshCsrfToken() {
  let result = null;
  let lastError = null;

  try {
    result = await tryHttpTokenFetch();
  } catch (err) {
    lastError = err;
  }

  if (!result) {
    try {
      result = await tryHeadlessBrowserTokenFetch();
      if (result) tokenSource = "headless-browser";
    } catch (err) {
      lastError = err;
    }
  } else {
    tokenSource = "http";
  }

  if (!result) {
    throw (
      lastError ||
      new Error(
        "Could not obtain a CSRF token (window.gbcsrf). GasBuddy may be showing a " +
          "Cloudflare challenge this server can't solve — install a browser for the " +
          "automatic bypass (`npx playwright install chromium`) or paste a token/cookie " +
          "from your own browser's DevTools in Connection settings."
      )
    );
  }

  cachedCsrfToken = result.token;
  if (result.cookieHeader) cachedCookie = result.cookieHeader;
  tokenFetchedAt = Date.now();
  return cachedCsrfToken;
}

async function getCsrfToken({ forceRefresh = false } = {}) {
  const settings = await readJson(SETTINGS_FILE, {});
  if (settings.manualCsrfToken) {
    cachedCsrfToken = settings.manualCsrfToken;
    cachedCookie = settings.manualCookie || cachedCookie;
    tokenSource = "manual";
    tokenFetchedAt = tokenFetchedAt || Date.now();
    return cachedCsrfToken;
  }

  if (cachedCsrfToken && !forceRefresh) return cachedCsrfToken;

  // Avoid stampeding GasBuddy (and launching multiple browsers) with
  // parallel token refreshes.
  if (!csrfFetchPromise) {
    csrfFetchPromise = refreshCsrfToken().finally(() => {
      csrfFetchPromise = null;
    });
  }
  return csrfFetchPromise;
}

// Keep the token warm in the background so automation calls (Home Assistant,
// scripts) never have to pay the multi-second headless-browser cold-start
// cost, and so cf_clearance doesn't quietly expire between uses.
function scheduleAutoRefresh() {
  setInterval(async () => {
    try {
      const settings = await readJson(SETTINGS_FILE, {});
      if (settings.manualCsrfToken) return; // manual override takes precedence
      await getCsrfToken({ forceRefresh: true });
      console.log(`[token] auto-refreshed via ${tokenSource}`);
    } catch (err) {
      console.warn(`[token] background refresh failed: ${err.message}`);
    }
  }, AUTO_REFRESH_INTERVAL_MS).unref();
}

async function readJson(file, fallback) {
  try {
    const raw = await fs.readFile(file, "utf8");
    return JSON.parse(raw);
  } catch (err) {
    if (err.code === "ENOENT") return fallback;
    throw err;
  }
}

async function writeJson(file, data) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(data, null, 2), "utf8");
}

/**
 * Forward a GraphQL request to GasBuddy, handling CSRF token acquisition and
 * a single retry-with-refresh if the token has expired/rotated.
 */
async function runGraphqlQuery(body) {
  let token = await getCsrfToken();

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const response = await fetch(GRAPHQL_URL, {
      method: "POST",
      headers: graphqlHeaders(token, cachedCookie),
      body: JSON.stringify(body),
    });

    if (response.status === 401 || response.status === 403) {
      token = await getCsrfToken({ forceRefresh: true });
      continue;
    }

    const text = await response.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch (err) {
      throw new HttpError(
        502,
        "GasBuddy did not return JSON (likely a Cloudflare challenge page). " +
          "Raw response (truncated): " +
          text.slice(0, 400)
      );
    }

    return { status: response.status, json };
  }

  throw new HttpError(
    401,
    "GasBuddy rejected the request even after refreshing the CSRF token. " +
      "Try the manual cookie/token override described in the README."
  );
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const app = express();
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));
app.use("/lib", express.static(path.join(__dirname, "lib")));

// --- GraphQL proxy -------------------------------------------------------

app.post("/api/graphql", async (req, res) => {
  const { query, variables, operationName } = req.body || {};
  if (typeof query !== "string" || !query.trim()) {
    return res.status(400).json({ error: "Request body must include a `query` string." });
  }

  try {
    const { status, json } = await runGraphqlQuery({
      query,
      variables: variables || {},
      operationName: operationName || undefined,
    });
    res.status(status === 200 ? 200 : 502).json(json);
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 502;
    res.status(status).json({ error: err.message });
  }
});

// --- Connection settings (manual CSRF/cookie override) -------------------

app.get("/api/settings", async (_req, res) => {
  const settings = await readJson(SETTINGS_FILE, {});
  res.json({
    hasManualCsrfToken: Boolean(settings.manualCsrfToken),
    hasManualCookie: Boolean(settings.manualCookie),
    headlessBrowserAvailable: tokenRefresher.isAvailable(),
    tokenSource,
    tokenFetchedAt,
    hasToken: Boolean(cachedCsrfToken),
  });
});

app.put("/api/settings", async (req, res) => {
  const { manualCsrfToken, manualCookie } = req.body || {};
  const settings = await readJson(SETTINGS_FILE, {});

  if (manualCsrfToken !== undefined) settings.manualCsrfToken = manualCsrfToken || undefined;
  if (manualCookie !== undefined) settings.manualCookie = manualCookie || undefined;

  // Clear cached values so the override takes effect immediately.
  cachedCsrfToken = null;
  cachedCookie = null;
  tokenSource = "none";
  tokenFetchedAt = null;

  await writeJson(SETTINGS_FILE, settings);
  res.json({ ok: true });
});

// On-demand refresh — lets the UI offer a "Refresh token now" button instead
// of waiting for the next 401/403 or the background interval.
app.post("/api/refresh-token", async (_req, res) => {
  try {
    cachedCsrfToken = null;
    await getCsrfToken({ forceRefresh: true });
    res.json({ ok: true, tokenSource, tokenFetchedAt, hasToken: Boolean(cachedCsrfToken) });
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

// --- Favorite queries -----------------------------------------------------

app.get("/api/favorites", async (_req, res) => {
  const favorites = await readJson(FAVORITES_FILE, []);
  res.json(favorites);
});

app.post("/api/favorites", async (req, res) => {
  const { name, query, variables, operationName, mapping } = req.body || {};
  if (!name || !query) {
    return res.status(400).json({ error: "A favorite needs at least a `name` and `query`." });
  }

  const favorites = await readJson(FAVORITES_FILE, []);
  const favorite = {
    id: `fav_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    name,
    query,
    variables: variables || {},
    operationName: operationName || null,
    mapping: mapping || null,
    createdAt: new Date().toISOString(),
  };
  favorites.push(favorite);
  await writeJson(FAVORITES_FILE, favorites);
  res.status(201).json(favorite);
});

// Re-run a saved favorite and apply its saved field mapping *server-side*,
// returning a flat array of {name, regularPrice, lastUpdated, ...}. This is
// the endpoint automation tools (Home Assistant REST sensors, scripts, cron
// jobs) should call — they get clean JSON without ever touching GraphQL or
// GasBuddy's CSRF token. Callers may pass `variables` to override/extend the
// saved ones (e.g. fresh GPS coordinates from a device_tracker).
app.post("/api/favorites/:id/run", async (req, res) => {
  const favorites = await readJson(FAVORITES_FILE, []);
  const favorite = favorites.find((f) => f.id === req.params.id);
  if (!favorite) {
    return res.status(404).json({ error: "Favorite not found." });
  }

  const overrides = (req.body && req.body.variables) || {};
  const variables = { ...(favorite.variables || {}), ...overrides };

  try {
    const { json } = await runGraphqlQuery({
      query: favorite.query,
      variables,
      operationName: favorite.operationName || undefined,
    });
    const mapped = favorite.mapping ? applyMapping(json, favorite.mapping) : null;
    res.json({ mapped, raw: json });
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 502;
    res.status(status).json({ error: err.message });
  }
});

app.delete("/api/favorites/:id", async (req, res) => {
  const favorites = await readJson(FAVORITES_FILE, []);
  const next = favorites.filter((f) => f.id !== req.params.id);
  if (next.length === favorites.length) {
    return res.status(404).json({ error: "Favorite not found." });
  }
  await writeJson(FAVORITES_FILE, next);
  res.json({ ok: true });
});

app.listen(PORT, () => {
  console.log(`GasBuddy GraphQL dashboard running at http://localhost:${PORT}`);
  scheduleAutoRefresh();
  // Warm the token cache in the background so the first real request doesn't
  // have to pay the headless-browser cold-start cost.
  getCsrfToken().then(
    () => console.log(`[token] initial token acquired via ${tokenSource}`),
    (err) => console.warn(`[token] initial acquisition failed: ${err.message}`)
  );
});

"use strict";

/**
 * Gets past GasBuddy's Cloudflare challenge the same way a human does: by
 * loading gasbuddy.com/home in a real (headless) browser and letting
 * Cloudflare's JS challenge resolve, then reading the `gbcsrf` token it sets
 * on `window` plus the cookies (incl. `cf_clearance`) the challenge issues.
 *
 * A plain server-side `fetch()` can't do this — Cloudflare serves it a
 * "Just a moment…" interstitial instead of the real page. This is the
 * automatic alternative to pasting a token/cookie from your own browser's
 * DevTools (see the manual override in Connection settings).
 *
 * Each refresh launches a fresh, throwaway browser context. (A persistent
 * profile was tried so the session could accumulate "trust" over time, but it
 * made Cloudflare's challenge hang on the *second* launch — re-using a
 * `cf_clearance` cookie from a brand-new browser process looks more
 * suspicious to it than presenting a clean slate each time. A fresh context
 * solves the challenge in a couple of seconds, reliably, every time.)
 *
 * Note: this gets a *valid* token that GasBuddy accepts — station name,
 * address, distance, ratings etc. all come through. GasBuddy separately
 * redacts price fields (`formattedPrice: "- - -"`) for sessions it doesn't
 * consider an established, "trusted" browser — testing showed this happens
 * even with a headful browser performing real searches, so it isn't something
 * a fresh automated session (of any kind) can unlock. The manual override in
 * Connection settings — pasting a token from your own daily-driver browser —
 * remains the only reliable way to get real prices; see the README.
 *
 * Requires a Chromium build Playwright can launch — run once:
 *   npx playwright install chromium
 */

const HOME_URL = "https://www.gasbuddy.com/home";
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

let chromium;
try {
  ({ chromium } = require("playwright-core"));
} catch (err) {
  chromium = null;
}

function isAvailable() {
  return chromium !== null;
}

async function fetchFreshToken({ timeoutMs = 60000 } = {}) {
  if (!chromium) {
    throw new Error(
      "playwright-core isn't installed — automatic Cloudflare bypass is unavailable. " +
        "Run `npm install` and then `npx playwright install chromium` once, or use the " +
        "manual CSRF/cookie override in Connection settings instead."
    );
  }

  let browser;
  try {
    browser = await chromium.launch({ headless: true });
  } catch (err) {
    throw new Error(
      "Couldn't launch a headless browser for the Cloudflare bypass " +
        `(${err.message.split("\n")[0]}). Run \`npx playwright install chromium\` once, ` +
        "or use the manual CSRF/cookie override in Connection settings instead."
    );
  }

  try {
    const context = await browser.newContext({ userAgent: USER_AGENT });
    const page = await context.newPage();
    await page.goto(HOME_URL, { waitUntil: "domcontentloaded", timeout: timeoutMs });

    // Cloudflare's interstitial runs a JS challenge and then reloads the page
    // with `window.gbcsrf` set — poll for it rather than guessing a fixed delay.
    const handle = await page.waitForFunction(() => window.gbcsrf || null, null, {
      timeout: timeoutMs,
      polling: 500,
    });
    const token = await handle.jsonValue();
    if (!token) throw new Error("Cloudflare's challenge didn't resolve in time.");

    const cookies = await context.cookies();
    const cookieHeader = cookies
      .filter((cookie) => cookie.domain.includes("gasbuddy"))
      .map((cookie) => `${cookie.name}=${cookie.value}`)
      .join("; ");

    return { token, cookieHeader };
  } finally {
    await browser.close();
  }
}

module.exports = { isAvailable, fetchFreshToken };

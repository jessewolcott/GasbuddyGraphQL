"use strict";

/* global GasBuddyMapping */
const { resolvePath } = GasBuddyMapping;

// ---------------------------------------------------------------------------
// Example queries — these are GasBuddy's actual GraphQL operations (reverse
// engineered field names; GasBuddy doesn't publish a public schema). They're
// here as starting points; edit them freely in the builder below.
// ---------------------------------------------------------------------------

const EXAMPLES = [
  {
    id: "nearby-prices",
    name: "Nearby stations + prices (by GPS)",
    operationName: "LocationBySearchTerm",
    variables: { lat: 33.749, lng: -84.388, maxAge: 0 },
    mapping: {
      resultsPath: "data.locationBySearchTerm.stations.results",
      fields: {
        name: "name",
        addressLine1: "address.line1",
        addressLine2: "address.line2",
        city: "address.locality",
        region: "address.region",
        postalCode: "address.postalCode",
        latitude: "latitude",
        longitude: "longitude",
        apiDistance: "distance",
        regularPrice: "prices[fuelProduct=regular_gas].credit.formattedPrice",
        midgradePrice: "prices[fuelProduct=midgrade_gas].credit.formattedPrice",
        premiumPrice: "prices[fuelProduct=premium_gas].credit.formattedPrice",
        lastUpdated: "prices[fuelProduct=regular_gas].credit.postedTime",
      },
    },
    query: `query LocationBySearchTerm(
  $brandId: Int
  $cursor: String
  $fuel: Int
  $lat: Float
  $lng: Float
  $maxAge: Int
  $search: String
) {
  locationBySearchTerm(lat: $lat, lng: $lng, search: $search, priority: "locality") {
    countryCode
    displayName
    latitude
    longitude
    regionCode
    stations(
      brandId: $brandId
      cursor: $cursor
      fuel: $fuel
      lat: $lat
      lng: $lng
      maxAge: $maxAge
      priority: "locality"
    ) {
      cursor {
        next
      }
      results {
        id
        name
        priceUnit
        currency
        latitude
        longitude
        distance
        ratingsCount
        starRating
        address {
          country
          line1
          line2
          locality
          postalCode
          region
        }
        prices {
          fuelProduct
          longName
          cash {
            nickname
            postedTime
            price
            formattedPrice
          }
          credit {
            nickname
            postedTime
            price
            formattedPrice
          }
        }
      }
    }
  }
}`,
  },
  {
    id: "station-by-id",
    name: "Station details by ID",
    operationName: "GetStation",
    variables: { id: "165563" },
    mapping: {
      resultsPath: "data.station",
      fields: {
        name: "name",
        addressLine1: "address.line1",
        addressLine2: "address.line2",
        city: "address.locality",
        region: "address.region",
        postalCode: "address.postalCode",
        latitude: "latitude",
        longitude: "longitude",
        apiDistance: "",
        regularPrice: "prices[fuelProduct=regular_gas].credit.formattedPrice",
        midgradePrice: "prices[fuelProduct=midgrade_gas].credit.formattedPrice",
        premiumPrice: "prices[fuelProduct=premium_gas].credit.formattedPrice",
        lastUpdated: "prices[fuelProduct=regular_gas].credit.postedTime",
      },
    },
    query: `query GetStation($id: ID!) {
  station(id: $id) {
    id
    name
    phone
    openStatus
    priceUnit
    currency
    latitude
    longitude
    address {
      country
      line1
      line2
      locality
      postalCode
      region
    }
    prices {
      fuelProduct
      longName
      cash {
        nickname
        postedTime
        price
        formattedPrice
      }
      credit {
        nickname
        postedTime
        price
        formattedPrice
      }
    }
  }
}`,
  },
  {
    id: "connection-check",
    name: "Connection check (__typename)",
    operationName: null,
    variables: {},
    mapping: null,
    query: `query {
  __typename
}`,
  },
];

// Field mapping definitions — order drives the input grid and the result table.
const FIELD_DEFINITIONS = [
  { key: "name", label: "Station name", default: "name" },
  { key: "addressLine1", label: "Address line 1", default: "address.line1" },
  { key: "addressLine2", label: "Address line 2", default: "address.line2" },
  { key: "city", label: "City", default: "address.locality" },
  { key: "region", label: "State / region", default: "address.region" },
  { key: "postalCode", label: "Postal code", default: "address.postalCode" },
  { key: "latitude", label: "Station latitude", default: "latitude" },
  { key: "longitude", label: "Station longitude", default: "longitude" },
  { key: "apiDistance", label: "Distance (from API)", default: "distance" },
  {
    key: "regularPrice",
    label: "Regular price",
    default: "prices[fuelProduct=regular_gas].credit.formattedPrice",
  },
  {
    key: "midgradePrice",
    label: "Midgrade price",
    default: "prices[fuelProduct=midgrade_gas].credit.formattedPrice",
  },
  {
    key: "premiumPrice",
    label: "Premium price",
    default: "prices[fuelProduct=premium_gas].credit.formattedPrice",
  },
  {
    key: "lastUpdated",
    label: "Last-updated timestamp",
    default: "prices[fuelProduct=regular_gas].credit.postedTime",
  },
];

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

const state = {
  lastResponse: null,
  favorites: [],
  searchCoords: { lat: null, lng: null },
};

// ---------------------------------------------------------------------------
// DOM references
// ---------------------------------------------------------------------------

const el = (id) => document.getElementById(id);

const dom = {
  statusDot: el("statusDot"),
  statusText: el("statusText"),

  searchLat: el("searchLat"),
  searchLng: el("searchLng"),
  searchTerm: el("searchTerm"),
  useMyLocationBtn: el("useMyLocationBtn"),
  applyLocationBtn: el("applyLocationBtn"),
  locationHint: el("locationHint"),

  exampleSelect: el("exampleSelect"),
  favoriteSelect: el("favoriteSelect"),
  operationName: el("operationName"),
  queryInput: el("queryInput"),
  variablesInput: el("variablesInput"),
  runQueryBtn: el("runQueryBtn"),
  saveFavoriteBtn: el("saveFavoriteBtn"),
  runHint: el("runHint"),

  formattedView: el("formattedView"),
  schemaView: el("schemaView"),
  rawView: el("rawView"),

  resultsPath: el("resultsPath"),
  fieldPathGrid: el("fieldPathGrid"),
  applyMappingBtn: el("applyMappingBtn"),
  mappingHint: el("mappingHint"),
  mappingResults: el("mappingResults"),

  favoritesList: el("favoritesList"),

  tokenStatusDot: el("tokenStatusDot"),
  tokenStatusText: el("tokenStatusText"),
  refreshTokenBtn: el("refreshTokenBtn"),

  manualCsrf: el("manualCsrf"),
  manualCookie: el("manualCookie"),
  saveSettingsBtn: el("saveSettingsBtn"),
  clearSettingsBtn: el("clearSettingsBtn"),
  settingsHint: el("settingsHint"),

  exportModal: el("exportModal"),
  exportTitle: el("exportTitle"),
  exportCurl: el("exportCurl"),
  exportHa: el("exportHa"),
  exportJson: el("exportJson"),
  closeExportModal: el("closeExportModal"),
  copyExportBtn: el("copyExportBtn"),
};

// ---------------------------------------------------------------------------
// Small utilities
// ---------------------------------------------------------------------------

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function syntaxHighlightJson(jsonText) {
  const escaped = escapeHtml(jsonText);
  return escaped.replace(
    /("(?:\\u[a-fA-F0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(?:true|false)\b|\bnull\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g,
    (match) => {
      let cls = "json-number";
      if (/^"/.test(match)) {
        cls = /:\s*$/.test(match) ? "json-key" : "json-string";
      } else if (/^(true|false)$/.test(match)) {
        cls = "json-boolean";
      } else if (match === "null") {
        cls = "json-null";
      }
      return `<span class="${cls}">${match}</span>`;
    }
  );
}

function describeScalar(value) {
  if (value === null) return "null";
  const type = typeof value;
  if (type === "string") {
    const preview = value.length > 48 ? `${value.slice(0, 48)}…` : value;
    return `string &nbsp;<span class="hint">e.g. "${escapeHtml(preview)}"</span>`;
  }
  if (type === "number" || type === "boolean") {
    return `${type} &nbsp;<span class="hint">e.g. ${escapeHtml(String(value))}</span>`;
  }
  return type;
}

function inferSchema(value, indent) {
  indent = indent || "";
  if (value === null || value === undefined) return "null";
  if (Array.isArray(value)) {
    if (value.length === 0) return "array (empty)";
    return `array[${value.length}] of\n${indent}  ${inferSchema(value[0], `${indent}  `)}`;
  }
  if (typeof value === "object") {
    const keys = Object.keys(value);
    if (keys.length === 0) return "object {}";
    return (
      "object {\n" +
      keys
        .map((key) => `${indent}  ${key}: ${inferSchema(value[key], `${indent}  `)}`)
        .join("\n") +
      `\n${indent}}`
    );
  }
  return describeScalar(value);
}

function haversineMiles(lat1, lon1, lat2, lon2) {
  const nums = [lat1, lon1, lat2, lon2];
  if (nums.some((n) => typeof n !== "number" || Number.isNaN(n))) return null;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const earthRadiusMiles = 3958.8;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return earthRadiusMiles * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const RELATIVE_UNITS = [
  ["year", 31536000],
  ["month", 2592000],
  ["day", 86400],
  ["hour", 3600],
  ["minute", 60],
];

function formatRelativeTime(isoString) {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return null;
  const diffSeconds = Math.round((Date.now() - date.getTime()) / 1000);
  const abs = Math.abs(diffSeconds);

  for (const [unit, secondsInUnit] of RELATIVE_UNITS) {
    const amount = Math.floor(abs / secondsInUnit);
    if (amount >= 1) {
      const suffix = diffSeconds >= 0 ? "ago" : "from now";
      return `${amount} ${unit}${amount === 1 ? "" : "s"} ${suffix}`;
    }
  }
  return diffSeconds >= 0 ? "just now" : "moments from now";
}

function toNumber(value) {
  const num = typeof value === "string" ? Number(value) : value;
  return typeof num === "number" && !Number.isNaN(num) ? num : null;
}

// ---------------------------------------------------------------------------
// Backend API helpers
// ---------------------------------------------------------------------------

async function apiFetch(url, options) {
  const response = await fetch(url, options);
  let body = null;
  try {
    body = await response.json();
  } catch (err) {
    body = null;
  }
  if (!response.ok) {
    const message = (body && (body.error || body.errors)) || response.statusText;
    throw new Error(typeof message === "string" ? message : JSON.stringify(message));
  }
  return body;
}

function runGraphqlQuery(payload) {
  return apiFetch("/api/graphql", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

// ---------------------------------------------------------------------------
// Connection status
// ---------------------------------------------------------------------------

async function checkConnection() {
  dom.statusDot.className = "status-dot";
  dom.statusText.textContent = "Checking connection…";
  try {
    const result = await runGraphqlQuery({ query: "query { __typename }" });
    if (result && result.data && result.data.__typename) {
      dom.statusDot.className = "status-dot ok";
      dom.statusText.textContent = "Connected to gasbuddy.com/graphql";
    } else {
      dom.statusDot.className = "status-dot error";
      dom.statusText.textContent = "Unexpected response from GasBuddy — see Response panel.";
    }
  } catch (err) {
    dom.statusDot.className = "status-dot error";
    dom.statusText.textContent = `Connection check failed: ${err.message}`;
  }
}

// ---------------------------------------------------------------------------
// Location panel
// ---------------------------------------------------------------------------

function readSearchCoords() {
  state.searchCoords = {
    lat: toNumber(dom.searchLat.value),
    lng: toNumber(dom.searchLng.value),
  };
}

dom.useMyLocationBtn.addEventListener("click", () => {
  if (!("geolocation" in navigator)) {
    dom.locationHint.textContent = "Geolocation isn't available in this browser.";
    return;
  }
  dom.locationHint.textContent = "Requesting location…";
  navigator.geolocation.getCurrentPosition(
    (position) => {
      dom.searchLat.value = position.coords.latitude.toFixed(6);
      dom.searchLng.value = position.coords.longitude.toFixed(6);
      readSearchCoords();
      dom.locationHint.textContent = "Location captured. Click “Apply to query variables” to use it.";
    },
    (err) => {
      dom.locationHint.textContent = `Couldn't get your location: ${err.message}`;
    },
    { enableHighAccuracy: true, timeout: 10000 }
  );
});

dom.applyLocationBtn.addEventListener("click", () => {
  readSearchCoords();
  let variables;
  try {
    variables = dom.variablesInput.value.trim() ? JSON.parse(dom.variablesInput.value) : {};
  } catch (err) {
    dom.locationHint.textContent = "Variables JSON is invalid — fix it before applying location.";
    return;
  }

  if (state.searchCoords.lat !== null) variables.lat = state.searchCoords.lat;
  if (state.searchCoords.lng !== null) variables.lng = state.searchCoords.lng;
  if (dom.searchTerm.value.trim()) variables.search = dom.searchTerm.value.trim();
  if (variables.maxAge === undefined && (state.searchCoords.lat !== null || variables.search)) {
    variables.maxAge = 0;
  }

  dom.variablesInput.value = JSON.stringify(variables, null, 2);
  dom.locationHint.textContent = "Applied lat / lng / search to the variables JSON below.";
});

dom.searchLat.addEventListener("change", readSearchCoords);
dom.searchLng.addEventListener("change", readSearchCoords);

// ---------------------------------------------------------------------------
// Query builder
// ---------------------------------------------------------------------------

function populateExampleSelect() {
  EXAMPLES.forEach((example) => {
    const option = document.createElement("option");
    option.value = example.id;
    option.textContent = example.name;
    dom.exampleSelect.appendChild(option);
  });
}

function loadIntoBuilder({ operationName, query, variables, mapping }) {
  dom.operationName.value = operationName || "";
  dom.queryInput.value = query || "";
  dom.variablesInput.value = JSON.stringify(variables || {}, null, 2);
  if (mapping) applyMappingToInputs(mapping);
}

dom.exampleSelect.addEventListener("change", () => {
  const example = EXAMPLES.find((e) => e.id === dom.exampleSelect.value);
  if (!example) return;
  loadIntoBuilder(example);
  dom.runHint.textContent = `Loaded example "${example.name}". Adjust variables (e.g. coordinates) and run.`;
  dom.favoriteSelect.value = "";
});

dom.favoriteSelect.addEventListener("change", () => {
  const favorite = state.favorites.find((f) => f.id === dom.favoriteSelect.value);
  if (!favorite) return;
  loadIntoBuilder(favorite);
  dom.runHint.textContent = `Loaded favorite "${favorite.name}".`;
  dom.exampleSelect.value = "";
});

dom.runQueryBtn.addEventListener("click", () => runCurrentQuery());

async function runCurrentQuery() {
  const query = dom.queryInput.value.trim();
  if (!query) {
    dom.runHint.textContent = "Enter a GraphQL query first.";
    return;
  }

  let variables = {};
  if (dom.variablesInput.value.trim()) {
    try {
      variables = JSON.parse(dom.variablesInput.value);
    } catch (err) {
      dom.runHint.textContent = `Variables JSON is invalid: ${err.message}`;
      return;
    }
  }

  dom.runQueryBtn.disabled = true;
  dom.runHint.textContent = "Running query…";
  try {
    const result = await runGraphqlQuery({
      query,
      variables,
      operationName: dom.operationName.value.trim() || undefined,
    });
    state.lastResponse = result;
    renderResponse(result);
    dom.runHint.textContent = result && result.errors
      ? "GraphQL returned errors — see the Response panel."
      : "Done. Mapping below refreshed automatically.";
    autoApplyMapping();
  } catch (err) {
    state.lastResponse = null;
    renderResponse({ error: err.message });
    dom.runHint.textContent = `Request failed: ${err.message}`;
  } finally {
    dom.runQueryBtn.disabled = false;
  }
}

// ---------------------------------------------------------------------------
// Response viewer
// ---------------------------------------------------------------------------

function renderResponse(result) {
  const text = JSON.stringify(result, null, 2);
  dom.formattedView.innerHTML = syntaxHighlightJson(text);
  dom.rawView.textContent = text;
  dom.schemaView.textContent = result ? inferSchema(result) : "";
}

// ---------------------------------------------------------------------------
// Field mapping
// ---------------------------------------------------------------------------

function buildFieldPathGrid() {
  FIELD_DEFINITIONS.forEach((field) => {
    const label = document.createElement("label");
    label.innerHTML = `<span>${escapeHtml(field.label)} <small>${escapeHtml(field.key)}</small></span>`;
    const input = document.createElement("input");
    input.type = "text";
    input.id = `field_${field.key}`;
    input.placeholder = field.default;
    input.value = field.default;
    label.appendChild(input);
    dom.fieldPathGrid.appendChild(label);
  });
}

function readMappingFromInputs() {
  const fields = {};
  FIELD_DEFINITIONS.forEach((field) => {
    const input = el(`field_${field.key}`);
    fields[field.key] = input ? input.value.trim() : "";
  });
  return { resultsPath: dom.resultsPath.value.trim(), fields };
}

function applyMappingToInputs(mapping) {
  dom.resultsPath.value = (mapping && mapping.resultsPath) || "";
  const fields = (mapping && mapping.fields) || {};
  FIELD_DEFINITIONS.forEach((field) => {
    const input = el(`field_${field.key}`);
    if (input) input.value = fields[field.key] !== undefined ? fields[field.key] : field.default;
  });
}

function autoApplyMapping() {
  if (dom.resultsPath.value.trim()) applyMapping();
}

dom.applyMappingBtn.addEventListener("click", () => applyMapping());

function applyMapping() {
  if (!state.lastResponse) {
    dom.mappingHint.textContent = "Run a query first.";
    return;
  }
  const mapping = readMappingFromInputs();
  if (!mapping.resultsPath) {
    dom.mappingHint.textContent = "Enter a path to the list of stations (or a single station object).";
    return;
  }

  let list = resolvePath(state.lastResponse, mapping.resultsPath);
  if (list === undefined || list === null) {
    dom.mappingHint.textContent = `No data found at "${mapping.resultsPath}". Check the path against the Response tab.`;
    dom.mappingResults.innerHTML = "";
    return;
  }
  if (!Array.isArray(list)) list = [list];

  readSearchCoords();
  renderMappingTable(list, mapping.fields);
  dom.mappingHint.textContent = `Mapped ${list.length} station${list.length === 1 ? "" : "s"}.`;
}

function renderMappingTable(stations, fields) {
  if (stations.length === 0) {
    dom.mappingResults.innerHTML = '<p class="hint">No stations at that path.</p>';
    return;
  }

  const rows = stations.map((station) => {
    const value = (key) => (fields[key] ? resolvePath(station, fields[key]) : undefined);

    const name = value("name");
    const addressParts = [value("addressLine1"), value("addressLine2"), value("city"), value("region"), value("postalCode")]
      .filter((part) => part !== undefined && part !== null && String(part).trim() !== "");
    const address = addressParts.join(", ");

    const stationLat = toNumber(value("latitude"));
    const stationLng = toNumber(value("longitude"));
    const apiDistance = value("apiDistance");
    const calcDistance = haversineMiles(state.searchCoords.lat, state.searchCoords.lng, stationLat, stationLng);

    const distanceParts = [];
    if (apiDistance !== undefined && apiDistance !== null && apiDistance !== "") {
      distanceParts.push(`<div>API: <strong>${escapeHtml(String(apiDistance))}</strong></div>`);
    }
    if (calcDistance !== null) {
      distanceParts.push(`<div>Straight-line: <strong>${calcDistance.toFixed(2)} mi</strong></div>`);
    }
    const distanceHtml = distanceParts.length
      ? distanceParts.join("")
      : '<span class="muted">set search lat/lng &amp; map latitude/longitude</span>';

    const lastUpdatedRaw = value("lastUpdated");
    let lastUpdatedHtml = '<span class="muted">—</span>';
    if (lastUpdatedRaw) {
      const relative = formatRelativeTime(lastUpdatedRaw);
      const date = new Date(lastUpdatedRaw);
      const absolute = Number.isNaN(date.getTime()) ? String(lastUpdatedRaw) : date.toLocaleString();
      lastUpdatedHtml = relative
        ? `<span title="${escapeHtml(absolute)}">${escapeHtml(relative)}</span>`
        : escapeHtml(absolute);
    }

    const priceCell = (key) => {
      const price = value(key);
      return price !== undefined && price !== null && price !== ""
        ? `<td class="price">${escapeHtml(String(price))}</td>`
        : '<td class="muted">—</td>';
    };

    return `<tr>
      <td>${name !== undefined && name !== null ? escapeHtml(String(name)) : '<span class="muted">—</span>'}</td>
      <td>${address || '<span class="muted">—</span>'}</td>
      <td>${distanceHtml}</td>
      ${priceCell("regularPrice")}
      ${priceCell("midgradePrice")}
      ${priceCell("premiumPrice")}
      <td>${lastUpdatedHtml}</td>
    </tr>`;
  });

  dom.mappingResults.innerHTML = `
    <div class="mapping-table-wrap">
      <table class="mapping-table">
        <thead>
          <tr>
            <th>Station</th>
            <th>Address</th>
            <th>Distance</th>
            <th>Regular</th>
            <th>Midgrade</th>
            <th>Premium</th>
            <th>Last updated</th>
          </tr>
        </thead>
        <tbody>${rows.join("")}</tbody>
      </table>
    </div>`;
}

// ---------------------------------------------------------------------------
// Favorites
// ---------------------------------------------------------------------------

async function loadFavorites() {
  try {
    state.favorites = await apiFetch("/api/favorites");
  } catch (err) {
    state.favorites = [];
  }
  renderFavorites();
  renderFavoriteSelect();
}

function renderFavoriteSelect() {
  dom.favoriteSelect.innerHTML = '<option value="">Choose a saved favorite…</option>';
  state.favorites.forEach((favorite) => {
    const option = document.createElement("option");
    option.value = favorite.id;
    option.textContent = favorite.name;
    dom.favoriteSelect.appendChild(option);
  });
}

function renderFavorites() {
  if (state.favorites.length === 0) {
    dom.favoritesList.innerHTML =
      '<p class="hint">No favorites saved yet. Run a query and click “Save as favorite”.</p>';
    return;
  }

  dom.favoritesList.innerHTML = "";
  state.favorites.forEach((favorite) => {
    const item = document.createElement("div");
    item.className = "favorite-item";
    const created = new Date(favorite.createdAt);
    item.innerHTML = `
      <div class="meta">
        <strong>${escapeHtml(favorite.name)}</strong>
        <span>${escapeHtml(favorite.operationName || "anonymous operation")} · saved ${
          Number.isNaN(created.getTime()) ? "" : created.toLocaleString()
        }${favorite.mapping ? ' · <span class="badge">has field mapping</span>' : ""}</span>
      </div>
      <div class="actions">
        <button data-action="load">Load</button>
        <button data-action="run">▶ Run</button>
        <button data-action="export">Export</button>
        <button data-action="delete" class="danger">Delete</button>
      </div>`;

    item.querySelector('[data-action="load"]').addEventListener("click", () => {
      loadIntoBuilder(favorite);
      dom.favoriteSelect.value = favorite.id;
      dom.exampleSelect.value = "";
      dom.runHint.textContent = `Loaded favorite "${favorite.name}".`;
    });
    item.querySelector('[data-action="run"]').addEventListener("click", async () => {
      loadIntoBuilder(favorite);
      dom.favoriteSelect.value = favorite.id;
      await runCurrentQuery();
    });
    item.querySelector('[data-action="export"]').addEventListener("click", () => openExportModal(favorite));
    item.querySelector('[data-action="delete"]').addEventListener("click", () => deleteFavorite(favorite));

    dom.favoritesList.appendChild(item);
  });
}

dom.saveFavoriteBtn.addEventListener("click", async () => {
  const query = dom.queryInput.value.trim();
  if (!query) {
    dom.runHint.textContent = "Enter a query before saving it as a favorite.";
    return;
  }
  const name = window.prompt("Name this favorite (e.g. “Home — regular/midgrade/premium”):");
  if (!name || !name.trim()) return;

  let variables = {};
  try {
    variables = dom.variablesInput.value.trim() ? JSON.parse(dom.variablesInput.value) : {};
  } catch (err) {
    dom.runHint.textContent = `Can't save — variables JSON is invalid: ${err.message}`;
    return;
  }

  const mapping = readMappingFromInputs();
  const hasMapping = mapping.resultsPath && Object.values(mapping.fields).some(Boolean);

  try {
    const favorite = await apiFetch("/api/favorites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: name.trim(),
        query,
        variables,
        operationName: dom.operationName.value.trim() || null,
        mapping: hasMapping ? mapping : null,
      }),
    });
    state.favorites.push(favorite);
    renderFavorites();
    renderFavoriteSelect();
    dom.runHint.textContent = `Saved favorite "${favorite.name}".`;
  } catch (err) {
    dom.runHint.textContent = `Couldn't save favorite: ${err.message}`;
  }
});

async function deleteFavorite(favorite) {
  if (!window.confirm(`Delete favorite "${favorite.name}"?`)) return;
  try {
    await apiFetch(`/api/favorites/${favorite.id}`, { method: "DELETE" });
    state.favorites = state.favorites.filter((f) => f.id !== favorite.id);
    renderFavorites();
    renderFavoriteSelect();
  } catch (err) {
    window.alert(`Couldn't delete favorite: ${err.message}`);
  }
}

// ---------------------------------------------------------------------------
// Export (curl + Home Assistant)
// ---------------------------------------------------------------------------

let activeExport = null;

function openExportModal(favorite) {
  activeExport = favorite;
  const baseUrl = window.location.origin;

  dom.exportTitle.textContent = `Export “${favorite.name}”`;
  dom.exportCurl.textContent = buildCurlExport(favorite, baseUrl);
  dom.exportHa.textContent = buildHomeAssistantExport(favorite, baseUrl);
  dom.exportJson.textContent = JSON.stringify(favorite, null, 2);

  document.querySelectorAll("[data-export-tab]").forEach((btn, idx) => btn.classList.toggle("active", idx === 0));
  document.querySelectorAll("[data-export-panel]").forEach((panel) => {
    panel.classList.toggle("hidden", panel.getAttribute("data-export-panel") !== "curl");
  });

  dom.exportModal.classList.remove("hidden");
}

function buildCurlExport(favorite, baseUrl) {
  const directBody = JSON.stringify({
    operationName: favorite.operationName || undefined,
    query: favorite.query,
    variables: favorite.variables || {},
  });

  const lines = [
    "# 1) Run the saved query exactly as-is, through this dashboard's GraphQL proxy",
    "#    (the proxy handles GasBuddy's CSRF token for you):",
    `curl -s -X POST ${baseUrl}/api/graphql \\`,
    `  -H "Content-Type: application/json" \\`,
    `  -d '${directBody}'`,
    "",
  ];

  if (favorite.mapping) {
    lines.push(
      "# 2) Run it with the saved field mapping applied server-side — best for",
      "#    scripts/automation, since you get a flat array back, e.g.:",
      "#    [{\"name\": \"...\", \"regularPrice\": \"$3.19\", \"lastUpdated\": \"...\", ...}]",
      `curl -s -X POST ${baseUrl}/api/favorites/${favorite.id}/run \\`,
      `  -H "Content-Type: application/json" \\`,
      `  -d '{"variables": {}}'`,
      "",
      "# Tip: pass {\"variables\": {\"lat\": 33.7, \"lng\": -84.4}} to override the",
      "# saved coordinates at call time (e.g. from a script that tracks GPS)."
    );
  }

  return lines.join("\n");
}

function buildHomeAssistantExport(favorite, baseUrl) {
  if (!favorite.mapping) {
    return [
      "# This favorite has no field mapping saved, so Home Assistant would have to",
      "# parse raw GraphQL JSON itself. Go back to the dashboard, fill in the",
      "# Field mapping section, re-save this favorite, then re-export — you'll get",
      "# a ready-to-use REST sensor that returns flat {name, regularPrice, ...} JSON.",
      "",
      "# In the meantime, here's a generic REST sensor hitting the raw proxy:",
      "sensor:",
      "  - platform: rest",
      `    name: "GasBuddy - ${favorite.name}"`,
      `    resource: ${baseUrl}/api/graphql`,
      "    method: POST",
      "    headers:",
      "      Content-Type: application/json",
      `    payload: '${JSON.stringify({ query: favorite.query, variables: favorite.variables || {} })}'`,
      '    value_template: "{{ value_json }}"',
      "    scan_interval: 1800",
    ].join("\n");
  }

  const fieldKeys = Object.keys(favorite.mapping.fields || {}).filter((key) => favorite.mapping.fields[key]);

  return [
    "# Add this to configuration.yaml (or a packages file) and reload/restart.",
    "# It points Home Assistant at the LOCAL dashboard's mapped-run endpoint —",
    "# this machine already knows how to talk to GasBuddy (CSRF token, headers)",
    "# and hands back clean, flat JSON: { mapped: [ {name, regularPrice, ...} ] }",
    "sensor:",
    "  - platform: rest",
    `    name: "GasBuddy - ${favorite.name}"`,
    `    resource: ${baseUrl}/api/favorites/${favorite.id}/run`,
    "    method: POST",
    "    headers:",
    "      Content-Type: application/json",
    '    payload: \'{"variables": {}}\'',
    "    value_template: \"{{ value_json.mapped[0].regularPrice | default('unknown') }}\"",
    '    json_attributes_path: "$.mapped[0]"',
    "    json_attributes:",
    ...fieldKeys.map((key) => `      - ${key}`),
    "    scan_interval: 1800",
    "",
    "# Notes:",
    "# - Replace 'mapped[0]' with another index if you mapped multiple stations",
    "#   and want a different one (the order matches the GraphQL response order).",
    "# - `lastUpdated` is the ISO timestamp GasBuddy posted the price; format it in",
    "#   templates with e.g. {{ as_timestamp(value_json.mapped[0].lastUpdated) | timestamp_custom('%-I:%M %p') }}",
    "# - For dynamic GPS (e.g. a device_tracker), use a `rest_command` + automation",
    "#   instead of a REST sensor, so you can template the POST body's variables.",
  ].join("\n");
}

document.querySelectorAll("[data-export-tab]").forEach((button) => {
  button.addEventListener("click", () => {
    document.querySelectorAll("[data-export-tab]").forEach((b) => b.classList.toggle("active", b === button));
    const target = button.dataset.exportTab;
    document.querySelectorAll("[data-export-panel]").forEach((panel) => {
      panel.classList.toggle("hidden", panel.getAttribute("data-export-panel") !== target);
    });
  });
});

dom.closeExportModal.addEventListener("click", () => dom.exportModal.classList.add("hidden"));
dom.exportModal.addEventListener("click", (event) => {
  if (event.target === dom.exportModal) dom.exportModal.classList.add("hidden");
});

dom.copyExportBtn.addEventListener("click", async () => {
  const visible = document.querySelector("[data-export-panel]:not(.hidden)");
  if (!visible) return;
  try {
    await navigator.clipboard.writeText(visible.textContent);
    dom.copyExportBtn.textContent = "✅ Copied!";
  } catch (err) {
    dom.copyExportBtn.textContent = "Couldn't copy — select & copy manually";
  }
  setTimeout(() => {
    dom.copyExportBtn.textContent = "📋 Copy to clipboard";
  }, 1800);
});

// ---------------------------------------------------------------------------
// Connection settings (manual CSRF/cookie override)
// ---------------------------------------------------------------------------

const TOKEN_SOURCE_LABELS = {
  manual: "manual override",
  http: "automatic (lightweight fetch)",
  "headless-browser": "automatic (headless-browser bypass)",
  none: "none yet",
};

function renderTokenStatus(settings) {
  const sourceLabel = TOKEN_SOURCE_LABELS[settings.tokenSource] || settings.tokenSource;
  const age = settings.tokenFetchedAt ? formatRelativeTime(settings.tokenFetchedAt) : null;

  if (!settings.hasToken) {
    dom.tokenStatusDot.className = "status-dot error";
    dom.tokenStatusText.textContent = settings.headlessBrowserAvailable
      ? "No CSRF token yet — acquiring one (this can take a few seconds the first time)…"
      : "No CSRF token yet, and the headless-browser bypass isn't installed. " +
        "Run `npx playwright install chromium`, or use the manual override below.";
    return;
  }

  dom.tokenStatusDot.className = "status-dot ok";
  dom.tokenStatusText.textContent = age
    ? `Token active — ${sourceLabel}, refreshed ${age}.`
    : `Token active — ${sourceLabel}.`;
}

async function loadSettings() {
  try {
    const settings = await apiFetch("/api/settings");
    dom.settingsHint.textContent = settings.hasManualCsrfToken || settings.hasManualCookie
      ? "A manual override is currently active (takes priority over automatic refresh)."
      : "No manual override — using the automatic headless-browser refresh.";
    renderTokenStatus(settings);
  } catch (err) {
    dom.settingsHint.textContent = "";
    dom.tokenStatusDot.className = "status-dot error";
    dom.tokenStatusText.textContent = `Couldn't load token status: ${err.message}`;
  }
}

dom.refreshTokenBtn.addEventListener("click", async () => {
  dom.refreshTokenBtn.disabled = true;
  dom.tokenStatusDot.className = "status-dot";
  dom.tokenStatusText.textContent = "Refreshing token (solving Cloudflare's challenge can take a few seconds)…";
  try {
    await apiFetch("/api/refresh-token", { method: "POST" });
    await loadSettings();
    await checkConnection();
  } catch (err) {
    dom.tokenStatusDot.className = "status-dot error";
    dom.tokenStatusText.textContent = `Refresh failed: ${err.message}`;
  } finally {
    dom.refreshTokenBtn.disabled = false;
  }
});

dom.saveSettingsBtn.addEventListener("click", async () => {
  try {
    await apiFetch("/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        manualCsrfToken: dom.manualCsrf.value.trim() || undefined,
        manualCookie: dom.manualCookie.value.trim() || undefined,
      }),
    });
    dom.settingsHint.textContent = "Override saved. Re-checking connection…";
    await checkConnection();
    await loadSettings();
  } catch (err) {
    dom.settingsHint.textContent = `Couldn't save settings: ${err.message}`;
  }
});

dom.clearSettingsBtn.addEventListener("click", async () => {
  dom.manualCsrf.value = "";
  dom.manualCookie.value = "";
  try {
    await apiFetch("/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ manualCsrfToken: "", manualCookie: "" }),
    });
    dom.settingsHint.textContent = "Override cleared. Re-checking connection…";
    await checkConnection();
    await loadSettings();
  } catch (err) {
    dom.settingsHint.textContent = `Couldn't clear settings: ${err.message}`;
  }
});

// ---------------------------------------------------------------------------
// Init
// ---------------------------------------------------------------------------

function init() {
  document.querySelectorAll(".tab-btn[data-tab]").forEach((button) => {
    button.addEventListener("click", () => {
      document.querySelectorAll(".tab-btn[data-tab]").forEach((b) => b.classList.toggle("active", b === button));
      const target = button.dataset.tab;
      document.querySelectorAll("[data-tab-panel]").forEach((panel) => {
        panel.classList.toggle("hidden", panel.getAttribute("data-tab-panel") !== target);
      });
    });
  });

  buildFieldPathGrid();
  populateExampleSelect();

  // Start with the GPS example loaded so the page isn't empty.
  loadIntoBuilder(EXAMPLES[0]);
  dom.resultsPath.value = EXAMPLES[0].mapping.resultsPath;

  checkConnection();
  loadFavorites();
  loadSettings();
}

init();

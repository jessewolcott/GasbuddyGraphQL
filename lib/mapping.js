/**
 * Tiny path resolver shared between the server (Node, CommonJS) and the
 * browser (plain <script> tag) so favorites can be replayed with their saved
 * field mapping applied in one place — see server.js `/api/favorites/:id/run`.
 *
 * Path syntax (deliberately small — just enough for GasBuddy's shapes):
 *   "address.line1"                                  -> object.key access
 *   "results[0].name"                                -> array index
 *   "results[]"                                      -> map over every element
 *   "prices[fuelProduct=regular_gas].credit.price"   -> find array element
 *                                                        whose field equals a value
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.GasBuddyMapping = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  function tokenizePath(path) {
    if (!path || !String(path).trim()) return [];
    return String(path).match(/[^.[\]]+|\[[^\]]*\]/g) || [];
  }

  function resolveTokens(value, tokens) {
    if (tokens.length === 0) return value;
    if (value === null || value === undefined) return undefined;

    const token = tokens[0];
    const rest = tokens.slice(1);

    if (token === "[]") {
      if (!Array.isArray(value)) return undefined;
      return value.map((item) => resolveTokens(item, rest));
    }

    if (token.charAt(0) === "[" && token.charAt(token.length - 1) === "]") {
      const inner = token.slice(1, -1).trim();
      if (inner === "") return resolveTokens(value, ["[]"].concat(rest));

      if (/^-?\d+$/.test(inner)) {
        if (!Array.isArray(value)) return undefined;
        return resolveTokens(value[Number(inner)], rest);
      }

      const eqIndex = inner.indexOf("=");
      if (eqIndex !== -1) {
        const key = inner.slice(0, eqIndex).trim();
        const expected = inner.slice(eqIndex + 1).trim();
        if (!Array.isArray(value)) return undefined;
        const found = value.find(
          (item) => item != null && String(item[key]) === expected
        );
        return resolveTokens(found, rest);
      }
      return undefined;
    }

    return resolveTokens(value[token], rest);
  }

  function resolvePath(value, path) {
    return resolveTokens(value, tokenizePath(path));
  }

  /**
   * Apply a saved {resultsPath, fields} mapping to a raw GraphQL response and
   * return a flat array of plain objects — one per station.
   */
  function applyMapping(response, mapping) {
    if (!mapping || !mapping.resultsPath) return [];

    let list = resolvePath(response, mapping.resultsPath);
    if (list === null || list === undefined) return [];
    if (!Array.isArray(list)) list = [list];

    const fields = mapping.fields || {};
    const fieldKeys = Object.keys(fields);

    return list
      .filter((item) => item !== null && item !== undefined)
      .map((item) => {
        const row = {};
        fieldKeys.forEach((key) => {
          const path = fields[key];
          row[key] = path ? resolvePath(item, path) : undefined;
        });
        return row;
      });
  }

  return { tokenizePath, resolvePath, applyMapping };
});

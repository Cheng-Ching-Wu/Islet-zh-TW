// Private subscription addresses stay in the config and the settings editor.
function feedUrl(value) {
  if (typeof value !== "string" || value.length > 4096) return "";
  try {
    const url = new URL(value.trim().replace(/^webcal:/i, "https:"));
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password ? url.href : "";
  } catch { return ""; }
}

function sourceList(value) {
  if (!Array.isArray(value)) return null;
  const seen = new Set(), list = [];
  for (const item of value) {
    const url = feedUrl(item?.url);
    const name = typeof item?.name === "string" ? item.name.trim() : "";
    if (!url || !name || name.length > 80 || typeof item.enabled !== "boolean" || seen.has(url)) return null;
    seen.add(url);
    list.push({ name, url, enabled: item.enabled });
  }
  return list;
}

function fromConfig(config) {
  const url = feedUrl(config.calendarIcsUrl);
  return sourceList(config.calendarSources) ?? (url ? [{ name: "", url, enabled: true }] : []);
}

module.exports = { sourceList, fromConfig };

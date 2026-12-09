// Shared between desktop notes, the notch's list and the on-disk note model.
(function (root) {
  const tagKey = value => value.toLowerCase();
  function normalizeTag(value) {
    if (typeof value !== "string") return "";
    return [...value.trim().replace(/^#+/, "").trim().replace(/\s+/g, " ")].slice(0, 30).join("").trimEnd();
  }
  function normalizeTags(values) {
    const tags = new Map();
    for (const raw of Array.isArray(values) ? values : []) {
      const tag = normalizeTag(raw), key = tagKey(tag);
      if (tag && !tags.has(key)) tags.set(key, tag);
    }
    return [...tags.values()];
  }
  function parseQuery(query) {
    const tags = [], words = [];
    for (const word of query.trim().split(/\s+/)) {
      if (word.startsWith("#")) tags.push(normalizeTag(word));
      else if (word) words.push(word);
    }
    return { tags: normalizeTags(tags).map(tagKey), words: words.map(tagKey) };
  }
  function matches(note, query, selected = "") {
    const keys = (note.tags || []).map(tagKey);
    if (selected && !keys.includes(selected)) return false;
    if (!query.tags.every(tag => keys.includes(tag))) return false;
    const content = tagKey([note.title, note.text, ...(note.tags || [])].join(" "));
    return query.words.every(word => content.includes(word));
  }
  const api = { tagKey, normalizeTag, normalizeTags, parseQuery, matches };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.NoteTags = api;
})(globalThis);

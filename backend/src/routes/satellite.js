/**
 * /api/satellite — live orbital elements from CelesTrak.
 * One public, key-free request fetches the catalog; valid elements are cached
 * in memory and on disk so the hub can serve its last copy offline.
 */
const express = require("express");
const fs = require("fs");
const path = require("path");
const { CATALOG } = require("../services/satelliteCatalog");

const router = express.Router();
const CELESTRAK_URL = process.env.CELESTRAK_URL || "https://celestrak.org/NORAD/elements/gp.php";
const TTL_MS = 6 * 60 * 60 * 1000;
const CACHE_FILE = path.join(path.dirname(process.env.DB_PATH || "./data/hlg.sqlite"), "tle-cache.json");
let memory = null;

function loadDisk() {
  try {
    const value = JSON.parse(fs.readFileSync(CACHE_FILE, "utf8"));
    if (value && Array.isArray(value.satellites) && value.satellites.length) return value;
  } catch {}
  return null;
}
function saveDisk(data) {
  try {
    fs.mkdirSync(path.dirname(CACHE_FILE), { recursive: true });
    fs.writeFileSync(CACHE_FILE, JSON.stringify(data));
  } catch (e) {
    console.warn("[satellite] could not write TLE cache:", e.message);
  }
}

function parseCatalog(text) {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const byNorad = new Map();
  for (let i = 0; i < lines.length - 2; i++) {
    if (!lines[i + 1].startsWith("1 ") || !lines[i + 2].startsWith("2 ")) continue;
    const noradId = Number(lines[i + 1].slice(2, 7));
    if (!Number.isInteger(noradId)) continue;
    byNorad.set(noradId, { name: lines[i], line1: lines[i + 1], line2: lines[i + 2] });
    i += 2;
  }
  return byNorad;
}

async function refresh() {
  const ids = CATALOG.map((entry) => entry.noradId).join(",");
  const url = new URL(CELESTRAK_URL);
  url.searchParams.set("CATNR", ids);
  url.searchParams.set("FORMAT", "TLE");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  let elements;
  try {
    const response = await fetch(url, { signal: ctrl.signal, headers: { Accept: "text/plain" } });
    if (!response.ok) throw new Error(`CelesTrak HTTP ${response.status}`);
    elements = parseCatalog(await response.text());
  } finally {
    clearTimeout(timer);
  }

  const satellites = CATALOG.flatMap((entry) => {
    const tle = elements.get(entry.noradId);
    if (!tle || !entry.match.test(tle.name)) return [];
    return [{
      noradId: entry.noradId, name: tle.name, short: entry.short,
      kind: entry.kind, orbit: entry.orbit, role: entry.role,
      line1: tle.line1, line2: tle.line2,
    }];
  });
  if (!satellites.length) throw new Error("CelesTrak returned no matching TLE records");
  memory = { fetchedAt: Date.now(), satellites };
  saveDisk(memory);
  console.info(`[satellite] refreshed ${satellites.length}/${CATALOG.length} orbital records`);
  return memory;
}

router.get("/tles", async (req, res) => {
  if (!memory) memory = loadDisk();
  const fresh = memory && Date.now() - memory.fetchedAt < TTL_MS;
  if (fresh && !req.query.refresh) return res.json({ ...memory, stale: false });
  try {
    const data = await refresh();
    return res.json({ ...data, stale: false });
  } catch (error) {
    console.warn("[satellite] live refresh failed:", error.message);
    if (memory) return res.json({ ...memory, stale: true });
    return res.status(503).json({ error: "Orbital data is temporarily unavailable. Retry when the Local Hub has internet access." });
  }
});

module.exports = router;

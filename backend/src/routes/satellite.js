/**
 * Key-free CelesTrak GP data. CelesTrak's CATNR selector is a single NORAD
 * catalogue number; passing a comma-separated list can return no records.
 * Fetch the small curated catalog concurrently, validating every TLE.
 */
const express = require("express");
const fs = require("fs");
const path = require("path");
const { CATALOG } = require("../services/satelliteCatalog");

const router = express.Router();
const BASE_URL = process.env.CELESTRAK_URL || "https://celestrak.org/NORAD/elements/gp.php";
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
function parseTle(text, entry) {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  for (let i = 0; i < lines.length - 2; i++) {
    if (!lines[i + 1].startsWith("1 ") || !lines[i + 2].startsWith("2 ")) continue;
    const noradId = Number(lines[i + 1].slice(2, 7));
    if (noradId !== entry.noradId || !entry.match.test(lines[i])) continue;
    return {
      noradId, name: lines[i], short: entry.short, kind: entry.kind,
      orbit: entry.orbit, role: entry.role, line1: lines[i + 1], line2: lines[i + 2],
    };
  }
  return null;
}
async function fetchOne(entry) {
  const url = new URL(BASE_URL);
  url.searchParams.set("CATNR", String(entry.noradId));
  url.searchParams.set("FORMAT", "TLE");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    const response = await fetch(url, {
      signal: ctrl.signal,
      headers: { Accept: "text/plain", "User-Agent": "HimalayanLearningGrid/1.0 (educational satellite tracker)" },
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const body = await response.text();
    const record = parseTle(body, entry);
    if (!record) throw new Error("No matching TLE in response");
    return record;
  } finally {
    clearTimeout(timer);
  }
}
async function refresh() {
  const results = await Promise.allSettled(CATALOG.map(fetchOne));
  const satellites = results.filter((x) => x.status === "fulfilled").map((x) => x.value);
  const failures = results.filter((x) => x.status === "rejected");
  if (!satellites.length) {
    const first = failures[0]?.reason?.message || "No satellite records returned";
    throw new Error(`CelesTrak did not return usable TLE data (${first})`);
  }
  memory = { fetchedAt: Date.now(), satellites };
  saveDisk(memory);
  console.info(`[satellite] refreshed ${satellites.length}/${CATALOG.length} orbital records; ${failures.length} unavailable`);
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
    return res.status(503).json({ error: error.message });
  }
});

module.exports = router;

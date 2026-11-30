const test = require("node:test");
const assert = require("node:assert/strict");

const { answerQuestion } = require("../src/services/aiService");
const { _test: visionTest } = require("../src/services/visionService");

test("AI Tutor answers known questions from the offline knowledge pack", async () => {
  const result = await answerQuestion({
    question: "What is a fraction?",
    student: { id: "test-student", name: "Test", grade: 7, language: "English" },
    missionDone: false,
    preferCloud: false,
  });

  assert.equal(result.mode, "knowledge-pack");
  assert.equal(result.matchedTopic, "Fractions");
  assert.equal(result.fallback, true);
  assert.match(result.text, /part of a whole/i);
});

test("AI Tutor reports when no offline knowledge answer matches", async () => {
  const result = await answerQuestion({
    question: "Explain a topic that is not in the offline pack",
    student: { id: "test-student" },
    missionDone: false,
    preferCloud: false,
  });

  assert.equal(result.mode, "offline");
  assert.equal(result.text, null);
});

test("Field Camera normalizes valid labels and ignores empty names", () => {
  const labels = visionTest.normalizeLabels({
    labels: [
      { category: "mountain", name: "snowy peak", x: 0.4, y: 0.3, parts: [{ name: "ridge", dx: 0.02, dy: 0.01 }] },
      { category: "tree", name: "", x: 0.5, y: 0.5 },
    ],
  });

  assert.equal(labels.length, 1);
  assert.equal(labels[0].category, "mountain");
  assert.equal(labels[0].parts[0].en, "ridge");
});

test("Field Camera extracts JSON from a model response", () => {
  const parsed = visionTest.extractJson('Here is the result: {"labels":[{"name":"river"}]}');
  assert.equal(parsed.labels[0].name, "river");
});

const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");

function unusedPort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      server.close((error) => error ? reject(error) : resolve(port));
    });
  });
}

test("backend starts, serves health, and applies the CORS allowlist", async (t) => {
  const port = await unusedPort();
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "hlg-smoke-"));
  const child = spawn(process.execPath, [path.join(__dirname, "../src/server.js")], {
    cwd: path.join(__dirname, ".."),
    env: {
      ...process.env,
      PORT: String(port),
      DB_PATH: path.join(tempDir, "hlg.sqlite"),
      FRONTEND_URL: "https://frontend.example",
      CORS_ORIGINS: "",
    },
    stdio: "ignore",
  });

  t.after(() => {
    child.kill("SIGTERM");
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  let health;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      health = await fetch(`http://127.0.0.1:${port}/api/health`);
      break;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }

  assert.ok(health, "backend should start within 10 seconds");
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { ok: true, service: "hlg-backend" });

  const allowed = await fetch(`http://127.0.0.1:${port}/api/health`, {
    headers: { Origin: "https://frontend.example" },
  });
  assert.equal(allowed.headers.get("access-control-allow-origin"), "https://frontend.example");

  const blocked = await fetch(`http://127.0.0.1:${port}/api/health`, {
    headers: { Origin: "https://untrusted.example" },
  });
  assert.equal(blocked.headers.get("access-control-allow-origin"), null);
});

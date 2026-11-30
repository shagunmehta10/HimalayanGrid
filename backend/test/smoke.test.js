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

/**
 * On-device object detection fallback for Photo Explorer.
 *
 * Uses the public COCO-SSD model in the browser. No API key and no image
 * upload are required. The model is downloaded from jsDelivr/Google Storage
 * the first time; subsequent loads may use the browser's HTTP cache.
 *
 * COCO-SSD detects common everyday objects, not every Himalayan landscape
 * feature. The returned boxes are approximate and should be checked by users.
 */
let modelPromise;

function loadScript(src, test) {
  if (test()) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = [...document.scripts].find((s) => s.src === src);
    const script = existing || document.createElement("script");
    const timer = setTimeout(() => reject(new Error("The on-device detection model could not be downloaded. Check your internet connection and try again.")), 30000);
    const done = () => { clearTimeout(timer); test() ? resolve() : reject(new Error("The object-detection library did not load correctly.")); };
    script.addEventListener("load", done, { once: true });
    script.addEventListener("error", () => { clearTimeout(timer); reject(new Error("Could not download the on-device detection library.")); }, { once: true });
    if (!existing) {
      script.src = src;
      script.async = true;
      document.head.appendChild(script);
    }
  });
}

async function getModel() {
  if (!modelPromise) {
    modelPromise = (async () => {
      await loadScript(
        "https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js",
        () => Boolean(window.tf)
      );
      await loadScript(
        "https://cdn.jsdelivr.net/npm/@tensorflow-models/coco-ssd@2.2.3/dist/coco-ssd.min.js",
        () => Boolean(window.cocoSsd)
      );
      return window.cocoSsd.load({ base: "lite_mobilenet_v2" });
    })().catch((err) => {
      modelPromise = null;
      throw err;
    });
  }
  return modelPromise;
}

const categoryFor = (name) => {
  if (name === "person") return "person";
  if (["bird", "cat", "dog", "horse", "sheep", "cow", "elephant", "bear", "zebra", "giraffe"].includes(name)) return "animal";
  if (["bicycle", "car", "motorcycle", "airplane", "bus", "train", "truck", "boat"].includes(name)) return "vehicle";
  if (name === "potted plant") return "plant";
  return "other";
};

function loadImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("The photo could not be opened for on-device detection."));
    img.src = dataUrl;
  });
}

export async function detectObjectsLocally(dataUrl) {
  const [model, img] = await Promise.all([getModel(), loadImage(dataUrl)]);
  const predictions = await model.detect(img, 10, 0.45);
  const labels = predictions
    .filter((p) => p.score >= 0.45 && Array.isArray(p.bbox) && p.bbox.length === 4)
    .map((p) => {
      const [x, y, width, height] = p.bbox;
      const name = String(p.class || "object").trim();
      return {
        category: categoryFor(name),
        en: name,
        local: "",
        x: Math.min(1, Math.max(0, (x + width / 2) / img.naturalWidth)),
        y: Math.min(1, Math.max(0, (y + height / 2) / img.naturalHeight)),
        parts: [],
        confidence: p.score,
      };
    });
  return { labels, model: "On-device COCO-SSD (no API key)" };
}

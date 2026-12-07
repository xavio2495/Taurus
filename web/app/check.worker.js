// The checker runs every input of a rule; off the main thread so a phone stays responsive.
// Plain JavaScript: the bundler also copies the file as an asset, and a copied .ts breaks the next type check.
import { check } from "../../circuits/checker/check.js";

self.onmessage = (e) => {
  try {
    self.postMessage({ id: e.data.id, result: check(e.data.bytes) });
  } catch (error) {
    self.postMessage({ id: e.data.id, error: error.message });
  }
};

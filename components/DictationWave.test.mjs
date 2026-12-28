import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { jsx: { runtime: "automatic" }, tsconfigPaths: true });
const React = await jiti.import("react");
const { renderToStaticMarkup } = await jiti.import("react-dom/server");
const { DictationWave } = await jiti.import("./DictationWave.tsx");

test("the dictation wave renders its bar strip for the overlay", () => {
  const html = renderToStaticMarkup(React.createElement(DictationWave, { active: true }));
  assert.match(html, /class="dictation-wave"/);
  assert.equal(html.match(/class="dictation-wave-bar"/g)?.length, 28);
});

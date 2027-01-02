import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { createJiti } from "jiti";

const root = await mkdtemp(join(tmpdir(), "pi-web-dashboard-fill-route-"));

const jiti = createJiti(import.meta.url, {
  alias: { "@": process.cwd() },
  interopDefault: true,
  moduleCache: false,
});
const { POST } = await jiti.import("./route.ts");
const { allowFileRoot } = await jiti.import("../../../../../lib/file-access.ts");
allowFileRoot(root);

after(async () => {
  await rm(root, { recursive: true, force: true });
});

const JSON_HEADERS = { host: "localhost", "Content-Type": "application/json" };

function post(body, headers = JSON_HEADERS) {
  return POST(new Request("http://localhost/api/projects/dashboard/fill", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  }));
}

test("dashboard fill route validates request security, cwd and card before calling a model", async () => {
  let response = await post({ cwd: root, card: "docs" }, { host: "evil.example", "Content-Type": "application/json" });
  assert.equal(response.status, 403);
  response = await post({ cwd: root, card: "docs" }, { host: "localhost", "Content-Type": "text/plain" });
  assert.equal(response.status, 415);
  response = await post({ card: "docs" });
  assert.equal(response.status, 400);
  response = await post({ cwd: join(root, "missing"), card: "docs" });
  assert.equal(response.status, 404);
  response = await post({ cwd: root, card: "unknown" });
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: "Unknown card" });
  response = await post({ cwd: root, card: "docs", prompt: 12 });
  assert.equal(response.status, 400);
  response = await post({ cwd: root, card: "docs", prompt: "x".repeat(4001) });
  assert.equal(response.status, 400);
});

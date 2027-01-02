import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { createJiti } from "jiti";

const root = await mkdtemp(join(tmpdir(), "pi-web-dashboard-run-route-"));
await writeFile(join(root, "package.json"), JSON.stringify({
  scripts: { echo: "node -e \"console.log('route run output')\"" },
}));

const jiti = createJiti(import.meta.url, {
  alias: { "@": process.cwd() },
  interopDefault: true,
  moduleCache: false,
});
const { GET, POST } = await jiti.import("./route.ts");
const { allowFileRoot } = await jiti.import("../../../../../lib/file-access.ts");
allowFileRoot(root);

after(async () => {
  await rm(root, { recursive: true, force: true });
});

const JSON_HEADERS = { host: "localhost", "Content-Type": "application/json" };

function post(body, headers = JSON_HEADERS) {
  return POST(new Request("http://localhost/api/projects/dashboard/run", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  }));
}

function get(query) {
  return GET(new Request(`http://localhost/api/projects/dashboard/run?${query}`));
}

async function waitForDone(cwd, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const response = await get(`cwd=${encodeURIComponent(cwd)}`);
    const body = await response.json();
    const run = body.runs?.[0];
    if (run && run.status !== "running") return run;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error("run did not finish");
}

test("dashboard run route validates requests and only allows detected commands", async () => {
  let response = await post({ cwd: root, command: "npm run echo" }, { host: "evil.example", "Content-Type": "application/json" });
  assert.equal(response.status, 403);
  response = await post({ cwd: root, command: "npm run echo" }, { host: "localhost", "Content-Type": "text/plain" });
  assert.equal(response.status, 415);
  response = await post({ cwd: root, command: "" });
  assert.equal(response.status, 400);
  response = await post({ cwd: root, command: "rm -rf /" });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /Command is not available/);
  response = await post({ cwd: root, action: "stop", runId: "missing" });
  assert.equal(response.status, 404);

  response = await get("id=missing");
  assert.equal(response.status, 404);
  response = await get(`cwd=${encodeURIComponent(join(root, "missing"))}`);
  assert.equal(response.status, 404);

  response = await get(`cwd=${encodeURIComponent(root)}`);
  assert.equal(response.status, 200);
  const listBody = await response.json();
  assert.ok(Array.isArray(listBody.runs));
  assert.ok(Array.isArray(listBody.processes));
});

test("dashboard run route starts a detected command and returns its output", async () => {
  const started = await post({ cwd: root, command: "npm run echo" });
  assert.equal(started.status, 200);
  const startBody = await started.json();
  assert.equal(startBody.run.command, "npm run echo");
  assert.equal(startBody.reused, false);

  const finished = await waitForDone(root);
  assert.equal(finished.status, "exited");
  assert.equal(finished.exitCode, 0);

  const detail = await get(`id=${encodeURIComponent(finished.id)}`);
  assert.equal(detail.status, 200);
  const detailBody = await detail.json();
  assert.match(detailBody.output, /route run output/);

  const stopped = await post({ cwd: root, action: "stop", runId: finished.id });
  assert.equal(stopped.status, 200);
  assert.equal((await stopped.json()).run.status, "exited");
});

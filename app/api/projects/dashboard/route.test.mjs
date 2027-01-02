import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { createJiti } from "jiti";

const root = await mkdtemp(join(tmpdir(), "pi-web-project-dashboard-route-"));
const cwd = join(root, "project");
const denied = join(root, "denied");
await mkdir(cwd, { recursive: true });
await mkdir(denied, { recursive: true });
await writeFile(join(cwd, "package.json"), JSON.stringify({ scripts: { dev: "next dev" } }));
await writeFile(join(cwd, "TODO.md"), "# TODO\n\n- [ ] route task\n");

const jiti = createJiti(import.meta.url, {
  alias: { "@": process.cwd() },
  interopDefault: true,
  moduleCache: false,
});
const { GET } = await jiti.import("./route.ts");
const { allowFileRoot } = await jiti.import("../../../../lib/file-access.ts");
allowFileRoot(cwd);

after(async () => {
  await rm(root, { recursive: true, force: true });
});

function get(cwdParam) {
  const query = cwdParam === undefined ? "" : `?cwd=${encodeURIComponent(cwdParam)}`;
  return GET(new Request(`http://localhost/api/projects/dashboard${query}`));
}

test("project dashboard route refuses a missing, invalid or untrusted cwd", async () => {
  let response = await get();
  assert.equal(response.status, 400);

  response = await get("relative/path");
  assert.equal(response.status, 400);

  response = await get(join(cwd, "missing"));
  assert.equal(response.status, 404);

  response = await get(join(cwd, "TODO.md"));
  assert.equal(response.status, 400);

  response = await get(denied);
  assert.equal(response.status, 403);
});

test("project dashboard route returns the project overview", async () => {
  const response = await get(cwd);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.root, cwd);
  assert.equal(body.todo.total, 1);
  assert.equal(body.run.commands[0].command, "npm run dev");
  assert.equal(body.docs[0].relativePath, "TODO.md");
});

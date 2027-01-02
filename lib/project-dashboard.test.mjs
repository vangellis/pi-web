import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, {
  alias: { "@": process.cwd() },
  interopDefault: true,
  moduleCache: false,
});
const { readProjectDashboard } = await jiti.import("./project-dashboard.ts");

async function withProject(files, fn) {
  const root = await mkdtemp(join(tmpdir(), "pi-web-dashboard-"));
  try {
    for (const [relativePath, content] of Object.entries(files)) {
      const path = join(root, relativePath);
      await mkdir(join(path, ".."), { recursive: true });
      await writeFile(path, content);
    }
    await fn(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("dashboard reads docs, plan checkboxes, run commands and architecture from a project", async () => {
  await withProject({
    "package.json": JSON.stringify({
      scripts: { test: "node --test", build: "tsc", dev: "next dev" },
      dependencies: { next: "16.5.1", react: "19.2.0" },
      devDependencies: { typescript: "^5.9.0", tailwindcss: "^4.1.0" },
      engines: { node: ">=24" },
    }),
    "Makefile": "install:\n\tnpm install\n\ncheck:\n\tnpm test\n",
    "README.md": "# Demo project\n\n## Quick Start\n\n```bash\nnpm install\nnpm run dev\n```\n",
    "TODO.md": "# TODO\n\n- [ ] first task\n- [x] second task\n- [ ] third task\n",
    "PLAN.md": "# Plan\n\n- [ ] later step\n",
    "docs/architecture.md": "# Architecture Overview\n\nHow it fits.\n",
    "docs/guide.md": "# User guide\n",
    "docs/agents/notes.md": "# Agent notes\n",
    "other/notes.md": "# Other notes\n",
    "src/index.ts": "export const a = 1;\n",
    "src/lib/b.ts": "export const b = 2;\n",
    "src/lib/c.ts": "export const c = 3;\n",
  }, async (root) => {
    const data = await readProjectDashboard(root);
    assert.equal(data.name, root.split("/").at(-1));
    assert.equal(data.todo.total, 4);
    assert.equal(data.todo.done, 1);
    assert.deepEqual(data.todo.items.map((item) => item.text), ["first task", "second task", "third task", "later step"]);
    assert.equal(data.todo.files[0].relativePath, "TODO.md");
    assert.equal(data.todo.files[0].path, join(root, "TODO.md"));

    assert.equal(data.docs[0].relativePath, "README.md");
    assert.equal(data.docs[0].title, "Demo project");
    assert.ok(data.docs.some((doc) => doc.relativePath === "docs/architecture.md" && doc.title === "Architecture Overview"));
    assert.ok(data.docs.some((doc) => doc.relativePath === "other/notes.md"));

    assert.equal(data.run.packageManager, "npm");
    assert.deepEqual(data.run.commands.slice(0, 3).map((item) => item.command), ["npm run dev", "npm run build", "npm run test"]);
    assert.ok(data.run.commands.some((item) => item.command === "make install" && item.source === "Makefile"));
    assert.ok(data.run.commands.some((item) => item.command === "npm install" && item.source === "README"));
    assert.ok(data.run.commands.length <= 12);

    assert.ok(data.architecture.stack.includes("Next.js 16"));
    assert.ok(data.architecture.stack.includes("React 19"));
    assert.ok(data.architecture.stack.includes("TypeScript 5"));
    assert.ok(data.architecture.stack.includes("Tailwind CSS 4"));
    assert.ok(data.architecture.stack.includes("Node.js 24"));
    const srcModule = data.architecture.modules.find((module) => module.name === "src");
    assert.ok(srcModule, "src is listed as a module");
    assert.equal(srcModule.files, 3);
    assert.ok(data.architecture.docs.some((doc) => doc.relativePath === "docs/architecture.md"));
    assert.ok(data.architecture.docs.some((doc) => doc.relativePath === "docs/agents/notes.md"));
    assert.ok(!data.architecture.docs.some((doc) => doc.relativePath === "docs/guide.md"));
    assert.match(data.generatedAt, /^\d{4}-\d{2}-\d{2}T/);
  });
});

test("dashboard falls back to README checkboxes and skips symlinks", async () => {
  const outside = await mkdtemp(join(tmpdir(), "pi-web-dashboard-outside-"));
  await writeFile(join(outside, "secret.md"), "# Secret\n\n- [ ] do not leak\n");
  try {
    await withProject({
      "README.md": "# Fallback\n\n## TODO\n\n- [ ] ship it\n- [x] draft\n",
    }, async (root) => {
      await symlink(join(outside, "secret.md"), join(root, "docs-secret.md"));
      await mkdir(join(root, "docs"), { recursive: true });
      await symlink(join(outside, "secret.md"), join(root, "docs", "secret.md"));
      const data = await readProjectDashboard(root);
      assert.equal(data.todo.total, 2);
      assert.deepEqual(data.todo.items.map((item) => item.text), ["ship it", "draft"]);
      assert.ok(!data.docs.some((doc) => doc.relativePath.includes("secret")), "symlinked docs are not listed");
      assert.deepEqual(data.run.commands, []);
      assert.deepEqual(data.architecture.stack, []);
      assert.deepEqual(data.architecture.modules, []);
    });
  } finally {
    await rm(outside, { recursive: true, force: true });
  }
});

test("run commands come from an AGENT.md Commands section for non-JS projects", async () => {
  await withProject({
    "AGENT.md": "# Streamlit app\n\n## Commands\n\n```bash\ncd /work/tinyflower\npython3 -m venv .venv   # once\n.venv/bin/streamlit run run.py   # again\n.venv/bin/pytest tests/ -q\n```\n",
    "requirements.txt": "streamlit\npytest\n",
  }, async (root) => {
    const data = await readProjectDashboard(root);
    const commands = data.run.commands.map((item) => ({ name: item.name, command: item.command, source: item.source }));
    assert.deepEqual(commands, [
      { name: "python3", command: "python3 -m venv .venv", source: "docs" },
      { name: "streamlit run", command: ".venv/bin/streamlit run run.py", source: "docs" },
      { name: "pytest", command: ".venv/bin/pytest tests/ -q", source: "docs" },
    ]);
  });
});

test("a plan file without checkboxes is still listed for the plan card", async () => {
  await withProject({
    "PLAN.md": "# Plan\n\nJust prose, no checklist.\n",
  }, async (root) => {
    const data = await readProjectDashboard(root);
    assert.equal(data.todo.total, 0);
    assert.deepEqual(data.todo.files.map((file) => file.relativePath), ["PLAN.md"]);
    assert.equal(data.todo.files[0].title, "Plan");
  });
});

test("dashboard handles a missing unreadable root as empty data", async () => {
  const missing = join(tmpdir(), `pi-web-dashboard-missing-${Date.now()}`);
  const data = await readProjectDashboard(missing);
  assert.equal(data.todo.total, 0);
  assert.deepEqual(data.docs, []);
  assert.deepEqual(data.run.commands, []);
  assert.deepEqual(data.architecture.modules, []);
});

import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, {
  alias: { "@": process.cwd() },
  interopDefault: true,
  moduleCache: false,
});
const {
  findDashboardRunCommand,
  getDashboardRun,
  listDashboardRuns,
  rememberDashboardRunCommands,
  startDashboardRun,
  stopDashboardRun,
} = await jiti.import("./project-dashboard-runs.ts");

async function waitForRun(id, predicate, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const run = getDashboardRun(id);
    if (run && predicate(run)) return run;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`run ${id} did not settle`);
}

test("dashboard runs capture output and report their final status", async () => {
  const cwd = process.cwd();
  const started = startDashboardRun(cwd, "echo", "node -e \"console.log('hello dashboard'); console.error('oops')\"");
  assert.equal(started.reused, false);
  assert.equal(started.run.status, "running");

  const finished = await waitForRun(started.run.id, (run) => run.status !== "running");
  assert.equal(finished.status, "exited");
  assert.equal(finished.exitCode, 0);
  assert.match(finished.output, /hello dashboard/);
  assert.match(finished.output, /oops/);
  assert.equal(finished.truncated, false);
  assert.ok(listDashboardRuns(cwd).some((run) => run.id === started.run.id));
});

test("dashboard runs reuse and stop a running command", async () => {
  const cwd = process.cwd();
  try {
    const command = "node -e \"console.log('waiting'); setTimeout(() => {}, 10000)\"";
    const first = startDashboardRun(cwd, "wait", command);
    const second = startDashboardRun(cwd, "wait", command);
    assert.equal(first.reused, false);
    assert.equal(second.reused, true);
    assert.equal(second.run.id, first.run.id);

    const stopped = stopDashboardRun(first.run.id);
    assert.equal(stopped?.status, "stopped");
    const settled = await waitForRun(first.run.id, (run) => run.status === "stopped");
    assert.equal(settled.status, "stopped");
    assert.equal(stopDashboardRun("missing"), null);
  } finally {
    const active = listDashboardRuns(cwd).filter((run) => run.status === "running");
    for (const run of active) stopDashboardRun(run.id);
  }
});

test("remembered run commands stay editable through the allow-list", () => {
  const cwd = `/tmp/pi-web-dashboard-remember-${Date.now()}`;
  rememberDashboardRunCommands(cwd, [
    { name: "dev", command: "npm run dev" },
    { name: "check", command: "npm run check" },
  ]);
  assert.deepEqual(findDashboardRunCommand(cwd, "npm run check", []), { name: "check", command: "npm run check" });
  assert.equal(findDashboardRunCommand(cwd, "rm -rf /", []), null);
  assert.deepEqual(
    findDashboardRunCommand(cwd, "npm run dev", [{ name: "detected", command: "npm run dev" }]),
    { name: "detected", command: "npm run dev" },
  );
});

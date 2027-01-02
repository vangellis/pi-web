import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, {
  jsx: { runtime: "automatic" },
  tsconfigPaths: true,
});
const React = await jiti.import("react");
const { renderToStaticMarkup } = await jiti.import("react-dom/server");
const { I18nProvider } = await jiti.import("@/hooks/useI18n");
const { ProjectDashboard, ProjectDashboardView } = await jiti.import("./ProjectDashboard.tsx");
const source = await readFile(new URL("./ProjectDashboard.tsx", import.meta.url), "utf8");
const css = await readFile(new URL("../app/dashboard.css", import.meta.url), "utf8");

const h = React.createElement;
const noop = () => {};
const NOW = Date.now();

function session(id, { project = "/home/dev/pi-web", modified = NOW, ...rest } = {}) {
  return {
    id,
    path: `${project}/${id}.jsonl`,
    cwd: project,
    projectRoot: project,
    projectKey: project,
    created: new Date(modified).toISOString(),
    modified: new Date(modified).toISOString(),
    messageCount: 4,
    firstMessage: `first ${id}`,
    ...rest,
  };
}

const data = {
  root: "/home/dev/pi-web",
  name: "pi-web",
  generatedAt: new Date(NOW).toISOString(),
  todo: {
    total: 2,
    done: 1,
    items: [
      { text: "open task", done: false, path: "/home/dev/pi-web/TODO.md", relativePath: "TODO.md", line: 3 },
      { text: "finished task", done: true, path: "/home/dev/pi-web/TODO.md", relativePath: "TODO.md", line: 4 },
    ],
    files: [{ path: "/home/dev/pi-web/TODO.md", relativePath: "TODO.md", title: "TODO" }],
  },
  docs: [
    { path: "/home/dev/pi-web/README.md", relativePath: "README.md", title: "Pi Web", group: "root" },
    { path: "/home/dev/pi-web/docs/architecture.md", relativePath: "docs/architecture.md", title: "Architecture", group: "docs" },
  ],
  run: {
    packageManager: "npm",
    commands: [
      { name: "dev", command: "npm run dev", source: "package.json" },
      { name: "install", command: "npm install", source: "README" },
    ],
  },
  architecture: {
    stack: ["Next.js 16", "TypeScript 5"],
    modules: [{ name: "src", files: 3, capped: false }],
    docs: [{ path: "/home/dev/pi-web/docs/architecture.md", relativePath: "docs/architecture.md", title: "Architecture", group: "docs" }],
  },
};

function render(overrides = {}) {
  const sessions = overrides.sessions ?? [
    session("running-one", { modified: NOW - 1000 }),
    session("older", { modified: NOW - 60_000 }),
    session("elsewhere", { project: "/home/dev/other", modified: NOW }),
  ];
  const html = renderToStaticMarkup(h(I18nProvider, null, h(ProjectDashboardView, {
    root: "/home/dev/pi-web",
    name: "pi-web",
    data: overrides.data ?? data,
    sessions,
    runningSessionIds: overrides.runningSessionIds ?? new Set(["running-one"]),
    loading: overrides.loading ?? false,
    error: overrides.error ?? null,
    onRefresh: noop,
    onOpenFile: noop,
    onOpenSession: noop,
    onOpenTerminal: noop,
    onCreateSession: overrides.onCreateSession ?? noop,
    runs: overrides.runs ?? [],
    processes: overrides.processes ?? [],
    startingCommand: overrides.startingCommand ?? null,
    runError: overrides.runError ?? null,
    outputRunId: overrides.outputRunId ?? null,
    outputRun: overrides.outputRun ?? null,
    onStartRun: noop,
    onStopRun: noop,
    onToggleOutput: noop,
    fills: overrides.fills ?? {},
    fillLoading: overrides.fillLoading ?? null,
    fillErrors: overrides.fillErrors ?? {},
    onFill: noop,
    ...(overrides.settings ? { settings: overrides.settings } : {}),
  })));
  return html.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
}

test("project dashboard lays out every card from the project data", () => {
  const html = render();
  for (const title of ["Documentation", "TODO list", "Plan", "How to run", "Runs", "Architecture", "Sessions"]) {
    assert.ok(html.includes(`>${title}</h3>`), `${title} card is rendered`);
  }
  assert.match(html, /<h2 class="project-dashboard-title" dir="auto">pi-web<\/h2>/);
  assert.match(html, /class="project-dashboard-root" title="\/home\/dev\/pi-web">~\/pi-web<\/span>/);
  assert.match(html, /Terminal/);
  assert.match(html, /1 of 2 done/);
  assert.match(html, /style="width:50%"/);
  assert.match(html, /<div class="project-dashboard-todo-item"><button type="button" role="checkbox" aria-checked="false" aria-label="open task" title="Select task" class="project-dashboard-check">/);
  assert.match(html, /<button type="button" class="project-dashboard-todo-open" title="TODO\.md:3">/);
  assert.match(html, /<div class="project-dashboard-todo-item is-done"><button type="button" role="checkbox" aria-checked="true" aria-label="finished task" class="project-dashboard-check" disabled="">/);
  assert.match(html, /<button type="button" class="project-dashboard-todo-open" title="TODO\.md:4">/);
  assert.match(html, /<button type="button" class="project-dashboard-card-action">Questionnaire<\/button>/, "the Plan card has its Questionnaire action");
  assert.match(source, /buildTodoImplementationPrompt\(selectedTodo\.map/);
  assert.match(source, /buildPlanQuestionnairePrompt\(\)/);
  assert.match(source, /onCreateSession\?\.\(buildPlanQuestionnairePrompt\(\)\)/);
  assert.match(source, /setSelectedTodoKeys/);
  assert.match(source, /className="project-dashboard-card-action"/);
  assert.ok(html.indexOf("open task") < html.indexOf("finished task"), "open tasks lead the list");
  assert.match(html, /class="project-dashboard-row" title="\/home\/dev\/pi-web\/TODO\.md"><span class="project-dashboard-row-icon"[\s\S]*?<span class="project-dashboard-row-title" dir="auto">TODO<\/span><span class="project-dashboard-row-sub" dir="auto">TODO\.md<\/span><\/span><span class="project-dashboard-row-meta">1 of 2 done<\/span><\/button>/, "the plan card lists the plan file and its progress");

  assert.match(html, /2 docs/);
  assert.match(html, /class="project-dashboard-row-title" dir="auto">Pi Web<\/span><span class="project-dashboard-row-sub" dir="auto">README\.md<\/span>/);

  assert.match(html, /npm/);
  assert.match(html, /<code class="project-dashboard-command-code" dir="ltr">npm run dev<\/code>/);
  assert.match(html, />Run<\/button>/);
  assert.doesNotMatch(html, />Copy<\/button>/);

  assert.match(html, /Next\.js 16/);
  assert.match(html, /TypeScript 5/);
  assert.match(html, /<span class="project-dashboard-module-name" dir="auto">src<\/span><span class="project-dashboard-module-count">3 files<\/span>/);
  assert.match(html, /class="project-dashboard-row-title" dir="auto">Architecture<\/span><span class="project-dashboard-row-sub" dir="auto">docs\/architecture\.md<\/span>/);

  assert.match(html, /2 sessions/, "sessions from another project are not counted");
  assert.equal((html.match(/first running-one/g) ?? []).length, 1, "sessions appear only in the Sessions card");
  assert.equal((html.match(/first older/g) ?? []).length, 1, "sessions appear only in the Sessions card");
  assert.doesNotMatch(html, /first elsewhere/);
  assert.match(html, /project-dashboard-session-dot is-running/);
  assert.doesNotMatch(html, /Running: 1/, "sessions are not counted as Runs");
  assert.doesNotMatch(html, /Latest activity/, "Runs no longer duplicates the latest session");
  assert.match(html, /4 messages/);
  assert.match(html, /Nothing is running/);
});

test("project dashboard renders empty states and keeps its own ids unique", () => {
  const html = render({
    data: {
      ...data,
      todo: { total: 0, done: 0, items: [], files: [] },
      docs: [],
      run: { packageManager: null, commands: [] },
      architecture: { stack: [], modules: [], docs: [] },
    },
    sessions: [],
  });
  assert.match(html, /No TODO items found/);
  assert.match(html, /No plan files found/);
  assert.match(html, /No documentation found/);
  assert.match(html, /No run commands detected/);
  assert.match(html, /No architecture docs or modules detected/);
  assert.match(html, /No sessions yet/);
  assert.match(html, /Nothing is running/);
  assert.match(html, /id="[^"]+-todo"/);
  assert.match(css, /grid-template-columns: repeat\(auto-fit, minmax\(280px, 1fr\)\);/);
});

test("project dashboard shows its loading shell and an error banner", () => {
  const loading = renderToStaticMarkup(h(I18nProvider, null, h(ProjectDashboard, {
    root: "/home/dev/pi-web",
    name: "pi-web",
    sessions: [],
    runningSessionIds: new Set(),
    onOpenFile: noop,
    onOpenSession: noop,
  })));
  assert.match(loading, /Loading project dashboard…/);

  const errored = render({ sessions: [], runningSessionIds: new Set(), error: "Access denied" });
  assert.match(errored, /Could not load the project dashboard: Access denied/);
  assert.match(errored, /Retry/);
  assert.match(source, /\/api\/projects\/dashboard\?cwd=/);
  assert.match(source, /\/api\/projects\/dashboard\/run\?cwd=/);
});

test("each card exposes a Fill action and renders its strict LLM fill", () => {
  const html = render({
    fills: {
      docs: { card: "docs", summary: "Docs overview", notes: [{ path: "README.md", note: "Start here" }] },
      todo: { card: "todo", summary: "Generated tasks", items: [{ text: "Ship it", done: false }] },
      plan: { card: "plan", summary: "Plan overview", steps: [{ title: "Step one", detail: "Do the work" }] },
      run: {
        card: "run",
        summary: "Run overview",
        commands: [{ name: "start", command: "npm run start", description: "Starts production" }],
      },
      architecture: {
        card: "architecture",
        summary: "Arch overview",
        stack: ["React"],
        modules: [{ name: "components", role: "UI" }],
        risks: ["One risk"],
      },
      sessions: { card: "sessions", summary: "Sessions overview", themes: ["Sidebar"] },
      runs: { card: "runs", summary: "Runs overview", nextSteps: ["Run checks"] },
    },
  });
  assert.equal((html.match(/class="project-dashboard-fill-button"/g) ?? []).length, 7);
  assert.equal((html.match(/aria-label="Fill: /g) ?? []).length, 7);
  assert.match(source, /onClick=\{\(\) => onFill\(card\)\}/);
  assert.match(html, /Docs overview/);
  assert.match(html, /Start here/);
  assert.match(html, /Generated tasks/);
  assert.match(html, /Ship it/);
  assert.match(html, /Plan overview/);
  assert.match(html, /Step one/);
  assert.match(html, /Run overview/);
  assert.match(html, /Starts production/);
  assert.match(html, /Arch overview/);
  assert.match(html, /One risk/);
  assert.match(html, /Sessions overview/);
  assert.match(html, /Sidebar/);
  assert.match(html, /Runs overview/);
  assert.match(html, /Run checks/);
  assert.doesNotMatch(html, /npm run dev/, "a filled run card replaces the detected command list");
});

test("how-to-run and runs cards show the same command run and its output", () => {
  const startedAt = NOW;
  const run = {
    id: "run-1",
    name: "dev",
    command: "npm run dev",
    status: "running",
    exitCode: null,
    startedAt,
    endedAt: null,
  };
  const html = render({
    runs: [run],
    outputRunId: "run-1",
    outputRun: { ...run, output: "ready on 3000\n", truncated: false },
  });
  assert.match(html, /Running: 1/);
  assert.match(html, /class="project-dashboard-copy"[^>]*>Output<\/button>/);
  assert.match(html, /class="project-dashboard-copy"[^>]*>Stop<\/button>/);
  assert.match(html, /ready on 3000/);
  assert.match(html, /class="project-dashboard-output-text"/);
  assert.match(html, /<button[^>]*disabled=""[^>]*>Running<\/button>/);
  assert.match(source, /\/api\/projects\/dashboard\/fill/);
  assert.match(source, /action: "stop"/);
  assert.match(source, /body: JSON.stringify\(\{ cwd: root, command \}\)/);

  const starting = render({ runs: [], startingCommand: "npm run dev" });
  assert.match(starting, />Starting…<\/button>/);
  const fillError = render({ fillErrors: { todo: "Model failed" }, fillLoading: "plan" });
  assert.match(fillError, /Model failed/);
  assert.match(fillError, />Filling…<\/button>/);
});

test("runs card shows commands running outside the dashboard and marks them running", () => {
  const html = render({
    processes: [{ name: "dev", command: "npm run dev", pid: 4321 }],
  });
  assert.match(html, /Running: 1/);
  assert.match(html, /npm run dev · PID 4321/);
  assert.match(html, /<button[^>]*disabled=""[^>]*>Running<\/button>/);
  assert.doesNotMatch(html, /Latest activity/);
});

test("every card has a ? disclosure that explains where its data comes from", () => {
  const html = render();
  assert.equal((html.match(/<details class="project-dashboard-help">/g) ?? []).length, 7);
  for (const title of ["Documentation", "TODO list", "Plan", "How to run", "Runs", "Architecture", "Sessions"]) {
    assert.match(html, new RegExp(`<summary aria-label="How this works: ${title}"`));
  }
  assert.match(html, /Parses checkboxes \(- \[ \] \/ - \[x\]\) from TODO, TASKS, PLAN or ROADMAP files/);
  assert.match(html, /Lists plan files \(TODO, PLAN, TASKS, ROADMAP\) found in the project/);
  assert.match(html, /package\.json scripts, Makefile targets and README quick-start blocks/);
  assert.match(html, /Detects the stack from package\.json dependencies and engines/);
  assert.match(css, /\.project-dashboard-help-body \{/);
  assert.match(source, /<details className="project-dashboard-help">/);
});

test("dashboard settings hide cards, disable Fill and hide its cached fill", () => {
  const settings = {
    docs: { enabled: false, fill: true, prompt: "docs prompt" },
    todo: { enabled: true, fill: false, prompt: "todo prompt" },
    plan: { enabled: true, fill: true, prompt: "plan prompt" },
    run: { enabled: true, fill: true, prompt: "run prompt" },
    runs: { enabled: true, fill: true, prompt: "runs prompt" },
    architecture: { enabled: true, fill: true, prompt: "architecture prompt" },
    sessions: { enabled: true, fill: true, prompt: "sessions prompt" },
  };
  const html = render({
    settings,
    fills: {
      todo: { card: "todo", summary: "Hidden generated todo", items: [{ text: "Generated task", done: false }] },
    },
  });
  assert.doesNotMatch(html, />Documentation<\/h3>/, "a disabled card is not rendered");
  assert.equal((html.match(/class="project-dashboard-card"/g) ?? []).length, 6);
  assert.equal((html.match(/class="project-dashboard-fill-button"/g) ?? []).length, 5, "only enabled Fill buttons are rendered");
  assert.match(html, /open task/, "auto TODO data still shows when Fill is off");
  assert.doesNotMatch(html, /Hidden generated todo/, "a disabled Fill hides its cached generated text");
  assert.match(html, /Lists plan files/);

  const allHidden = render({
    settings: Object.fromEntries(Object.entries(settings).map(([card, value]) => [card, { ...value, enabled: false }])),
  });
  assert.match(allHidden, /All dashboard cards are hidden in Settings › Project dashboard\./);
  assert.doesNotMatch(allHidden, /class="project-dashboard-card"/);
  assert.match(source, /prompt: settings\[card\]\.prompt/);
});

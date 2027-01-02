import { constants as fsConstants } from "fs";
import { lstat, open, readdir } from "fs/promises";
import { basename, join, relative, sep } from "path";
import type {
  DashboardArchitecture,
  DashboardDoc,
  DashboardModule,
  DashboardRun,
  DashboardRunCommand,
  DashboardTodo,
  DashboardTodoItem,
  ProjectDashboardData,
} from "./project-dashboard-types";

const SKIP_DIRS = new Set([
  ".git", ".next", ".nuxt", ".output", ".turbo", ".cache", ".idea", ".vscode", ".claude", ".venv", "venv",
  "__pycache__", "node_modules", "bower_components", "dist", "build", "out", "coverage", "target", "vendor",
]);
const DOC_EXTENSIONS = /\.(md|mdx)$/i;
const MAX_DOCS = 200;
const MAX_DOC_DEPTH = 4;
const MAX_VISITED_ENTRIES = 5000;
const MAX_TODO_ITEMS = 160;
const MAX_TODO_BYTES = 128 * 1024;
const MAX_DOC_TITLE_BYTES = 4096;
const MAX_README_BYTES = 128 * 1024;
const MAX_COMMANDS = 12;
const MAX_MODULE_FILES = 200;
const MAX_MODULES = 12;
const MAX_ARCHITECTURE_DOCS = 30;

const TODO_NAMES = new Set([
  "todo.md", "todo.txt", "plan.md", "plan.txt", "tasks.md", "tasks.txt", "roadmap.md", "roadmap.txt",
  "todo", "plan", "tasks", "roadmap",
]);

const SCRIPT_PRIORITY = ["dev", "start", "build", "test", "lint", "typecheck", "check", "format"];

const RUN_DOC_NAMES = new Set([
  "readme.md", "readme.mdx", "agent.md", "agents.md", "context.md", "plan.md", "status.md",
]);

function posixRelative(root: string, path: string): string {
  return relative(root, path).split(sep).join("/");
}

function cleanTitle(value: string): string {
  return value.replace(/\s+#+\s*$/, "").replace(/[`*_~]/g, "").trim();
}

function extractMarkdownTitle(text: string, fallback: string): string {
  const match = /^#{1,2}\s+(.+?)\s*$/m.exec(text);
  const title = match ? cleanTitle(match[1]) : "";
  return title || fallback;
}

/** Reads a regular, non-symlink file up to `maxBytes`; null when absent or not a file. */
async function readBoundedText(path: string, maxBytes: number): Promise<string | null> {
  try {
    const stat = await lstat(path);
    if (!stat.isFile() || stat.isSymbolicLink()) return null;
    const flags = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0);
    const handle = await open(path, flags);
    try {
      const length = Math.min(stat.size, maxBytes);
      if (length <= 0) return "";
      const buffer = Buffer.alloc(length);
      const { bytesRead } = await handle.read(buffer, 0, length, 0);
      return buffer.subarray(0, bytesRead).toString("utf8");
    } finally {
      await handle.close();
    }
  } catch {
    return null;
  }
}

async function scanDocs(root: string): Promise<DashboardDoc[]> {
  const docs: DashboardDoc[] = [];
  let visited = 0;

  async function walk(dir: string, depth: number) {
    if (depth > MAX_DOC_DEPTH || docs.length >= MAX_DOCS || visited >= MAX_VISITED_ENTRIES) return;
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (docs.length >= MAX_DOCS || visited >= MAX_VISITED_ENTRIES) return;
      visited++;
      if (entry.isSymbolicLink()) continue;
      const fullPath = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name.startsWith(".") || SKIP_DIRS.has(entry.name)) continue;
        await walk(fullPath, depth + 1);
        continue;
      }
      if (!entry.isFile() || !DOC_EXTENSIONS.test(entry.name)) continue;
      const relativePath = posixRelative(root, fullPath);
      const preview = await readBoundedText(fullPath, MAX_DOC_TITLE_BYTES);
      const fallback = basename(entry.name).replace(/\.(md|mdx)$/i, "");
      const group: DashboardDoc["group"] = !relativePath.includes("/")
        ? "root"
        : relativePath.startsWith("docs/")
          ? "docs"
          : "other";
      docs.push({
        path: fullPath,
        relativePath,
        title: preview === null ? fallback : extractMarkdownTitle(preview, fallback),
        group,
      });
    }
  }

  await walk(root, 0);
  const rank = (doc: DashboardDoc) => {
    const lower = doc.relativePath.toLowerCase();
    if (lower === "readme.md" || lower === "readme.mdx") return 0;
    if (doc.group === "root") return 1;
    if (doc.group === "docs") return 2;
    return 3;
  };
  return docs.sort((a, b) => rank(a) - rank(b)
    || a.relativePath.localeCompare(b.relativePath, undefined, { numeric: true, sensitivity: "base" }));
}

function parseTodoItems(text: string, path: string, relativePath: string): DashboardTodoItem[] {
  const items: DashboardTodoItem[] = [];
  const lines = text.split(/\r?\n/);
  for (let index = 0; index < lines.length && items.length < MAX_TODO_ITEMS; index++) {
    const match = /^\s*(?:[-*+]|\d+\.)\s+\[([ xX])\]\s+(.+?)\s*$/.exec(lines[index]);
    if (!match) continue;
    const content = match[2].replace(/\s+/g, " ").trim();
    if (!content) continue;
    items.push({ text: content, done: match[1].toLowerCase() === "x", path, relativePath, line: index + 1 });
  }
  return items;
}

async function collectTodo(root: string, docs: readonly DashboardDoc[]): Promise<DashboardTodo> {
  const candidates: { path: string; relativePath: string; title: string; priority: number }[] = [];
  const seen = new Set<string>();
  const addCandidate = (doc: { path: string; relativePath: string; title: string }) => {
    const lowerBase = basename(doc.relativePath).toLowerCase();
    if (!TODO_NAMES.has(lowerBase) || seen.has(doc.path)) return;
    seen.add(doc.path);
    const priority = lowerBase.startsWith("todo") ? 0 : lowerBase.startsWith("plan") ? 1 : lowerBase.startsWith("tasks") ? 2 : 3;
    candidates.push({ ...doc, priority });
  };

  // Root-level plan files with other extensions (TODO, PLAN without .md).
  try {
    const entries = await readdir(root, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile() || entry.isSymbolicLink()) continue;
      if (!TODO_NAMES.has(entry.name.toLowerCase())) continue;
      const path = join(root, entry.name);
      const relativePath = posixRelative(root, path);
      const preview = await readBoundedText(path, MAX_TODO_BYTES);
      if (preview === null) continue;
      addCandidate({ path, relativePath, title: extractMarkdownTitle(preview, basename(entry.name).replace(/\.[^.]+$/, "")) });
    }
  } catch {
    // Unreadable root: no plan files.
  }
  for (const doc of docs) addCandidate(doc);
  candidates.sort((a, b) => a.priority - b.priority
    || Number(a.relativePath.includes("/")) - Number(b.relativePath.includes("/"))
    || a.relativePath.localeCompare(b.relativePath, undefined, { numeric: true, sensitivity: "base" }));

  const items: DashboardTodoItem[] = [];
  const files: DashboardTodo["files"] = [];
  for (const candidate of candidates.slice(0, 8)) {
    if (items.length >= MAX_TODO_ITEMS) break;
    const text = await readBoundedText(candidate.path, MAX_TODO_BYTES);
    if (text === null) continue;
    // Plan files are listed even without checkboxes; the TODO card then has no items.
    files.push({ path: candidate.path, relativePath: candidate.relativePath, title: candidate.title });
    const found = parseTodoItems(text, candidate.path, candidate.relativePath);
    if (found.length === 0) continue;
    items.push(...found.slice(0, MAX_TODO_ITEMS - items.length));
  }

  // No plan file, or none with checkboxes: use checkbox lists found in docs/README.
  if (items.length === 0) {
    const fallbackDocs = docs.slice(0, 40);
    for (const doc of fallbackDocs) {
      if (items.length > 0 && files.length >= 4) break;
      const text = await readBoundedText(doc.path, 64 * 1024);
      if (text === null) continue;
      const found = parseTodoItems(text, doc.path, doc.relativePath);
      if (found.length === 0) continue;
      files.push({ path: doc.path, relativePath: doc.relativePath, title: doc.title });
      items.push(...found.slice(0, MAX_TODO_ITEMS - items.length));
    }
  }

  return { total: items.length, done: items.filter((item) => item.done).length, items, files };
}

function majorVersion(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = /\d+/.exec(value);
  return match ? match[0] : null;
}

function detectStack(manifest: Record<string, unknown> | null, rootFiles: ReadonlySet<string>): string[] {
  const stack: string[] = [];
  const add = (label: string, version?: string | null) => {
    const value = version ? `${label} ${version}` : label;
    if (!stack.includes(value)) stack.push(value);
  };
  const dependencies = {
    ...(manifest && typeof manifest.dependencies === "object" && manifest.dependencies ? manifest.dependencies as Record<string, unknown> : {}),
    ...(manifest && typeof manifest.devDependencies === "object" && manifest.devDependencies ? manifest.devDependencies as Record<string, unknown> : {}),
  };
  const known: [string, string][] = [
    ["next", "Next.js"], ["react", "React"], ["vue", "Vue"], ["svelte", "Svelte"],
    ["typescript", "TypeScript"], ["tailwindcss", "Tailwind CSS"], ["electron", "Electron"],
    ["express", "Express"], ["fastify", "Fastify"], ["hono", "Hono"], ["koa", "Koa"],
    ["prisma", "Prisma"], ["drizzle-orm", "Drizzle"], ["better-sqlite3", "SQLite"],
    ["vite", "Vite"], ["vitest", "Vitest"], ["jest", "Jest"], ["playwright", "Playwright"],
  ];
  for (const [pkg, label] of known) {
    if (pkg in dependencies) add(label, majorVersion(dependencies[pkg]));
  }
  const has = (name: string) => rootFiles.has(name);
  if (manifest) add("Node.js", majorVersion(manifest.engines && typeof manifest.engines === "object" ? (manifest.engines as Record<string, unknown>).node : null));
  if (has("pyproject.toml") || has("requirements.txt") || has("setup.py")) add("Python");
  if (has("Cargo.toml")) add("Rust");
  if (has("go.mod")) add("Go");
  if (has("pom.xml") || has("build.gradle") || has("build.gradle.kts")) add("Java");
  if (has("composer.json")) add("PHP");
  if (has("Gemfile")) add("Ruby");
  if (has("Dockerfile") || has("compose.yaml") || has("docker-compose.yml")) add("Docker");
  return stack.slice(0, 10);
}

function readmeQuickStart(text: string): string[] {
  const lines = text.split(/\r?\n/);
  const commands: string[] = [];
  let relevantHeading = false;
  let inFence = false;
  let fenceRelevant = false;
  for (const line of lines) {
    if (!inFence) {
      const fence = /^\s*```/.exec(line);
      if (fence) {
        inFence = true;
        fenceRelevant = relevantHeading;
        continue;
      }
      const heading = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
      if (heading) {
        relevantHeading = /quick\s*start|getting\s*started|commands?|set\s*up|install|run|usage|development|запуск|установк|команд/i.test(heading[2]);
      }
      continue;
    }
    if (/^\s*```/.test(line)) {
      inFence = false;
      fenceRelevant = false;
      if (commands.length >= 8) break;
      continue;
    }
    if (!fenceRelevant) continue;
    const command = line.trim().replace(/^\$\s+/, "").replace(/\s+#.*$/, "").trim();
    if (!command || command.startsWith("#") || commands.includes(command)) continue;
    // A code block under a run/usage heading is usually shell commands; keep it short.
    commands.push(command);
    if (commands.length >= 8) break;
  }
  return commands;
}

async function collectRun(root: string, rootFiles: ReadonlySet<string>): Promise<{ run: DashboardRun; manifest: Record<string, unknown> | null; readme: string | null }> {
  let manifest: Record<string, unknown> | null = null;
  const packageText = rootFiles.has("package.json") ? await readBoundedText(join(root, "package.json"), 256 * 1024) : null;
  if (packageText !== null) {
    try {
      const parsed: unknown = JSON.parse(packageText);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) manifest = parsed as Record<string, unknown>;
    } catch {
      // Malformed package.json: other run sources still work.
    }
  }

  let packageManager: string | null = null;
  if (rootFiles.has("pnpm-lock.yaml")) packageManager = "pnpm";
  else if (rootFiles.has("yarn.lock")) packageManager = "yarn";
  else if (rootFiles.has("bun.lock") || rootFiles.has("bun.lockb")) packageManager = "bun";
  else if (rootFiles.has("package-lock.json") || manifest) packageManager = "npm";

  const commands: DashboardRunCommand[] = [];
  const seen = new Set<string>();
  const add = (name: string, command: string, source: DashboardRunCommand["source"], script?: string) => {
    if (commands.length >= MAX_COMMANDS || seen.has(command)) return;
    seen.add(command);
    commands.push(script ? { name, command, source, script } : { name, command, source });
  };

  if (manifest && manifest.scripts && typeof manifest.scripts === "object" && !Array.isArray(manifest.scripts)) {
    const scripts = manifest.scripts as Record<string, unknown>;
    const names = Object.keys(scripts).filter((name) => typeof scripts[name] === "string");
    const rank = (name: string) => {
      const index = SCRIPT_PRIORITY.indexOf(name);
      return index === -1 ? SCRIPT_PRIORITY.length : index;
    };
    names.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
    for (const name of names.slice(0, 10)) add(name, `${packageManager ?? "npm"} run ${name}`, "package.json", String(scripts[name]));
  }

  if (rootFiles.has("Makefile")) {
    const makefile = await readBoundedText(join(root, "Makefile"), 64 * 1024);
    if (makefile) {
      const targets: string[] = [];
      for (const match of makefile.matchAll(/^([A-Za-z0-9_][A-Za-z0-9_.-]*)\s*:(?!=)/gm)) {
        if (!targets.includes(match[1]) && !match[1].startsWith(".")) targets.push(match[1]);
        if (targets.length >= 6) break;
      }
      for (const target of targets) add(target, `make ${target}`, "Makefile");
    }
  }

  let readme: string | null = null;
  const docNames = [...rootFiles]
    .filter((name) => RUN_DOC_NAMES.has(name.toLowerCase()))
    .sort((a, b) => (a.toLowerCase().startsWith("readme.") ? 0 : 1) - (b.toLowerCase().startsWith("readme.") ? 0 : 1) || a.localeCompare(b));
  for (const docName of docNames) {
    const text = await readBoundedText(join(root, docName), MAX_README_BYTES);
    if (!text) continue;
    const isReadme = /^readme\.(md|mdx)$/i.test(docName);
    if (isReadme) readme = text;
    for (const command of readmeQuickStart(text)) {
      if (/^cd(\s|$)/.test(command)) continue;
      const tokens = command.split(/\s+/);
      const base = basename(tokens[0]);
      const second = tokens[1] && !tokens[1].startsWith("-") && !/[\/.]/.test(tokens[1]) && tokens[1].length <= 16 ? tokens[1] : null;
      add(second ? `${base} ${second}` : base, command, isReadme ? "README" : "docs");
    }
  }

  return { run: { packageManager, commands }, manifest, readme };
}

async function countFiles(dir: string, budget: { left: number }): Promise<{ files: number; capped: boolean }> {
  let files = 0;
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (budget.left <= 0) return { files, capped: true };
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (entry.name.startsWith(".") || SKIP_DIRS.has(entry.name)) continue;
        const nested = await countFiles(join(dir, entry.name), budget);
        files += nested.files;
        if (nested.capped) return { files, capped: true };
      } else if (entry.isFile()) {
        budget.left--;
        files++;
      }
    }
  } catch {
    // Unreadable folder counts what it could read.
  }
  return { files, capped: false };
}

async function collectModules(root: string): Promise<DashboardModule[]> {
  let entries;
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch {
    return [];
  }
  const dirs = entries
    .filter((entry) => entry.isDirectory() && !entry.isSymbolicLink() && !entry.name.startsWith(".") && !SKIP_DIRS.has(entry.name))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));
  const modules: DashboardModule[] = [];
  for (const name of dirs.slice(0, 24)) {
    const budget = { left: MAX_MODULE_FILES };
    const counted = await countFiles(join(root, name), budget);
    if (counted.files === 0) continue;
    modules.push({ name, files: counted.files, capped: counted.capped });
  }
  return modules.sort((a, b) => b.files - a.files || a.name.localeCompare(b.name)).slice(0, MAX_MODULES);
}

function isArchitectureDoc(doc: DashboardDoc): boolean {
  const lower = doc.relativePath.toLowerCase();
  if (lower === "agents.md" || lower === "context.md" || lower === "architecture.md") return true;
  if (lower.startsWith("docs/adr/") || lower.startsWith("docs/agents/")) return true;
  return /(^|\/)(architecture|arch|overview|design|context)([.\/-]|$)/.test(lower);
}

async function collectArchitecture(root: string, docs: readonly DashboardDoc[], manifest: Record<string, unknown> | null, rootFiles: ReadonlySet<string>): Promise<DashboardArchitecture> {
  const [modules] = await Promise.all([collectModules(root)]);
  return {
    stack: detectStack(manifest, rootFiles),
    modules,
    docs: docs.filter(isArchitectureDoc).slice(0, MAX_ARCHITECTURE_DOCS),
  };
}

async function rootFilesOf(root: string): Promise<Set<string>> {
  const rootFiles = new Set<string>();
  try {
    const entries = await readdir(root, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isFile() && !entry.isSymbolicLink()) rootFiles.add(entry.name);
    }
  } catch {
    // The route already checked the folder; let collectors answer with empties.
  }
  return rootFiles;
}

/** The run commands detected for a project, without scanning its docs and modules. */
export async function readProjectRunCommands(root: string): Promise<DashboardRunCommand[]> {
  const rootFiles = await rootFilesOf(root);
  return (await collectRun(root, rootFiles)).run.commands;
}

/**
 * Reads the project dashboard from files under `root` (already authorized by
 * the route). Everything is bounded: docs, plan files, code fences and module
 * walks stop at their caps, and symlinks are never followed.
 */
export async function readProjectDashboard(root: string): Promise<ProjectDashboardData> {
  const rootFiles = await rootFilesOf(root);
  const docs = await scanDocs(root);
  const [todo, runResult] = await Promise.all([collectTodo(root, docs), collectRun(root, rootFiles)]);
  const architecture = await collectArchitecture(root, docs, runResult.manifest, rootFiles);
  return {
    root,
    name: basename(root) || root,
    generatedAt: new Date().toISOString(),
    todo,
    docs,
    run: runResult.run,
    architecture,
  };
}

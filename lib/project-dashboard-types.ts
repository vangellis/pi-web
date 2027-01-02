/** A Markdown or similar project document the dashboard can open in the file viewer. */
export interface DashboardDoc {
  /** Absolute path. */
  path: string;
  /** Path relative to the project root, always with `/` separators. */
  relativePath: string;
  title: string;
  group: "root" | "docs" | "other";
}

export interface DashboardTodoItem {
  text: string;
  done: boolean;
  path: string;
  relativePath: string;
  line: number;
}

export interface DashboardTodo {
  total: number;
  done: number;
  items: DashboardTodoItem[];
  files: { path: string; relativePath: string; title: string }[];
}

export interface DashboardRunCommand {
  name: string;
  command: string;
  source: "package.json" | "Makefile" | "README" | "docs";
  /** The package.json script body, used to match running processes. */
  script?: string;
}

export interface DashboardRun {
  packageManager: string | null;
  commands: DashboardRunCommand[];
}

export interface DashboardModule {
  name: string;
  files: number;
  capped: boolean;
}

export interface DashboardArchitecture {
  stack: string[];
  modules: DashboardModule[];
  docs: DashboardDoc[];
}

export interface ProjectDashboardData {
  root: string;
  name: string;
  generatedAt: string;
  todo: DashboardTodo;
  docs: DashboardDoc[];
  run: DashboardRun;
  architecture: DashboardArchitecture;
}

export type DashboardCardId = "docs" | "todo" | "plan" | "run" | "architecture" | "sessions" | "runs";

export const DASHBOARD_CARD_IDS: readonly DashboardCardId[] = ["docs", "todo", "plan", "run", "architecture", "sessions", "runs"];

export interface DashboardDocsFill {
  card: "docs";
  summary: string;
  notes: { path: string; note: string }[];
}

export interface DashboardTodoFill {
  card: "todo";
  summary: string;
  items: { text: string; done: boolean }[];
}

export interface DashboardPlanFill {
  card: "plan";
  summary: string;
  steps: { title: string; detail: string }[];
}

export interface DashboardRunFill {
  card: "run";
  summary: string;
  commands: { name: string; command: string; description: string }[];
}

export interface DashboardArchitectureFill {
  card: "architecture";
  summary: string;
  stack: string[];
  modules: { name: string; role: string }[];
  risks: string[];
}

export interface DashboardSessionsFill {
  card: "sessions";
  summary: string;
  themes: string[];
}

export interface DashboardRunsFill {
  card: "runs";
  summary: string;
  nextSteps: string[];
}

export type DashboardCardFill =
  | DashboardDocsFill
  | DashboardTodoFill
  | DashboardPlanFill
  | DashboardRunFill
  | DashboardArchitectureFill
  | DashboardSessionsFill
  | DashboardRunsFill;

export type DashboardCardFills = Partial<Record<DashboardCardId, DashboardCardFill>>;

export interface DashboardRunSummary {
  id: string;
  name: string;
  command: string;
  status: "running" | "exited" | "failed" | "stopped";
  exitCode: number | null;
  startedAt: number;
  endedAt: number | null;
}

export interface DashboardRunDetail extends DashboardRunSummary {
  output: string;
  truncated: boolean;
}

/** A project command process running outside the dashboard run store. */
export interface DashboardRunningProcess {
  name: string;
  command: string;
  pid: number;
}

export interface DashboardFillResponse {
  fill: DashboardCardFill;
  model: string;
  generatedAt: string;
}

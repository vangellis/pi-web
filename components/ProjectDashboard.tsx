"use client";

import { useCallback, useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { useDashboardSettings } from "@/hooks/useDashboardSettings";
import { useI18n } from "@/hooks/useI18n";
import { defaultDashboardSettings, type ProjectDashboardSettings } from "@/lib/dashboard-settings";
import { shortenPath } from "@/lib/display-path";
import { formatShortRelativeTime } from "@/lib/i18n/format";
import { listSessionFamilies, type SessionFamily } from "@/lib/session-family";
import { sessionDisplayTitle } from "@/lib/session-fork-name";
import type {
  DashboardCardFill,
  DashboardCardFills,
  DashboardCardId,
  DashboardDoc,
  DashboardFillResponse,
  DashboardRunDetail,
  DashboardRunningProcess,
  DashboardRunSummary,
  ProjectDashboardData,
} from "@/lib/project-dashboard-types";
import { buildPlanQuestionnairePrompt, buildTodoImplementationPrompt } from "@/lib/project-dashboard-session-prompts";
import type { SessionInfo } from "@/lib/types";
import { workspaceKeyOf } from "@/lib/workspace-memory";

interface Props {
  root: string;
  /** The project's workspace key (SidebarProject.key); defaults to the root. */
  projectKey?: string;
  name: string;
  /** All known sessions; the dashboard narrows them to this project itself. */
  sessions: readonly SessionInfo[];
  runningSessionIds: ReadonlySet<string>;
  /** Refreshes when the project or the connection changes. */
  refreshKey?: number;
  onOpenFile: (path: string, line?: number) => void;
  onOpenSession: (session: SessionInfo) => void;
  onOpenTerminal?: (cwd: string) => void;
  /** Opens a fresh session in this project with the prompt already sent. */
  onCreateSession?: (prompt: string) => void;
}

interface ViewProps extends Omit<Props, "refreshKey"> {
  data: ProjectDashboardData;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  runs: DashboardRunSummary[];
  /** Detected project commands running outside the dashboard (e.g. a terminal). */
  processes: DashboardRunningProcess[];
  startingCommand: string | null;
  runError: string | null;
  outputRunId: string | null;
  outputRun: DashboardRunDetail | null;
  onStartRun: (command: string) => void;
  onStopRun: (runId: string) => void;
  onToggleOutput: (runId: string) => void;
  fills: DashboardCardFills;
  fillLoading: DashboardCardId | null;
  fillErrors: Partial<Record<DashboardCardId, string>>;
  onFill: (card: DashboardCardId) => void;
  settings?: ProjectDashboardSettings;
}

const DEFAULT_DASHBOARD_SETTINGS = defaultDashboardSettings();

const FILLS_STORAGE_PREFIX = "pi-web:dashboard-fills:";
const RUNS_POLL_MS = 2000;
const OUTPUT_POLL_MS = 700;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isDashboardFill(card: DashboardCardId, value: unknown): value is DashboardCardFill {
  if (!isRecord(value) || value.card !== card || typeof value.summary !== "string") return false;
  switch (card) {
    case "docs": return Array.isArray(value.notes) && value.notes.every((item) =>
      isRecord(item) && typeof item.path === "string" && typeof item.note === "string");
    case "todo": return Array.isArray(value.items) && value.items.every((item) =>
      isRecord(item) && typeof item.text === "string" && typeof item.done === "boolean");
    case "plan": return Array.isArray(value.steps) && value.steps.every((item) =>
      isRecord(item) && typeof item.title === "string" && typeof item.detail === "string");
    case "run": return Array.isArray(value.commands) && value.commands.every((item) =>
      isRecord(item) && typeof item.name === "string" && typeof item.command === "string" && typeof item.description === "string");
    case "architecture": return isStringArray(value.stack) && isStringArray(value.risks) && Array.isArray(value.modules)
      && value.modules.every((item) => isRecord(item) && typeof item.name === "string" && typeof item.role === "string");
    case "sessions": return isStringArray(value.themes);
    case "runs": return isStringArray(value.nextSteps);
  }
}

function loadStoredFills(root: string): DashboardCardFills {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(FILLS_STORAGE_PREFIX + root) ?? "{}");
    if (!isRecord(parsed)) return {};
    const fills: DashboardCardFills = {};
    for (const card of ["docs", "todo", "plan", "run", "architecture", "sessions", "runs"] as const) {
      if (isDashboardFill(card, parsed[card])) fills[card] = parsed[card];
    }
    return fills;
  } catch {
    return {};
  }
}

function storeFills(root: string, fills: DashboardCardFills): void {
  try {
    window.localStorage.setItem(FILLS_STORAGE_PREFIX + root, JSON.stringify(fills));
  } catch {
    // storage is optional
  }
}

function familyIsRunning(family: SessionFamily, runningSessionIds: ReadonlySet<string>): boolean {
  return runningSessionIds.has(family.root.id) || family.subagents.some((session) => runningSessionIds.has(session.id));
}

function DocButton({ doc, note, onOpenFile }: { doc: DashboardDoc; note?: string; onOpenFile: (path: string) => void }) {
  return (
    <button type="button" className="project-dashboard-row" title={doc.path} onClick={() => onOpenFile(doc.path)}>
      <span className="project-dashboard-row-icon" aria-hidden="true">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" />
        </svg>
      </span>
      <span className="project-dashboard-row-main">
        <span className="project-dashboard-row-title" dir="auto">{doc.title}</span>
        <span className="project-dashboard-row-sub" dir="auto">{doc.relativePath}</span>
        {note && <span className="project-dashboard-row-note" dir="auto">{note}</span>}
      </span>
    </button>
  );
}

function SessionButton({
  session,
  running,
  modified,
  onOpenSession,
}: {
  session: SessionInfo;
  running: boolean;
  modified?: string;
  onOpenSession: (session: SessionInfo) => void;
}) {
  const { t, locale } = useI18n();
  return (
    <button type="button" className="project-dashboard-row" title={session.cwd || session.id} onClick={() => onOpenSession(session)}>
      <span className={`project-dashboard-session-dot${running ? " is-running" : ""}`} aria-hidden="true" />
      <span className="project-dashboard-row-main">
        <span className="project-dashboard-row-title" dir="auto">{sessionDisplayTitle(session)}</span>
        <span className="project-dashboard-row-sub">
          {running ? `${t("dashboard.running")} · ` : ""}
          {formatShortRelativeTime(modified ?? session.modified, locale)}
          {session.messageCount > 0 ? ` · ${t("dashboard.messagesCount", { count: session.messageCount })}` : ""}
        </span>
      </span>
    </button>
  );
}

function CardHead({
  titleId,
  title,
  meta,
  help,
  card,
  fillEnabled,
  fillLoading,
  fillError,
  onFill,
  action,
}: {
  titleId: string;
  title: string;
  meta?: string | null;
  help: string;
  card: DashboardCardId;
  fillEnabled: boolean;
  fillLoading: DashboardCardId | null;
  fillError?: string;
  onFill: (card: DashboardCardId) => void;
  /** Card-specific button beside Fill (TODO Run, Plan Questionnaire). */
  action?: ReactNode;
}) {
  const { t } = useI18n();
  const filling = fillLoading === card;
  return (
    <>
      <div className="project-dashboard-card-head">
        <h3 id={titleId}>{title}</h3>
        <div className="project-dashboard-card-tools">
          {meta && <span className="project-dashboard-card-meta">{meta}</span>}
          {fillEnabled && (
            <button
              type="button"
              className="project-dashboard-fill-button"
              onClick={() => onFill(card)}
              disabled={fillLoading !== null}
              title={t("dashboard.fillHint")}
              aria-label={`${t("dashboard.fill")}: ${title}`}
            >
              {filling ? t("dashboard.filling") : t("dashboard.fill")}
            </button>
          )}
          {action}
          <details className="project-dashboard-help">
            <summary aria-label={`${t("dashboard.helpLabel")}: ${title}`} title={t("dashboard.helpLabel")}>?</summary>
            <div className="project-dashboard-help-body" dir="auto">{help}</div>
          </details>
        </div>
      </div>
      {fillError && <p className="project-dashboard-card-error" role="alert">{fillError}</p>}
    </>
  );
}

function FillSummary({ text }: { text: string }) {
  return <p className="project-dashboard-fill-summary" dir="auto">{text}</p>;
}

/** The dashboard's cards, without data loading: also what tests render. */
export function ProjectDashboardView({
  root,
  projectKey,
  name,
  data,
  sessions,
  runningSessionIds,
  loading,
  error,
  onRefresh,
  onOpenFile,
  onOpenSession,
  onOpenTerminal,
  onCreateSession,
  runs,
  processes,
  startingCommand,
  runError,
  outputRunId,
  outputRun,
  onStartRun,
  onStopRun,
  onToggleOutput,
  fills,
  fillLoading,
  fillErrors,
  onFill,
  settings = DEFAULT_DASHBOARD_SETTINGS,
}: ViewProps) {
  const { t } = useI18n();
  const idPrefix = useId();

  const workspaceKey = projectKey ?? root;
  const projectFamilies = useMemo(() => listSessionFamilies(sessions)
    .filter((family) => workspaceKeyOf(family.root) === workspaceKey)
    .sort((a, b) => b.latestModified.localeCompare(a.latestModified)), [sessions, workspaceKey]);
  const activeCommandRuns = runs.filter((run) => run.status === "running");
  const externalProcesses = processes.filter((process) => !activeCommandRuns.some((run) => run.command === process.command));
  const latestRunByCommand = useMemo(() => {
    const map = new Map<string, DashboardRunSummary>();
    for (const run of runs) {
      const previous = map.get(run.command);
      if (!previous || run.startedAt > previous.startedAt) map.set(run.command, run);
    }
    return map;
  }, [runs]);

  const docsFill = settings.docs.fill && fills.docs?.card === "docs" ? fills.docs : null;
  const todoFill = settings.todo.fill && fills.todo?.card === "todo" ? fills.todo : null;
  const planFill = settings.plan.fill && fills.plan?.card === "plan" ? fills.plan : null;
  const runFill = settings.run.fill && fills.run?.card === "run" ? fills.run : null;
  const architectureFill = settings.architecture.fill && fills.architecture?.card === "architecture" ? fills.architecture : null;
  const sessionsFill = settings.sessions.fill && fills.sessions?.card === "sessions" ? fills.sessions : null;
  const runsFill = settings.runs.fill && fills.runs?.card === "runs" ? fills.runs : null;
  const anyCardEnabled = Object.values(settings).some((entry) => entry.enabled);

  const docNotes = useMemo(() => new Map((docsFill?.notes ?? []).map((note) => [note.path, note.note])), [docsFill]);
  const todoItems = todoFill
    ? todoFill.items.map((item, index) => ({ key: `fill:${index}`, text: item.text, done: item.done, path: null as string | null, line: null as number | null, relativePath: "" }))
    : data.todo.items.map((item) => ({ key: `${item.path}:${item.line}`, text: item.text, done: item.done, path: item.path, line: item.line, relativePath: item.relativePath }));
  const orderedTodo = useMemo(
    () => [...todoItems].sort((a, b) => Number(a.done) - Number(b.done)),
    [todoItems],
  );
  const todoDone = todoItems.filter((item) => item.done).length;
  const todoTotal = todoItems.length;
  const todoPercent = todoTotal > 0 ? Math.round((todoDone / todoTotal) * 100) : 0;
  const [selectedTodoKeys, setSelectedTodoKeys] = useState<ReadonlySet<string>>(() => new Set());
  const selectedTodo = orderedTodo.filter((item) => !item.done && selectedTodoKeys.has(item.key));
  const toggleTodo = (key: string) => {
    setSelectedTodoKeys((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  const runSelectedTodo = () => {
    if (!onCreateSession || selectedTodo.length === 0) return;
    onCreateSession(buildTodoImplementationPrompt(selectedTodo.map((item) => item.text)));
    setSelectedTodoKeys(new Set());
  };

  const commandItems = runFill
    ? runFill.commands.map((item) => ({ name: item.name, command: item.command, source: "", description: item.description }))
    : data.run.commands.map((item) => ({ name: item.name, command: item.command, source: item.source, description: "" }));

  const hasArchitecture = architectureFill
    || data.architecture.stack.length > 0
    || data.architecture.modules.length > 0
    || data.architecture.docs.length > 0;

  const runStatusText = (run: DashboardRunSummary | null): string => {
    if (!run || run.status === "running") return t("dashboard.running");
    if (run.status === "stopped") return t("dashboard.stopped");
    if (run.exitCode !== null) return t("dashboard.exitCode", { code: run.exitCode });
    return t("dashboard.finished");
  };

  const planFiles = data.todo.files.length === 0 ? null : (
    <div className="project-dashboard-list is-nested">
      {data.todo.files.map((file) => {
        const fileItems = data.todo.items.filter((item) => item.path === file.path);
        const fileDone = fileItems.filter((item) => item.done).length;
        return (
          <button key={file.path} type="button" className="project-dashboard-row" title={file.path} onClick={() => onOpenFile(file.path)}>
            <span className="project-dashboard-row-icon" aria-hidden="true">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 11l3 3L22 4" /><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
              </svg>
            </span>
            <span className="project-dashboard-row-main">
              <span className="project-dashboard-row-title" dir="auto">{file.title}</span>
              <span className="project-dashboard-row-sub" dir="auto">{file.relativePath}</span>
            </span>
            {fileItems.length > 0 && (
              <span className="project-dashboard-row-meta">{t("dashboard.todoProgress", { done: fileDone, total: fileItems.length })}</span>
            )}
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="project-dashboard">
      <header className="project-dashboard-header">
        <div className="project-dashboard-heading">
          <h2 className="project-dashboard-title" dir="auto">{name}</h2>
          <span className="project-dashboard-root" title={root}>{shortenPath(root)}</span>
        </div>
        <div className="project-dashboard-actions">
          {onOpenTerminal && (
            <button type="button" className="project-dashboard-button" onClick={() => onOpenTerminal(root)} title={t("dashboard.openTerminal")}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <polyline points="4 17 10 11 4 5" /><line x1="12" y1="19" x2="20" y2="19" />
              </svg>
              <span>{t("dashboard.openTerminal")}</span>
            </button>
          )}
          <button
            type="button"
            className="project-dashboard-icon-button"
            onClick={onRefresh}
            disabled={loading}
            title={t("dashboard.refresh")}
            aria-label={t("dashboard.refresh")}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="23 4 23 10 17 10" /><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
            </svg>
          </button>
        </div>
      </header>

      {error && (
        <div className="project-dashboard-error" role="alert">
          <span>{t("dashboard.error")}: {error}</span>
          <button type="button" className="project-dashboard-button" onClick={onRefresh}>{t("dashboard.retry")}</button>
        </div>
      )}
      {loading && !data && <div className="project-dashboard-status">{t("dashboard.loading")}</div>}

      <div className="project-dashboard-grid">
        {!anyCardEnabled && <p className="project-dashboard-empty project-dashboard-all-hidden">{t("dashboard.allHidden")}</p>}
        {settings.docs.enabled && (
        <section className="project-dashboard-card" aria-labelledby={`${idPrefix}-docs`}>
          <CardHead
            titleId={`${idPrefix}-docs`}
            title={t("dashboard.docsTitle")}
            meta={data.docs.length > 0 ? t("dashboard.docsCount", { count: data.docs.length }) : null}
            help={t("dashboard.helpDocs")}
            fillEnabled={settings.docs.fill}
            card="docs"
            fillLoading={fillLoading}
            fillError={fillErrors.docs}
            onFill={onFill}
          />
          {docsFill && <FillSummary text={docsFill.summary} />}
          {data.docs.length === 0 ? (
            <p className="project-dashboard-empty">{t("dashboard.docsEmpty")}</p>
          ) : (
            <div className="project-dashboard-list">
              {data.docs.map((doc) => (
                <DocButton key={doc.path} doc={doc} note={docNotes.get(doc.relativePath)} onOpenFile={onOpenFile} />
              ))}
            </div>
          )}
        </section>
        )}

        {settings.todo.enabled && (
        <section className="project-dashboard-card" aria-labelledby={`${idPrefix}-todo`}>
          <CardHead
            titleId={`${idPrefix}-todo`}
            title={t("dashboard.todoTitle")}
            meta={todoTotal > 0 ? t("dashboard.todoProgress", { done: todoDone, total: todoTotal }) : null}
            help={t("dashboard.helpTodo")}
            fillEnabled={settings.todo.fill}
            card="todo"
            fillLoading={fillLoading}
            fillError={fillErrors.todo}
            onFill={onFill}
            action={selectedTodo.length > 0 ? (
              <button
                type="button"
                className="project-dashboard-card-action"
                onClick={runSelectedTodo}
                disabled={!onCreateSession}
              >
                {t("dashboard.run")}
              </button>
            ) : undefined}
          />
          {todoFill && <FillSummary text={todoFill.summary} />}
          {todoTotal > 0 && (
            <div className="project-dashboard-progress" aria-hidden="true">
              <span style={{ width: `${todoPercent}%` }} />
            </div>
          )}
          {todoItems.length === 0 ? (
            <p className="project-dashboard-empty">{t("dashboard.todoEmpty")}</p>
          ) : (
            <ul className="project-dashboard-todo-list">
              {orderedTodo.map((item) => {
                const selected = selectedTodoKeys.has(item.key) && !item.done;
                const checked = item.done || selected;
                const rowClass = `project-dashboard-todo-item${item.done ? " is-done" : ""}${selected ? " is-selected" : ""}`;
                const content = (
                  <>
                    <span className="project-dashboard-todo-text" dir="auto">{item.text}</span>
                    {item.path !== null && <span className="project-dashboard-todo-file">{item.relativePath}</span>}
                  </>
                );
                return (
                  <li key={item.key}>
                    <div className={rowClass}>
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={checked}
                        aria-label={item.text}
                        title={item.done ? undefined : t("dashboard.selectTodo")}
                        className={`project-dashboard-check${selected ? " is-selected" : ""}`}
                        disabled={item.done}
                        onClick={() => { if (!item.done) toggleTodo(item.key); }}
                      >
                        <span aria-hidden="true">{checked ? "✓" : ""}</span>
                      </button>
                      {item.path !== null ? (
                        <button
                          type="button"
                          className="project-dashboard-todo-open"
                          title={`${item.relativePath}:${item.line}`}
                          onClick={() => onOpenFile(item.path!, item.line ?? undefined)}
                        >
                          {content}
                        </button>
                      ) : (
                        <div className="project-dashboard-todo-open">{content}</div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
        )}

        {settings.plan.enabled && (
        <section className="project-dashboard-card" aria-labelledby={`${idPrefix}-plan`}>
          <CardHead
            titleId={`${idPrefix}-plan`}
            title={t("dashboard.planTitle")}
            help={t("dashboard.helpPlan")}
            fillEnabled={settings.plan.fill}
            card="plan"
            fillLoading={fillLoading}
            fillError={fillErrors.plan}
            onFill={onFill}
            action={(
              <button
                type="button"
                className="project-dashboard-card-action"
                onClick={() => onCreateSession?.(buildPlanQuestionnairePrompt())}
                disabled={!onCreateSession}
              >
                {t("dashboard.questionnaire")}
              </button>
            )}
          />
          {planFill ? (
            <>
              <FillSummary text={planFill.summary} />
              <ol className="project-dashboard-plan-steps">
                {planFill.steps.map((step, index) => (
                  <li key={`${index}:${step.title}`}>
                    <span className="project-dashboard-plan-title" dir="auto">{step.title}</span>
                    <span className="project-dashboard-plan-detail" dir="auto">{step.detail}</span>
                  </li>
                ))}
              </ol>
              {planFiles}
            </>
          ) : planFiles ?? <p className="project-dashboard-empty">{t("dashboard.planEmpty")}</p>}
        </section>
        )}

        {settings.run.enabled && (
        <section className="project-dashboard-card" aria-labelledby={`${idPrefix}-run`}>
          <CardHead
            titleId={`${idPrefix}-run`}
            title={t("dashboard.runTitle")}
            meta={!runFill ? data.run.packageManager : null}
            help={t("dashboard.helpRun")}
            fillEnabled={settings.run.fill}
            card="run"
            fillLoading={fillLoading}
            fillError={fillErrors.run}
            onFill={onFill}
          />
          {runFill && <FillSummary text={runFill.summary} />}
          {runError && <p className="project-dashboard-card-error" role="alert">{runError}</p>}
          {commandItems.length === 0 ? (
            <p className="project-dashboard-empty">{t("dashboard.runEmpty")}</p>
          ) : (
            <div className="project-dashboard-commands">
              {commandItems.map((item) => {
                const run = latestRunByCommand.get(item.command) ?? null;
                const isRunning = run?.status === "running" || externalProcesses.some((process) => process.command === item.command);
                const isStarting = startingCommand === item.command;
                return (
                  <div key={`${item.source}:${item.command}`} className="project-dashboard-command">
                    <div className="project-dashboard-command-head">
                      <span className="project-dashboard-command-name">{item.name}</span>
                      {item.source && <span className="project-dashboard-command-source">{item.source}</span>}
                      <button
                        type="button"
                        className="project-dashboard-run-button"
                        onClick={() => onStartRun(item.command)}
                        disabled={isRunning || isStarting || startingCommand !== null || run?.status === "running"}
                      >
                        {isRunning ? t("dashboard.running") : isStarting ? t("dashboard.starting") : t("dashboard.run")}
                      </button>
                      {run && (
                        <button
                          type="button"
                          className="project-dashboard-copy"
                          onClick={() => onToggleOutput(run.id)}
                          aria-expanded={outputRunId === run.id}
                        >
                          {t("dashboard.output")}
                        </button>
                      )}
                      {isRunning && run && (
                        <button
                          type="button"
                          className="project-dashboard-copy"
                          onClick={() => onStopRun(run.id)}
                        >
                          {t("dashboard.stop")}
                        </button>
                      )}
                    </div>
                    <code className="project-dashboard-command-code" dir="ltr">{item.command}</code>
                    {item.description && <span className="project-dashboard-command-desc" dir="auto">{item.description}</span>}
                    {run && outputRunId === run.id && (
                      <div className="project-dashboard-output">
                        <div className="project-dashboard-output-head">
                          <span>{runStatusText(outputRun?.id === run.id ? outputRun : run)}</span>
                          {outputRun?.truncated && <span className="project-dashboard-output-note">{t("dashboard.outputTruncated")}</span>}
                          <button
                            type="button"
                            className="project-dashboard-copy"
                            onClick={() => onToggleOutput(run.id)}
                          >
                            {t("dashboard.closeOutput")}
                          </button>
                        </div>
                        <pre className="project-dashboard-output-text" dir="ltr">{outputRun?.id === run.id && outputRun.output ? outputRun.output : t("dashboard.noOutput")}</pre>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
        )}

        {settings.runs.enabled && (
        <section className="project-dashboard-card" aria-labelledby={`${idPrefix}-runs`}>
          <CardHead
            titleId={`${idPrefix}-runs`}
            title={t("dashboard.runsTitle")}
            meta={activeCommandRuns.length + externalProcesses.length > 0
              ? `${t("dashboard.running")}: ${activeCommandRuns.length + externalProcesses.length}`
              : null}
            help={t("dashboard.helpRuns")}
            fillEnabled={settings.runs.fill}
            card="runs"
            fillLoading={fillLoading}
            fillError={fillErrors.runs}
            onFill={onFill}
          />
          {runsFill && (
            <>
              <FillSummary text={runsFill.summary} />
              {runsFill.nextSteps.length > 0 && (
                <div className="project-dashboard-subsection">
                  <h4>{t("dashboard.nextSteps")}</h4>
                  <ul className="project-dashboard-bullets">
                    {runsFill.nextSteps.map((step, index) => <li key={`${index}:${step}`} dir="auto">{step}</li>)}
                  </ul>
                </div>
              )}
            </>
          )}
          {externalProcesses.length === 0 && runs.length === 0 ? (
            <p className="project-dashboard-empty">{t("dashboard.runsEmpty")}</p>
          ) : (
            <div className="project-dashboard-runs">
              {externalProcesses.length > 0 && (
                <div className="project-dashboard-subsection">
                  <h4>{t("dashboard.running")}</h4>
                  <div className="project-dashboard-list">
                    {externalProcesses.slice(0, 8).map((process) => (
                      <div key={`${process.command}:${process.pid}`} className="project-dashboard-row">
                        <span className="project-dashboard-session-dot is-running" aria-hidden="true" />
                        <span className="project-dashboard-row-main">
                          <span className="project-dashboard-row-title" dir="auto">{process.name}</span>
                          <span className="project-dashboard-row-sub" dir="auto">{process.command} · PID {process.pid}</span>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {runs.length > 0 && (
                <div className="project-dashboard-subsection">
                  <h4>{t("dashboard.commandRuns")}</h4>
                  <div className="project-dashboard-list">
                    {runs.slice(0, 8).map((run) => (
                      <div key={run.id} className="project-dashboard-row">
                        <span className={`project-dashboard-session-dot${run.status === "running" ? " is-running" : ""}`} aria-hidden="true" />
                        <span className="project-dashboard-row-main">
                          <span className="project-dashboard-row-title" dir="auto">{run.name}</span>
                          <span className="project-dashboard-row-sub" dir="auto">{run.command} · {runStatusText(run)}</span>
                        </span>
                        <button type="button" className="project-dashboard-copy" onClick={() => onToggleOutput(run.id)} aria-expanded={outputRunId === run.id}>
                          {t("dashboard.output")}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
        )}

        {settings.architecture.enabled && (
        <section className="project-dashboard-card" aria-labelledby={`${idPrefix}-architecture`}>
          <CardHead
            titleId={`${idPrefix}-architecture`}
            title={t("dashboard.architectureTitle")}
            help={t("dashboard.helpArchitecture")}
            fillEnabled={settings.architecture.fill}
            card="architecture"
            fillLoading={fillLoading}
            fillError={fillErrors.architecture}
            onFill={onFill}
          />
          {!hasArchitecture ? (
            <p className="project-dashboard-empty">{t("dashboard.architectureEmpty")}</p>
          ) : (
            <div className="project-dashboard-architecture">
              {architectureFill && (
                <>
                  <FillSummary text={architectureFill.summary} />
                  {architectureFill.stack.length > 0 && (
                    <div className="project-dashboard-subsection">
                      <h4>{t("dashboard.stackTitle")}</h4>
                      <div className="project-dashboard-chips">
                        {architectureFill.stack.map((item) => <span key={item} className="project-dashboard-chip">{item}</span>)}
                      </div>
                    </div>
                  )}
                  {architectureFill.modules.length > 0 && (
                    <div className="project-dashboard-subsection">
                      <h4>{t("dashboard.modulesTitle")}</h4>
                      <div className="project-dashboard-modules">
                        {architectureFill.modules.map((module) => (
                          <div key={module.name} className="project-dashboard-module">
                            <span className="project-dashboard-module-name" dir="auto">{module.name}</span>
                            <span className="project-dashboard-module-count" dir="auto">{module.role}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  {architectureFill.risks.length > 0 && (
                    <div className="project-dashboard-subsection">
                      <h4>{t("dashboard.risksTitle")}</h4>
                      <ul className="project-dashboard-bullets">
                        {architectureFill.risks.map((risk, index) => <li key={`${index}:${risk}`} dir="auto">{risk}</li>)}
                      </ul>
                    </div>
                  )}
                </>
              )}
              {!architectureFill && data.architecture.stack.length > 0 && (
                <div className="project-dashboard-subsection">
                  <h4>{t("dashboard.stackTitle")}</h4>
                  <div className="project-dashboard-chips">
                    {data.architecture.stack.map((item) => <span key={item} className="project-dashboard-chip">{item}</span>)}
                  </div>
                </div>
              )}
              {!architectureFill && data.architecture.modules.length > 0 && (
                <div className="project-dashboard-subsection">
                  <h4>{t("dashboard.modulesTitle")}</h4>
                  <div className="project-dashboard-modules">
                    {data.architecture.modules.map((module) => (
                      <div key={module.name} className="project-dashboard-module">
                        <span className="project-dashboard-module-name" dir="auto">{module.name}</span>
                        <span className="project-dashboard-module-count">
                          {module.capped ? "≥" : ""}{t("dashboard.filesCount", { count: module.files })}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {data.architecture.docs.length > 0 && (
                <div className="project-dashboard-subsection">
                  <h4>{t("dashboard.architectureDocsTitle")}</h4>
                  <div className="project-dashboard-list is-nested">
                    {data.architecture.docs.map((doc) => <DocButton key={doc.path} doc={doc} onOpenFile={onOpenFile} />)}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
        )}

        {settings.sessions.enabled && (
        <section className="project-dashboard-card" aria-labelledby={`${idPrefix}-sessions`}>
          <CardHead
            titleId={`${idPrefix}-sessions`}
            title={t("dashboard.sessionsTitle")}
            meta={projectFamilies.length > 0 ? t("dashboard.sessionsCount", { count: projectFamilies.length }) : null}
            help={t("dashboard.helpSessions")}
            fillEnabled={settings.sessions.fill}
            card="sessions"
            fillLoading={fillLoading}
            fillError={fillErrors.sessions}
            onFill={onFill}
          />
          {sessionsFill && (
            <>
              <FillSummary text={sessionsFill.summary} />
              {sessionsFill.themes.length > 0 && (
                <div className="project-dashboard-chips">
                  {sessionsFill.themes.map((theme) => <span key={theme} className="project-dashboard-chip">{theme}</span>)}
                </div>
              )}
            </>
          )}
          {projectFamilies.length === 0 ? (
            <p className="project-dashboard-empty">{t("dashboard.sessionsEmpty")}</p>
          ) : (
            <div className="project-dashboard-list">
              {projectFamilies.slice(0, 12).map((family) => (
                <SessionButton
                  key={family.root.id}
                  session={family.root}
                  modified={family.latestModified}
                  running={familyIsRunning(family, runningSessionIds)}
                  onOpenSession={onOpenSession}
                />
              ))}
            </div>
          )}
        </section>
        )}
      </div>
    </div>
  );
}

export function ProjectDashboard({
  root,
  projectKey,
  name,
  sessions,
  runningSessionIds,
  refreshKey = 0,
  onOpenFile,
  onOpenSession,
  onOpenTerminal,
  onCreateSession,
}: Props) {
  const { t, locale } = useI18n();
  const { settings } = useDashboardSettings();
  const [data, setData] = useState<ProjectDashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [fills, setFills] = useState<DashboardCardFills>({});
  const [fillLoading, setFillLoading] = useState<DashboardCardId | null>(null);
  const [fillErrors, setFillErrors] = useState<Partial<Record<DashboardCardId, string>>>({});
  const [runs, setRuns] = useState<DashboardRunSummary[]>([]);
  const [processes, setProcesses] = useState<DashboardRunningProcess[]>([]);
  const [startingCommand, setStartingCommand] = useState<string | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [outputRunId, setOutputRunId] = useState<string | null>(null);
  const [outputRun, setOutputRun] = useState<DashboardRunDetail | null>(null);

  const workspaceKey = projectKey ?? root;

  useEffect(() => {
    setFills(loadStoredFills(root));
    setFillErrors({});
    setFillLoading(null);
    setOutputRunId(null);
    setOutputRun(null);
    setRunError(null);
  }, [root]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setData((current) => current?.root === root ? current : null);
    fetch(`/api/projects/dashboard?cwd=${encodeURIComponent(root)}`, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) {
          const body = await response.json().catch(() => null) as { error?: string } | null;
          throw new Error(body?.error ?? `HTTP ${response.status}`);
        }
        return response.json() as Promise<ProjectDashboardData>;
      })
      .then((payload) => {
        if (controller.signal.aborted) return;
        setData(payload);
        setLoading(false);
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        setError(reason instanceof Error ? reason.message : String(reason));
        setLoading(false);
      });
    return () => controller.abort();
  }, [root, refreshKey, reload]);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    let inflight = false;
    const load = async () => {
      if (inflight || (typeof document !== "undefined" && document.visibilityState === "hidden")) return;
      inflight = true;
      try {
        const response = await fetch(`/api/projects/dashboard/run?cwd=${encodeURIComponent(root)}`, { signal: controller.signal, cache: "no-store" });
        if (!response.ok) return;
        const body = await response.json() as { runs?: DashboardRunSummary[]; processes?: DashboardRunningProcess[] };
        if (!cancelled) {
          setRuns(Array.isArray(body.runs) ? body.runs : []);
          setProcesses(Array.isArray(body.processes) ? body.processes : []);
        }
      } catch {
        // polling is best-effort
      } finally {
        inflight = false;
      }
    };
    void load();
    const interval = setInterval(() => { void load(); }, RUNS_POLL_MS);
    const onVisible = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      controller.abort();
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [root, refreshKey]);

  useEffect(() => {
    if (!outputRunId) {
      setOutputRun(null);
      return;
    }
    const controller = new AbortController();
    let cancelled = false;
    let interval: ReturnType<typeof setInterval> | null = null;
    const load = async () => {
      if (document.visibilityState === "hidden") return;
      try {
        const response = await fetch(`/api/projects/dashboard/run?id=${encodeURIComponent(outputRunId)}`, { signal: controller.signal, cache: "no-store" });
        if (!response.ok) return;
        const detail = await response.json() as DashboardRunDetail;
        if (cancelled) return;
        setOutputRun(detail);
        if (detail.status !== "running" && interval) {
          clearInterval(interval);
          interval = null;
        }
      } catch {
        // polling is best-effort
      }
    };
    setOutputRun(null);
    void load();
    interval = setInterval(() => { void load(); }, OUTPUT_POLL_MS);
    const onVisible = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      controller.abort();
      if (interval) clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [outputRunId]);

  const refresh = useCallback(() => setReload((count) => count + 1), []);

  const handleStartRun = useCallback(async (command: string) => {
    if (startingCommand) return;
    setStartingCommand(command);
    setRunError(null);
    try {
      const response = await fetch("/api/projects/dashboard/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cwd: root, command }),
      });
      const body = await response.json().catch(() => null) as { run?: DashboardRunSummary; error?: string } | null;
      if (!response.ok || !body?.run) throw new Error(body?.error ?? `HTTP ${response.status}`);
      const started = body.run;
      setRuns((previous) => [started, ...previous.filter((run) => run.id !== started.id)]);
    } catch (reason) {
      setRunError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setStartingCommand(null);
    }
  }, [root, startingCommand]);

  const handleStopRun = useCallback(async (runId: string) => {
    setRunError(null);
    try {
      const response = await fetch("/api/projects/dashboard/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cwd: root, action: "stop", runId }),
      });
      const body = await response.json().catch(() => null) as { run?: DashboardRunSummary; error?: string } | null;
      if (!response.ok) throw new Error(body?.error ?? `HTTP ${response.status}`);
      if (body?.run) {
        const stopped = body.run;
        setRuns((previous) => previous.map((run) => run.id === stopped.id ? stopped : run));
      }
    } catch (reason) {
      setRunError(reason instanceof Error ? reason.message : String(reason));
    }
  }, [root]);

  const handleToggleOutput = useCallback((runId: string) => {
    setOutputRunId((current) => current === runId ? null : runId);
  }, []);

  const handleFill = useCallback(async (card: DashboardCardId) => {
    if (fillLoading) return;
    setFillLoading(card);
    setFillErrors((previous) => ({ ...previous, [card]: "" }));
    try {
      const families = listSessionFamilies(sessions)
        .filter((family) => workspaceKeyOf(family.root) === workspaceKey)
        .slice(0, 20);
      const response = await fetch("/api/projects/dashboard/fill", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cwd: root,
          card,
          locale,
          prompt: settings[card].prompt,
          context: {
            sessions: families.map((family) => ({
              title: sessionDisplayTitle(family.root),
              modified: family.latestModified,
              messages: family.root.messageCount,
              running: familyIsRunning(family, runningSessionIds),
            })),
            runs: runs.slice(0, 20).map((run) => ({
              name: run.name,
              command: run.command,
              status: run.status,
              exitCode: run.exitCode,
            })),
          },
        }),
      });
      const body = await response.json().catch(() => null) as Partial<DashboardFillResponse> & { error?: string } | null;
      if (!response.ok || !body?.fill) throw new Error(body?.error ?? `HTTP ${response.status}`);
      const fill = body.fill;
      setFills((previous) => {
        const next = { ...previous, [card]: fill };
        storeFills(root, next);
        return next;
      });
    } catch (reason) {
      setFillErrors((previous) => ({
        ...previous,
        [card]: reason instanceof Error ? reason.message : String(reason),
      }));
    } finally {
      setFillLoading(null);
    }
  }, [root, locale, fillLoading, sessions, workspaceKey, runningSessionIds, runs, settings]);

  if (!data) {
    return (
      <div className="project-dashboard">
        <header className="project-dashboard-header">
          <div className="project-dashboard-heading">
            <h2 className="project-dashboard-title" dir="auto">{name}</h2>
            <span className="project-dashboard-root" title={root}>{shortenPath(root)}</span>
          </div>
        </header>
        {error && (
          <div className="project-dashboard-error" role="alert">
            <span>{t("dashboard.error")}: {error}</span>
            <button type="button" className="project-dashboard-button" onClick={refresh}>{t("dashboard.retry")}</button>
          </div>
        )}
        {loading && <div className="project-dashboard-status">{t("dashboard.loading")}</div>}
      </div>
    );
  }

  return (
    <ProjectDashboardView
      root={root}
      projectKey={projectKey}
      name={name}
      data={data}
      sessions={sessions}
      runningSessionIds={runningSessionIds}
      loading={loading}
      error={error}
      onRefresh={refresh}
      onOpenFile={onOpenFile}
      onOpenSession={onOpenSession}
      onOpenTerminal={onOpenTerminal}
      onCreateSession={onCreateSession}
      runs={runs}
      processes={processes}
      startingCommand={startingCommand}
      runError={runError}
      outputRunId={outputRunId}
      outputRun={outputRun}
      onStartRun={(command) => { void handleStartRun(command); }}
      onStopRun={(runId) => { void handleStopRun(runId); }}
      onToggleOutput={handleToggleOutput}
      fills={fills}
      fillLoading={fillLoading}
      fillErrors={fillErrors}
      onFill={(card) => { void handleFill(card); }}
      settings={settings}
    />
  );
}

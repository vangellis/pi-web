import type { DashboardCardId } from "./project-dashboard-types";

/** Max length of a card's editable fill prompt (Settings › Project dashboard). */
export const DASHBOARD_FILL_PROMPT_MAX_LENGTH = 4000;

/** Immutable output contract for every dashboard card fill request. */
export const DASHBOARD_FILL_SYSTEM_PROMPT = `You fill exactly one card of a software project dashboard.
Return ONLY one raw JSON object that satisfies the schema and rules. No markdown fences, no comments, no prose before or after the JSON.
Use exactly the required keys and value types. Never add extra keys, omit required keys, or use null.
Do not call tools, do not ask questions, and do not explain outside the JSON.
Base every claim strictly on the provided CONTEXT. Never invent files, paths, commands, technologies, modules, tasks, or history. If the context is missing something, use an empty array or say briefly that it is not detected.
All human-readable strings must be plain text without markdown or HTML.`;

/** Default per-card instruction text; editable in Settings › Project dashboard. */
export const DASHBOARD_CARD_DEFAULT_PROMPTS: Record<DashboardCardId, string> = {
  docs: `Return a short documentation summary and optional per-document notes.
Schema: {"summary":"string, 1-500 chars","notes":[{"path":"string","note":"string, 1-240 chars"}]}
Required keys: summary, notes. notes: 0-15 items. Every notes[].path must exactly match one path from CONTEXT.docs[].path (without leading "./"). Use notes only for the most important docs; do not repeat every doc.`,
  todo: `Return concrete remaining TODO items for developing the project, grounded only in CONTEXT.
Schema: {"summary":"string, 1-500 chars","items":[{"text":"string, 1-200 chars","done":boolean}]}
Required keys: summary, items. items: 1-15 items. Put unfinished tasks first. Mark done=true only when CONTEXT explicitly shows the task is completed. Do not invent unrelated work.`,
  plan: `Return a concise ordered development plan for the project, grounded only in CONTEXT.
Schema: {"summary":"string, 1-800 chars","steps":[{"title":"string, 1-120 chars","detail":"string, 1-400 chars"}]}
Required keys: summary, steps. steps: 1-8 items. Each step must be actionable and specific to this project.`,
  run: `Return how to run the project, grounded only in CONTEXT.
Schema: {"summary":"string, 1-1000 chars","commands":[{"name":"string, 1-60 chars","command":"string, 1-240 chars, single line","description":"string, 1-240 chars"}]}
Required keys: summary, commands. commands: 1-8 items. If CONTEXT.detectedRun.commands is non-empty, every commands[].command must exactly match one of those commands; do not invent flags or scripts. Only when detectedRun.commands is empty may you use exact commands verifiably present in CONTEXT.packageJson / CONTEXT.readme / CONTEXT.makefile / CONTEXT.projectDocs / CONTEXT.requirements / CONTEXT.pyproject. Never include explanations inside command.`,
  architecture: `Return a factual architecture overview grounded only in CONTEXT.
Schema: {"summary":"string, 1-800 chars","stack":["string, 1-60 chars"],"modules":[{"name":"string, 1-80 chars","role":"string, 1-200 chars"}],"risks":["string, 1-200 chars"]}
Required keys: summary, stack, modules, risks. stack: 0-12 items; modules: 0-15 items; risks: 0-6 items. List only technologies and top-level modules present in CONTEXT. Describe module roles from the available context; do not guess hidden behavior.`,
  sessions: `Return a concise summary of recent work in this project from CONTEXT.live.sessions only.
Schema: {"summary":"string, 1-800 chars","themes":["string, 1-120 chars"]}
Required keys: summary, themes. themes: 0-8 short recurring themes. Do not invent sessions or outcomes not present in the provided session titles and metadata.`,
  runs: `Return a concise status summary and next steps from CONTEXT.live.runs and CONTEXT.live.sessions only.
Schema: {"summary":"string, 1-800 chars","nextSteps":["string, 1-160 chars"]}
Required keys: summary, nextSteps. nextSteps: 0-8 concrete actions. Do not invent running processes or results not present in the provided context.`,
};

export function resolveDashboardCardPrompt(card: DashboardCardId, prompt: string | undefined): string {
  const trimmed = prompt?.trim();
  return trimmed ? trimmed : DASHBOARD_CARD_DEFAULT_PROMPTS[card];
}

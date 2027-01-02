/** Prompt for a new session that implements selected TODO items from the dashboard. */
export function buildTodoImplementationPrompt(tasks: readonly string[]): string {
  const items = tasks.map((task) => task.trim()).filter(Boolean);
  if (items.length === 0) return "";
  return [
    "Implement the following TODO items from this project's dashboard:",
    ...items.map((item) => `- ${item}`),
    "",
    "Keep the scope to these items, make the code changes, and verify them with the project's tests or checks.",
  ].join("\n");
}

/** Prompt for a new session that interviews the user and writes plan.md. */
export function buildPlanQuestionnairePrompt(): string {
  return [
    "Interview me to create or update an implementation plan for this project.",
    "",
    "First inspect the project docs (AGENT.md/AGENTS.md, README, existing PLAN.md or plan.md, STATUS.md) and the current code.",
    "Then ask me a short structured questionnaire with the open decisions needed to plan the work, and wait for my answers.",
    "After I answer, write the final step-by-step plan to plan.md in the project root (update an existing PLAN.md/plan.md if that is the project's plan file).",
    "Include goals, scope, concrete steps, and verification. Do not implement the code yet.",
  ].join("\n");
}

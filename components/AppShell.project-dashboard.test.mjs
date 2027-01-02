import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = await readFile(new URL("./AppShell.tsx", import.meta.url), "utf8");
const sidebarSource = await readFile(new URL("./SessionSidebar.tsx", import.meta.url), "utf8");
const shell = await readFile(new URL("./ProjectDashboard.tsx", import.meta.url), "utf8");

test("AppShell opens the project dashboard in the main pane instead of the chat/new-session view", () => {
  assert.match(source, /const \[mainDashboard, setMainDashboard\] = useState/);
  assert.match(source, /const handleOpenProjectDashboard = useCallback\(\(project: \{ key: string; root: string; name: string \}\) => \{\s*setMainDashboard\(\(current\) => current && current\.key === project\.key/);
  assert.match(source, /setActiveTopPanel\(null\);\s*if \(isMobile\) setSidebarOpen\(false\);\s*\}, \[isMobile\]\);/);
  assert.match(source, /onOpenProjectDashboard=\{handleOpenProjectDashboard\}/);
  assert.match(source, /\{mainDashboard \? \(\s*<div style=\{\{ width: "100%", height: "100%" \}\}>\s*<ProjectDashboard[\s\S]*?root=\{mainDashboard\.root\}[\s\S]*?projectKey=\{mainDashboard\.key\}[\s\S]*?sessions=\{sessionsWithSelection\}[\s\S]*?onOpenSession=\{\(session\) => handleSelectSession\(session\)\}/);
  assert.match(source, /handleSelectSession = useCallback\(\(session: SessionInfo[\s\S]*?setMainDashboard\(null\);/);
  assert.match(source, /handleNewSession = useCallback\(\(sessionId: string[\s\S]*?setMainDashboard\(null\);/);
  assert.match(source, /handleCwdChange = useCallback\(\([\s\S]*?setMainDashboard\(null\);/);
  assert.doesNotMatch(source, /dashboardTabs|dashboard\.tabLabel/);
  assert.match(sidebarSource, /onOpenProjectDashboard\?: \(project: SidebarProject\) => void;/);
  assert.match(source, /dashboardProjectKey=\{mainDashboard\?\.key \?\? null\}/);
  assert.match(source, /onCreateSession=\{handleDashboardCreateSession\}/);
  assert.match(source, /const handleDashboardCreateSession = useCallback\(\(prompt: string\) => \{\s*if \(!mainDashboard\) return;[\s\S]*?handleNewSession\(draftId, mainDashboard\.root, mainDashboard\.key\);\s*setDashboardSessionPrompt\(\{ draftId, prompt \}\);/);
  assert.match(source, /initialPrompt=\{selectedSession === null && dashboardSessionPrompt\?\.draftId === newSessionDraftId \? dashboardSessionPrompt\.prompt : undefined\}/);
  assert.match(source, /onInitialPromptConsumed=\{\(\) => setDashboardSessionPrompt\(null\)\}/);
  assert.match(sidebarSource, /dashboardProjectKey\?: string \| null;/);
  assert.match(sidebarSource, /highlightedProjectKey: dashboardProjectKey \?\? null/);
  assert.match(sidebarSource, /const treeSelectedSessionId = dashboardProjectKey \? null : selectedSessionId;/);
  assert.match(sidebarSource, /onOpenProjectDashboard,\s*highlightedProjectKey: dashboardProjectKey \?\? null,\s*onGroupMenu: handleGroupMenu/);
  assert.match(shell, /api\/projects\/dashboard\?cwd=/);
});

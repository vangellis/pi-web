import fs from "fs";
import { getAllowedFileRoots, isExistingFilePathAllowed, isFilePathAllowed, isWindowsAbsolutePath } from "./file-access";

export type DashboardCwdCheck =
  | { ok: true; cwd: string }
  | { ok: false; status: number; error: string };

/** The same cwd checks the project dashboard and its run/fill routes share. */
export async function checkDashboardCwd(raw: unknown): Promise<DashboardCwdCheck> {
  const cwd = typeof raw === "string" ? raw : "";
  if (!cwd || (!cwd.startsWith("/") && !isWindowsAbsolutePath(cwd))) {
    return { ok: false, status: 400, error: "cwd must be an absolute path" };
  }
  const allowedRoots = await getAllowedFileRoots();
  if (!isFilePathAllowed(cwd, allowedRoots)) {
    return { ok: false, status: 403, error: "Access denied" };
  }
  let stat: fs.Stats;
  try {
    stat = fs.statSync(cwd);
  } catch {
    return { ok: false, status: 404, error: "Directory not found" };
  }
  if (!stat.isDirectory()) {
    return { ok: false, status: 400, error: "Not a directory" };
  }
  if (!isExistingFilePathAllowed(cwd, allowedRoots)) {
    return { ok: false, status: 403, error: "Access denied" };
  }
  return { ok: true, cwd };
}

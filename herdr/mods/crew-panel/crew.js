// Shared by the crew views: which project the shown space belongs to, and the crew CLI.
import { spaces, panes, terminals, exec, home } from "herdr";

export const STATUSES = [["todo", "To do"], ["doing", "Working"], ["review", "Review"], ["blocked", "Blocked"], ["done", "Done"]];

export function where() {
  const space = spaces().find((s) => s.active);
  if (!space || space.machine) return null;
  const tabs = new Set(space.tabs.map((t) => t.id));
  const mine = panes().filter((p) => p.terminal && tabs.has(p.tab));
  const labels = Object.fromEntries(terminals().map((t) => [t.address, t.labels ?? {}]));
  const leader = mine.find((p) => labels[p.terminal]?.["crew.role"] === "leader");
  const key = leader && labels[leader.terminal]["crew.key"];
  const cwd = leader?.cwd ?? mine[0]?.cwd ?? space.folder;
  return { space, cwd, key, leader: leader?.terminal ?? null, id: `${space.id}|${key ?? cwd}` };
}

export async function crew(at, args, timeout = 30000) {
  const env = at?.key ? [`CREW_STATE=${home()}/.local/share/crew/${at.key}`] : [];
  const r = await exec("env", ["-u", "CREW_ROLE", ...env, `${home()}/.local/bin/crew`, ...args], { cwd: at?.cwd || home(), timeout });
  if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim().split("\n").pop() || "crew failed");
  return r.stdout.trim();
}

// `at` is epoch seconds in board.json and jira.json.
export function ago(ms) {
  const m = Math.max(0, Math.round((Date.now() - ms) / 60000));
  return m < 1 ? "now" : m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`;
}

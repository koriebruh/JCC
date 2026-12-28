// What the crew mods share. A mod cannot import from another mod's folder, so the header, which is
// always on screen, puts this on globalThis: globalThis[Symbol.for("crew.hub")].
import { spaces, panes, run, shared, setShared, readTextFile, appHome, exec, home } from "herdr";

const ICONS = "mods/crew-viewer/file-icons";
let map = null;

/** The icon path for a file name, by full name, then by its longest known extension. */
function file(name) {
  const n = name.toLowerCase(), parts = n.split(".");
  let icon = map?.name[n];
  for (let i = 1; !icon && i < parts.length; i++) icon = map?.ext[parts.slice(i).join(".")];
  return `${ICONS}/${icon ?? "file"}.svg`;
}

function folder(name, open) {
  const n = name.toLowerCase();
  return `${ICONS}/${(open ? map?.open : map?.dir)?.[n] ?? (open ? "folder-open" : "folder")}.svg`;
}

/** What a viewer tab shows: { id (the viewer's own), path (absolute), on, mode, pin }. */
const target = (tab) => (shared("crew.view") ?? {})[tab] ?? null;

/** The icon of a viewer tab: a file's, or git's for a whole repository. */
const picture = (want) => want?.repo ? `${ICONS}/git.svg` : file((want?.path ?? "").split(/[\\/]/).pop());

// The repositories below a folder that is not one itself, and what changed in each: one scan for every panel.
const scans = { cwd: null, at: 0, busy: 0, repos: [] };
async function repos(cwd, force) {
  const now = Date.now(), moved = cwd !== scans.cwd;
  if ((!moved && now - scans.at < (force ? 1500 : 30000)) || (!moved && now - scans.busy < 60000)) return scans;
  if (moved) { scans.cwd = cwd; scans.repos = []; scans.at = 0; }
  scans.busy = now;
  try {
    const r = await exec("env", ["-u", "CREW_ROLE", `${home()}/.local/bin/crew`, "repos", "--cwd", cwd], { cwd, timeout: 60000 });
    if (r.code !== 0) throw new Error(r.stderr);
    if (scans.cwd === cwd) { scans.repos = JSON.parse(r.stdout); scans.at = Date.now(); }
  } finally { if (scans.cwd === cwd) scans.busy = 0; }
  return scans;
}

const tabOf = (id) => (id && Object.entries(shared("crew.view") ?? {}).find(([, v]) => v.id === id)?.[0]) || null;

function put(tab, value) {
  const alive = new Set(panes().map((p) => p.tab));
  const views = Object.fromEntries(Object.entries(shared("crew.view") ?? {}).filter(([id]) => alive.has(id)));
  setShared("crew.view", { ...views, [tab]: value });
}

/** The surface of the crew popups and dialogs, opened with frame "none": darker than the cards, so text stays readable. */
function glass(el) {
  const g = shared("crew.glass") ?? {}, tint = (g.tint ?? 30) / 100, depth = (g.depth ?? 60) / 100;
  const hex = (n) => Math.round(n * 255).toString(16).padStart(2, "0");
  return el.rounded(Math.min(g.radius ?? 16, 18)).overflow_hidden().bg(`#1b1e25${hex(0.86 + 0.12 * tint)}`).border(1).border_color(`#ffffff${hex(0.14 + 0.24 * depth)}`).shadow_lg();
}

/** Opens a file in the middle, as a tab. Like VS Code: a click reuses the space's preview tab, a double click keeps it. */
function open(want, pin = false) {
  const space = spaces().find((s) => s.active);
  if (!space) return;
  const tabs = new Set(space.tabs.map((t) => t.id)), name = want.path.split(/[\\/]/).pop();
  const viewers = panes().filter((p) => p.mod === "crew-viewer" && tabs.has(p.tab));
  const same = viewers.find((p) => target(p.tab)?.path === want.path && (target(p.tab).on ?? null) === (want.on ?? null));
  const tab = (same ?? viewers.find((p) => !target(p.tab)?.pin))?.tab;
  if (!tab) { run("tab.new", { name, mod: "crew-viewer", props: { ...want, pin, id: `${Date.now()}` } }); return; }
  put(tab, { ...want, id: target(tab)?.id, pin: pin || Boolean(same && target(tab).pin) });
  if (!same) run("tab.rename", { id: tab, name });
  run("tab.select", { id: tab });
}

export async function startHub() {
  globalThis[Symbol.for("crew.hub")] = { file, folder, picture, repos, scans, open, target, tabOf, put, glass };
  if (!map) map = JSON.parse((await readTextFile(`${appHome()}/${ICONS}/map.json`)) ?? "null");
}

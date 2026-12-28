// What the crew mods share. A mod cannot import from another mod's folder, so the header, which is
// always on screen, puts this on globalThis: globalThis[Symbol.for("crew.hub")].
import { Background, PathBuilder, div } from "gpui-kit";
import { spaces, panes, run, shared, setShared, readTextFile, writeTextFile, appHome, exec, home, layout, settings } from "herdr";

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
const picture = (want) => want?.url ? `mods/crew-panel/${{ pr: "tab-pr", issue: "tab-issue", slack: "slack" }[want.kind]}.svg` : want?.repo ? `${ICONS}/git.svg` : file((want?.path ?? "").split(/[\\/]/).pop());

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

// The surface of the crew popups and dialogs, opened with frame "none".
// Herdr cannot blur what is behind a popup inside its own window, so the glass is painted: the
// colours of the wallpaper's four corners run into each other, as a strong blur would leave them, under a thin dark tint.
let wall = [[104, 116, 138], [96, 112, 132], [90, 100, 122], [84, 94, 116]];
const hex = (n) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, "0");
const mix = (a, b, k, alpha) => "#" + a.map((c, i) => hex(c + (b[i] - c) * k)).join("") + hex(alpha * 255);
const DARK = [22, 25, 32];
// White text must stay readable on a bright wallpaper: no corner gets lighter than a mid tone.
const calm = (c) => { const light = 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]; return light > 150 ? c.map((x) => x * 150 / light) : c; };

const JOBS = [["reviewer", /review|audit|check|test|qa|\bpr\b|research|scan|inspect/], ["fixer", /fix|bug|debug|repair|hotfix|patch|incident/], ["builder", /build|feat|add|make|create|implement|refactor|migrat|infra|deploy/]];

/** The character of a Claude or Codex: `role` is leader, worker or nothing. A worker's outfit follows
 *  its name, or a fixed pick from it, so the same worker always looks the same. Null: use the program's icon. */
function who(key, role, name, status) {
  name ??= "";
  const kind = /codex/i.test(key ?? "") ? "codex" : /claude/i.test(key ?? "") ? "claude" : null;
  if (!kind) return null;
  const job = role === "leader" ? "leader" : role !== "worker" ? "plain"
    : JOBS.find(([, words]) => words.test(name.toLowerCase()))?.[0] ?? JOBS[[...name].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % 3][0];
  const pose = status === "working" ? "-working.webp" : status === "blocked" || status === "done" ? `-${status}.png` : ".png";
  return `mods/crew-agents/who/${kind}-${job}${pose}`;
}

// A rounded rectangle as one path; the points are percentages of its box, so zoom keeps it exact.
function box(w, h, r, builder) {
  const x = (n) => `${(n / w) * 100}%`, y = (n) => `${(n / h) * 100}%`, k = r * 0.4477;
  return builder.move_to(x(r), y(0)).line_to(x(w - r), y(0)).cubic_bezier_to(x(w), y(r), x(w - k), y(0), x(w), y(k))
    .line_to(x(w), y(h - r)).cubic_bezier_to(x(w - r), y(h), x(w), y(h - k), x(w - k), y(h))
    .line_to(x(r), y(h)).cubic_bezier_to(x(0), y(h - r), x(k), y(h), x(0), y(h - k))
    .line_to(x(0), y(r)).cubic_bezier_to(x(r), y(0), x(0), y(k), x(k), y(0)).close().build();
}

/** The glass surface around a popup's content. `view` remembers the size, which the path needs; `tall`: fill a popup of a set height. */
function glass(el, view, tall) {
  const g = shared("crew.glass") ?? {}, tint = (g.tint ?? 30) / 100, depth = (g.depth ?? 60) / 100, r = Math.min(g.radius ?? 16, 18);
  const { w, h } = view.glassSize ?? {}, white = (n) => `#ffffff${hex(255 * n)}`;
  const layer = (path, angle, from, to, inset = 0) => globalThis.window.paint_path(path, Background.linear_gradient(angle, from, to)).absolute().top(inset).left(inset).right(inset).bottom(inset);
  const rim = (d) => box(w - d, h - d, r - d / 2, PathBuilder.stroke(1));
  // Only the base is opaque enough to hide the text below; the other two corners fade into it.
  const [topLeft, topRight, lowLeft, lowRight] = wall, shade = (c, a, more = 0) => mix(c, DARK, 0.26 + 0.62 * tint + more, a), solid = 0.95 + 0.04 * tint;
  const fill = (angle, from, to) => layer(box(w, h, r, PathBuilder.fill()), angle, from, to);
  return div().relative().w_full().when(Boolean(tall), (x) => x.h_full()).min_h(0).flex().flex_col().rounded(r).shadow_lg()
    .on_size_change((size, cx) => {
      const zoom = settings().zoom || 1, now = { w: size.width / zoom, h: size.height / zoom };
      if (Math.abs(now.w - (w ?? 0)) > 0.5 || Math.abs(now.h - (h ?? 0)) > 0.5) { view.glassSize = now; cx.notify(); }
    })
    .when(!w, (x) => x.bg(shade(lowRight, solid, 0.1)))
    .when(Boolean(w && h), (x) => x.children([
      fill(135, shade(topLeft, solid), shade(lowRight, solid, 0.1)),
      fill(225, shade(topRight, 0.75), shade(topRight, 0)),
      fill(45, shade(lowLeft, 0.75, 0.08), shade(lowLeft, 0)),
      fill(180, white(0.05 + 0.1 * depth), white(0)),
      layer(rim(1), 180, white(0.25 + 0.55 * depth), white(0.1), 0.5),
      layer(rim(1), 180, white(0), white(0.4 * depth), 0.5),
      layer(rim(5), 180, white(0.16 * depth), white(0), 2.5),
    ]))
    .child(el.relative());
}

/** Takes the glass colours from the layout's picture, else from the desktop wallpaper. Without either tool, keeps the default. */
async function sample() {
  const picture = layout()?.background?.image;
  const r = await exec("sh", ["-c", `f="$1"
[ -n "$f" ] || f=$({ swww query || awww query; } 2>/dev/null | sed -n 's/.*image: //p' | head -1)
[ -f "$f" ] && magick "$f[0]" -resize '2x2!' -modulate 100,135 -depth 8 rgb:- | od -An -tu1`, "sample", picture ? `${appHome()}/${picture}` : ""]).catch(() => null);
  const n = (r?.stdout ?? "").trim().split(/\s+/).map(Number);
  if (n.length === 12 && n.every((x) => x >= 0 && x <= 255)) wall = [0, 3, 6, 9].map((i) => calm(n.slice(i, i + 3)));
}

/** Herdr's own dialogs and notifications take one flat colour: the middle of the glass. */
const popover = (tint = 30) => mix(wall[0].map((_, i) => wall.reduce((sum, c) => sum + c[i], 0) / wall.length), DARK, 0.34 + 0.6 * tint / 100, 0.94 + 0.05 * tint / 100);

// The layout file comes from another computer, with another wallpaper: give its dialogs this one's colour.
async function tintDialogs() {
  if (shared("layout") !== "crew") return;
  const path = `${appHome()}/layouts/crew.json`, text = await readTextFile(path), color = popover(shared("crew.glass")?.tint);
  const next = text?.replace(/("popover": ")#[0-9a-f]{8}(")/, `$1${color}$2`);
  if (next && next !== text) await writeTextFile(path, next, text);
}

const retint = () => sample().then(tintDialogs).catch(() => {});

/** Opens a file in the middle, as a tab. Like VS Code: a click reuses the space's preview tab, a double click keeps it. */
function open(want, pin = false) {
  const space = spaces().find((s) => s.active);
  if (!space) return;
  const tabs = new Set(space.tabs.map((t) => t.id)), name = want.name ?? want.path.split(/[\\/]/).pop();
  const viewers = panes().filter((p) => p.mod === "crew-viewer" && tabs.has(p.tab));
  const same = viewers.find((p) => target(p.tab)?.path === want.path && (target(p.tab).on ?? null) === (want.on ?? null));
  const tab = (same ?? viewers.find((p) => !target(p.tab)?.pin))?.tab;
  if (!tab) { run("tab.new", { name, mod: "crew-viewer", props: { ...want, pin, id: `${Date.now()}` } }); return; }
  put(tab, { ...want, id: target(tab)?.id, pin: pin || Boolean(same && target(tab).pin) });
  if (!same || want.name) run("tab.rename", { id: tab, name });
  run("tab.select", { id: tab });
}

/** The crew command, in the user's name: never with the role of an agent. */
async function crew(args, timeout = 30000) {
  const r = await exec("env", ["-u", "CREW_ROLE", `${home()}/.local/bin/crew`, ...args], { cwd: home(), timeout });
  if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim().split("\n").pop() || "crew failed");
  return r.stdout.trim();
}
// What the header shows as numbers and the panels as lists, read once for all of them.
async function needs() { const list = JSON.parse(await crew(["needs"])); setShared("crew.needs", list); return list; }
async function prs() {
  try { setShared("crew.github", { at: Date.now(), data: JSON.parse(await crew(["prs"], 60000)) }); }
  catch (e) { setShared("crew.github", { at: Date.now(), data: shared("crew.github")?.data ?? null, error: String(e.message ?? e) }); }
}
/** Pull requests of the user that need a hand, with the reason. */
const stuck = (p) => p.conflict ? "conflict" : p.checks === "failed" ? "checks failed" : p.review === "CHANGES_REQUESTED" ? "changes requested" : p.review === "APPROVED" && p.checks !== "running" && !p.draft ? "ready to merge" : null;
/** Opens a pull request, an issue or a Slack message as a page of the app. */
const page = (kind, x) => open(kind === "slack" ? { kind, url: x.url, path: x.url, name: `${x.channel === "DM" ? x.from : x.channel}`, sub: `Slack, ${x.from}`, slack: x } : { kind, url: x.url, path: x.url, name: `#${x.number} ${x.title.slice(0, 40)}`, sub: x.repo });

export async function startHub() {
  globalThis[Symbol.for("crew.hub")] = { file, folder, picture, repos, open, target, tabOf, put, glass, who, crew, needs, prs, stuck, page, popover, retint };
  retint();
  if (!map) map = JSON.parse((await readTextFile(`${appHome()}/${ICONS}/map.json`)) ?? "null");
}

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Scrollbar } from "gpui-base";
import { spaces, panes, focused, exec, readTextFile, watchFolder, theme, window, props } from "herdr";

// The panels share data in one VM, but their host tasks belong to separate copies.
const scans = globalThis[Symbol.for("herdr.repoStatus.v2")] ??= new Map();

async function repoStatus(root, on, { after, visiting, urgent, allowInactive }, cx, current) {
  const repo = JSON.stringify([on, root]), now = Date.now();
  for (const [key, scan] of scans) {
    if (scan.pollAt <= now || (!scan.pollAt && scan.task.is_done())) scans.delete(key);
  }
  while (current()) {
    let scan = scans.get(repo);
    const pending = scan && !scan.pollAt && !scan.task.is_done();
    const reusable = scan?.status?.code === 0 && Date.now() < scan.pollAt
      && (scan.started >= after || (!urgent && Date.now() < scan.watchAt));
    if (!reusable && (!pending || (visiting && scan.started !== undefined && scan.started < after))) {
      if (!allowInactive && window()?.active === false) return null;
      const next = {};
      next.task = cx.spawn(async cx => {
        await cx.sleep(25); // Let both listeners for a watch batch join before starting Git.
        if (!allowInactive && window()?.active === false) return;
        next.started = Date.now();
        try {
          next.status = await exec("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"], { cwd: root, on });
        } catch (error) {
          next.error = error;
        } finally {
          const finished = Date.now(), duration = finished - next.started;
          const delay = duration < 500 ? 0 : Math.min(60000, 5 * duration);
          next.watchAt = finished + delay;
          next.pollAt = finished + Math.max(10000, delay);
          if (next.status?.code !== 0 && scans.get(repo) === next) scans.delete(repo);
        }
      });
      scans.set(repo, next);
      scan = next;
    }
    // Resume through our own host task, so another copy's close cannot cancel our follow-up work.
    while (current() && !scan.pollAt && !scan.task.is_done()) await cx.sleep(50);
    if (!current()) return null;
    if (!scan.pollAt) continue; // The scanning copy closed or reloaded.
    return scan;
  }
  return null;
}

// A tab without a terminal (a file, the board) has no folder: keep the one its space showed last.
const places = new Map();
function location() {
  const space = spaces().find(s => s.active), f = focused();
  const all = panes(), pane = f?.pane ? all.find(p => p.pane === f.pane) : null;
  if (pane?.mod && places.has(space?.id)) return places.get(space.id);
  const beside = pane?.mod ? all.find(p => p.terminal && space?.tabs.some(tab => tab.id === p.tab)) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  const place = { cwd: beside?.cwd || pane?.cwd || f?.cwd || space?.folder, on, space: space?.id };
  places.set(space?.id, place);
  return place;
}
const key = () => JSON.stringify(location());
const hub = () => globalThis[Symbol.for("crew.hub")];
// The file the shown tab is about, to mark its row.
const viewing = () => hub()?.target(spaces().find(s => s.active)?.tabs.find(tab => tab.active)?.id)?.path;
// Reads write nothing under .git (no index refresh or lock, no fsmonitor cookie):
// the folder watch would see it, and every refresh would start the next one.
const READ = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "diff.autoRefreshIndex=false"];
const countLines = (text) => text ? text.split("\n").length - Number(text.endsWith("\n")) : 0;
export default class Changes extends View {
  init(_props, cx) {
    this.files = []; this.message = ""; this.handle = cx.focus_handle();
    this.input = InputState.new({ placeholder: "Commit message" });
    this.input.on("change", (_e, cx) => {
      const hadMessage = Boolean(this.message.trim());
      this.message = this.input.value();
      if (hadMessage !== Boolean(this.message.trim())) cx.notify();
    });
    this.input.on("submit", (_e, cx) => this.commit(cx));
    this.input.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.typing = false; cx.notify(); });
    this.refresh(cx);
    cx.timer.every(500, cx => this.refreshIfDue(cx));
  }

  refreshIfDue(cx) {
    const active = window()?.active !== false, context = this.context;
    const refocused = active && this.windowActive === false;
    this.windowActive = active;
    if (!context) return;
    if (refocused && (context.dirtyAt || !context.watch)) context.catchUp = true;
    if (!active || this.loading || this.busy) return;
    const now = Date.now();
    if (context.catchUp || (context.dirtyAt && now >= context.watchAt) || now >= context.pollAt) this.refresh(cx);
  }

  watch(root, context, cx) {
    if (context.on || context.watch?.root === root) return;
    context.watch?.pending?.cancel();
    const watch = { root };
    context.watch = watch;
    cx.spawn(async cx => {
      try {
        while (this.context === context && context.watch === watch) {
          watch.pending = watchFolder(root);
          const paths = await watch.pending;
          if (paths.length && context.watch === watch && this.current(context)) {
            context.dirtyAt = Date.now() + 1;
            this.refreshIfDue(cx);
          }
        }
      } catch {
        if (context.watch === watch) context.watch = null;
      }
    });
  }

  // One visit to a folder: results from an earlier visit to the same folder are stale too.
  current(context) {
    return this.context === context && key() === context.key;
  }

  refresh(cx, force = false) {
    const { cwd, on } = location(), next = key();
    const visiting = next !== this.context?.key;
    if (visiting) {
      this.context?.watch?.pending?.cancel();
      this.context = { key: next, on, dirtyAt: 0 }; this.root = null; this.files = []; this.message = ""; this.input.set_value(""); this.error = null; this.note = null; this.limited = false; this.many = null; this.picked = null; this.folds = {};
      this.loading = false;
    }
    // A load left behind in another folder (a slow git, a read that never ends) must not hold this one.
    const context = this.context;
    const now = Date.now();
    if (!cwd) {
      context.catchUp = false;
      context.dirtyAt = 0;
      context.pollAt = now + 10000;
      return;
    }
    if (this.loading || this.busy) return;
    if (force || (context.catchUp && !context.dirtyAt)) context.dirtyAt = now + 1;
    const request = {
      after: visiting ? now + 1 : context.dirtyAt || (context.lastStatus ?? -1) + 1,
      visiting,
      urgent: force || visiting || context.catchUp,
      allowInactive: force || visiting,
    };
    context.catchUp = false;
    context.pollAt = context.watchAt = now + 10000;
    this.loading = true;
    cx.spawn(async (cx) => {
      try {
        const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on });
        if (!this.current(context)) return;
        if (top.code !== 0) {
          // Not a repository: show the ones below it. Committing works in the repository that is picked.
          this.many = on || !hub()?.repos ? null : (await hub().repos(cwd, force || request.urgent)).repos;
          if (!this.current(context)) return;
          const picked = this.many?.find(r => r.path === this.picked);
          this.root = picked?.path ?? null; this.on = null; this.files = [];
          this.error = this.many?.length ? null : "No git repository here";
          context.dirtyAt = 0;
          return;
        }
        this.many = null;
        const root = top.stdout.trim(), git = (args) => exec("git", [...READ, ...args], { cwd: root, on });
        this.watch(root, context, cx);
        const scan = await repoStatus(root, on, request, cx, () => this.context === context);
        if (!scan || !this.current(context)) return;
        const { status, started, pollAt, watchAt } = scan;
        context.lastStatus = started;
        context.pollAt = pollAt;
        context.watchAt = watchAt;
        // A failed scan still answers the edit that asked for it: retrying at once would spin.
        if (context.dirtyAt <= started) context.dirtyAt = 0;
        if (scan.error) throw scan.error;
        if (status.code !== 0) throw new Error(status.stderr);
        if (request.urgent && request.after > started) context.catchUp = true;
        const entries = status.stdout.split("\0").filter(Boolean), shown = entries.slice(0, 1000);
        const tracked = shown.some(entry => !entry.startsWith("??"));
        const hasHead = tracked && (await git(["rev-parse", "--verify", "HEAD"])).code === 0;
        const stats = {};
        const results = !tracked ? [] : hasHead ? [await git(["diff", "HEAD", "--numstat", "-z", "--no-renames"])] : [await git(["diff", "--cached", "--numstat", "-z", "--no-renames"]), await git(["diff", "--numstat", "-z", "--no-renames"])];
        for (const result of results) {
          if (result.code !== 0) throw new Error(result.stderr);
          for (const entry of result.stdout.split("\0")) {
            const [a, d, ...parts] = entry.split("\t");
            if (!parts.length) continue;
            const path = parts.join("\t"), old = stats[path] ?? { add: 0, del: 0 };
            stats[path] = { add: old.add + (Number(a) || 0), del: old.del + (Number(d) || 0), binary: a === "-" };
          }
        }
        const files = [];
        for (const entry of shown) {
          const xy = entry.slice(0, 2), path = entry.slice(3), fresh = xy === "??";
          const conflict = xy.includes("U") || xy === "AA" || xy === "DD";
          const s = conflict ? "U" : xy.includes("D") ? "D" : fresh || xy.includes("A") ? "A" : "M";
          const stat = stats[path] ?? { add: 0, del: 0 };
          files.push({ path, status: s, fresh, ...stat });
        }
        if (!this.current(context)) return;
        this.root = root; this.on = on; this.hasHead = hasHead; this.files = files; this.limited = entries.length > 1000; this.error = null;
      } catch (e) { if (this.current(context)) this.error = String(e); }
      finally {
        if (this.context === context) this.loading = false;
        cx.notify();
      }
    });
  }

  commit(cx) {
    if (!this.message.trim() || !this.root || this.busy || this.loading || this.context?.key !== key()) return;
    const root = this.root, on = this.on, context = this.context, message = this.message.trim();
    this.busy = true; this.note = null;
    cx.spawn(async (cx) => {
      try {
        for (const args of [["add", "-A"], ["commit", "-m", message]]) {
          const r = await exec("git", args, { cwd: root, on });
          if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim());
        }
        if (this.current(context)) { this.message = ""; this.input.set_value(""); }
      } catch (e) { if (this.current(context)) this.note = `Commit failed: ${e}`; }
      finally { this.busy = false; this.refresh(cx, true); cx.notify(); }
    });
    cx.notify();
  }

  file(t, f, root, shown, indent = 0) {
    const parts = f.path.split("/"), folder = f.path.endsWith("/"), name = folder ? parts.slice(-2).join("/") : parts.pop();
    if (folder) parts.splice(-2);
    return h_flex().id(`change-${root}/${f.path}`).h(28).flex_none().px(8).pl(8 + indent).gap(8).items_center().rounded(7).cursor_pointer().when(shown === `${root}/${f.path}`, (e) => e.bg(t.selected)).hover((s) => s.bg(t.hover))
      .on_click((e) => hub()?.open(folder ? { path: root, repo: true, mode: "diff" } : { path: `${root}/${f.path}`, on: this.on, mode: "diff" }, e.click_count === 2))
      .child(div().w(14).flex_none().text_size(11).text_color(f.status === "A" ? t.ansi2 : f.status === "D" || f.status === "U" ? t.ansi1 : t.blocked).child(f.status))
      .when(Boolean(hub()), (e) => e.child(image(folder ? hub().folder(name.slice(0, -1), false) : hub().file(name)).size(16).flex_none()))
      .child(h_flex().flex_1().min_w(0).child(div().text_color(t.dim).truncate().child(parts.length ? parts.join("/") + "/" : "")).child(div().max_w(260).min_w(0).truncate().child(name)))
      .when(f.add > 0, (e) => e.child(div().text_size(11).text_color(t.ansi2).child(`+${f.add}`))).when(f.del > 0, (e) => e.child(div().text_size(11).text_color(t.ansi1).child(`−${f.del}`)));
  }

  // Opens a tab about the whole repository: every change, or its history.
  about(t, path, on, mode) {
    return h_flex().id(`${mode}-${path}`).size(22).flex_none().items_center().justify_center().rounded_full().text_color(t.dim).cursor_pointer()
      .tooltip(mode === "diff" ? "All changes, before and after" : "History and branches").hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => { cx.stop_propagation(); hub()?.open({ path, on: on ?? null, repo: true, mode }); })
      .child(svg(`mods/crew-panel/${mode === "diff" ? "compare" : "history"}.svg`).size(13));
  }

  // One heading per repository, its changed files below it. Clean ones share the last heading.
  repositories(t, shown) {
    const dirty = this.many.filter((r) => r.count), clean = this.many.filter((r) => !r.count);
    const head = (id, open, picked, click) => h_flex().id(`repo-${id}`).h(32).mt(2).flex_none().px(8).gap(7).items_center().rounded(9).cursor_pointer()
      .when(picked, (e) => e.bg("#ffffff1c")).hover((s) => s.bg(t.hover)).on_click((_e, cx) => { click(); cx.notify(); })
      .child(svg(`mods/crew-files/chevron-${open ? "down" : "right"}.svg`).size(12).flex_none().text_color(t.dim));
    const repo = (r) => {
      const open = Boolean(r.count) && (this.folds[r.path] ?? dirty.length <= 3), cut = r.name.lastIndexOf("/") + 1;
      return [head(r.path, open, this.picked === r.path, () => { this.folds[r.path] = !open; this.picked = this.root = r.path; })
        .child(svg("mods/crew-panel/repo.svg").size(14).flex_none().text_color(r.count ? t.ansi3 : t.ansi2))
        .child(h_flex().flex_1().min_w(0).child(div().min_w(0).truncate().text_color(t.dim).child(r.name.slice(0, cut))).child(div().max_w(200).flex_none().truncate().font_semibold().child(r.name.slice(cut))))
        .child(div().max_w(110).truncate().text_size(11).text_color(t.dim).child(r.branch))
        .when(r.ahead > 0, (e) => e.child(div().text_size(11).text_color(t.ansi2).child(`↑${r.ahead}`))).when(r.behind > 0, (e) => e.child(div().text_size(11).text_color(t.ansi1).child(`↓${r.behind}`)))
        .when(r.count > 0, (e) => e.child(div().flex_none().px(7).py(1).rounded_full().text_size(10.5).bg(t.ansi3.slice(0, 7) + "26").text_color(t.ansi3).child(String(r.count))).child(this.about(t, r.path, null, "diff")))
        .child(this.about(t, r.path, null, "history")),
      ...(open ? r.files.map((f) => this.file(t, f, r.path, shown, 18)) : [])];
    };
    const showClean = this.folds.clean ?? false;
    return [...dirty.flatMap(repo), ...(clean.length ? [head("clean", showClean, false, () => { this.folds.clean = !showClean; })
      .child(svg("mods/crew-panel/check.svg").size(13).flex_none().text_color(t.ansi2)).child(div().text_color(t.muted).child(`${clean.length} without changes`)), ...(showClean ? clean.flatMap(repo) : [])] : [])];
  }

  render(cx) {
    if (key() !== this.context?.key) this.refresh(cx);
    else this.refreshIfDue(cx);
    const t = theme(), shown = viewing(), many = this.many, all = many ? many.flatMap((r) => r.files) : this.files;
    const add = all.reduce((n, f) => n + f.add, 0), del = all.reduce((n, f) => n + f.del, 0), changed = many ? many.reduce((n, r) => n + r.count, 0) : all.length;
    const target = many?.find((r) => r.path === this.root);
    const enabled = Boolean(this.message.trim() && this.root && !this.busy && !this.loading);
    const bare = props()?.bare === true;
    return v_flex().id("changes").size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13)
      .when(!bare, el => el.rounded(10).bg(t.background).border_1().border_color(t.border))
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape" && this.typing) { this.typing = false; this.handle.focus(); cx.stop_propagation(); cx.notify(); }
      })
      .child(h_flex().h(bare ? 32 : 39).flex_none().px(14).gap(8).items_center()
        .when(bare, el => el.text_size(12.5))
        .when(!bare, el => el.border_b(1).border_color("#ffffff1a"))
        .child((bare ? div().font_medium() : div().font_semibold()).child("Changes"))
        .child(div().px(7).py(1).rounded_full().bg("#ffffff1a").text_size(10.5).text_color(t.muted).child(`${changed} ${changed === 1 ? "file" : "files"}` + (many ? ` in ${many.filter((r) => r.count).length} repos` : "")))
        .child(div().flex_1()).child(div().text_size(11).text_color(t.ansi2).child(`+${add}`)).child(div().text_size(11).text_color(t.ansi1).child(`−${del}`))
        .when(!many && Boolean(this.root), (e) => e.child(this.about(t, this.root, this.on, "diff")).child(this.about(t, this.root, this.on, "history"))))
      // overflow_y_scrollbar() wraps the list, so its flex sizing never reached the panel's layout.
      .child(div().flex_1().min_h(44).relative()
        .child(v_flex().id("changes-list").absolute().inset_0().overflow_y_scroll().p(6).children(this.files.map((f) => this.file(t, f, this.root, shown))).when(!this.files.length && !many?.length, (e) => e.child(div().p(8).text_color(t.dim).child(this.error || (this.loading ? "Loading changes…" : this.root ? "No uncommitted changes" : "No folder"))))).when(Boolean(many?.length), (e) => e.children(this.repositories(t, shown)))
        .child(Scrollbar.vertical("changes-list").absolute().inset_0()))
      .when(this.limited, el => el.child(div().px(12).py(4).text_size(11).text_color(t.dim).child("Showing the first 1,000 changed files")))
      .when(Boolean(this.note), (e) => e.child(div().px(10).pb(8).text_size(11).text_color(t.ansi1).child(this.note)))
      .when(Boolean(target?.count), (e) => e.child(div().px(14).pt(8).text_size(11.5).text_color(t.dim).truncate().child(`Commit everything in ${target?.name} (${target?.branch})`)))
      .when(!many || Boolean(target?.count), (e) => e.child(h_flex().flex_none().p(10).gap(8).border_t(1).border_color("#ffffff1a")
        .child(div().id("commit-message").flex_1().min_w(0).h(32).px(10).flex().items_center().rounded(8).border_1().border_color(this.typing ? t.accent : t.border).cursor_text().on_mouse_down("left", (_e, cx) => cx.stop_propagation()).child(Input.new(this.input).h_full().text_size(12).text_color(t.foreground)))
        .child(div().id("commit").h(32).px(14).flex().items_center().rounded(8).bg(enabled ? t.solid : t.raised).text_color(enabled ? t.solid_foreground : t.dim).text_size(12).when(enabled, (e) => e.cursor_pointer()).on_click((_e, cx) => this.commit(cx)).child(this.busy ? "Committing…" : "Commit"))));
  }
}

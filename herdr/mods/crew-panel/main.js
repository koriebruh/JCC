// Crew panels. props.view: "board" (default, a tab beside the terminals), "git", "inbox" (side panel), "space" (new space chooser).
import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex, Input, InputState } from "gpui-base";
import { theme, props, run, exec, notify, closeOverlay, openOverlay, terminals, window, watchFolder, checking, layoutOptions, layout, home, shared, setShared, panes } from "herdr";
import { where, crew, ago, STATUSES } from "./crew.js";

// The surface shared by the crew popups, from crew-tabs/hub.js; they open with frame "none".
const glass = (el, view) => (globalThis[Symbol.for("crew.hub")]?.glass ?? ((x) => x.bg(theme().popover)))(el, view);

const hub = () => globalThis[Symbol.for("crew.hub")];
const icon = (name, size = 14) => svg(`mods/crew-panel/${name}.svg`).size(size).flex_none();
function find(node, id) {
  if (node?.id === id) return node;
  for (const c of node?.children ?? []) { const f = find(c, id); if (f) return f; }
  return null;
}

// The board lives in a tab, so it is exactly as big as a terminal. One per space.
function openBoard() {
  const space = where()?.space;
  const tabs = new Set(space?.tabs.map((t) => t.id));
  const open = panes().find((p) => p.mod === "crew-panel" && tabs.has(p.tab));
  if (open) run("tab.select", { id: open.tab });
  else run("tab.new", { name: "Board", mod: "crew-panel" });
}

export default class Crew extends View {
  init(_p, cx) {
    this.view = props()?.view ?? "board";
    this.data = null;
    this.error = null;
    this.busy = {};
    if (this.view === "space") {
      this.handle = cx.focus_handle();
      this.handle.focus();
      return;
    }
    if (this.view === "inbox") {
      this.words = InputState.new({ placeholder: "Keywords, comma separated" });
      this.words.on("submit", (_e, cx) => this.watch(cx, null, this.words.value()));
    }
    // Folded groups and hidden sections stay as the user left them.
    try { this.kept = JSON.parse(localStorage.getItem("kept") ?? "{}") ?? {}; } catch { this.kept = {}; }
    this.kept.folds ??= {}; this.kept.hidden ??= {};
    if (this.view === "board") {
      this.order = InputState.new({ placeholder: "Tell the leader what to do…" });
      this.order.on("submit", (_e, cx) => { const text = this.order.value().trim(); if (text) this.act(cx, "order", ["tell", "leader", "--", text], "Leader", () => this.order.set_value("")); });
    }
    if (this.view === "board" || this.view === "inbox") {
      this.answer = InputState.new({ placeholder: "Your answer, then Enter" });
      this.answer.on("submit", (_e, cx) => { const n = (shared("crew.needs") ?? []).find((x) => this.askId(x) === this.answering); if (n && this.answer.value().trim()) this.reply(cx, n, this.answer.value().trim()); });
    }
    if (checking()) return;
    // The palette and the shortcut open this mod as a dialog: hand over to the board's tab.
    if (this.view === "board" && props()?.overlay) { openBoard(); closeOverlay(props().overlay); return; }
    this.load(cx);
    if (this.view === "inbox") { this.loadJira(cx, false); this.loadSlack(cx, false); }
    // A space switch shows within a second; the data itself is refetched far less often.
    cx.timer.every(1000, (cx) => {
      if (!this.shown()) return;
      const every = this.view === "inbox" ? 300000 : this.view === "git" ? 15000 : 10000;
      if (this.view === "inbox" && (shared("crew.slack")?.at ?? 0) > (this.slack?.at ?? 0)) this.loadSlack(cx, false);
      if ((this.view !== "inbox" && where()?.id !== this.at?.id) || Date.now() - (this.loaded ?? 0) > every) this.load(cx);
    });
  }

  shown() {
    if (!window()?.visible) return false;
    if (this.view === "board") return true;
    const root = layout();
    return find(root, "panel")?.hidden !== true && find(root, "panel-body")?.active === this.view;
  }

  load(cx) {
    if (this.loading) return;
    this.loading = true;
    this.loaded = Date.now();
    const at = where();
    if (at?.id !== this.at?.id && this.view !== "inbox") this.data = null;
    this.at = at;
    cx.spawn(async (cx) => {
      try {
        if (this.view === "inbox") {
          this.accounts = JSON.parse(await crew(null, ["accounts"]));
          await hub()?.prs();
        }
        else if (!at) this.data = null;
        else if (this.view === "git") {
          this.data = JSON.parse(await crew({ cwd: at.cwd }, ["git", "--cwd", at.cwd]));
          if (this.data.repo) this.loadHub(cx, this.data.root);
          if (!this.data.repo && hub()?.repos) {
            this.data.repos = (await hub().repos(at.cwd, false)).repos;
            // Repositories that are open in the list follow along.
            for (const path of Object.keys(this.opened ?? {})) if (this.data.repos.some((r) => r.path === path)) this.opened[path] = JSON.parse(await crew({ cwd: path }, ["git", "--cwd", path]));
          }
        }
        else { this.data = JSON.parse(await crew(at, ["list", "--json"])); this.follow(cx); }
        this.error = null;
      } catch (e) { this.error = String(e.message ?? e); }
      this.loading = false;
      cx.notify();
    });
  }

  // Pull requests and issues of one repository, over the network: when it is opened, then every five minutes.
  loadHub(cx, root, force) {
    this.gh ??= {};
    const was = this.gh[root];
    if (was?.busy || (!force && was && Date.now() - was.at < 300000)) return;
    this.gh[root] = { ...was, at: Date.now(), busy: true };
    cx.spawn(async (cx) => {
      try { this.gh[root] = { at: Date.now(), data: JSON.parse(await crew(null, ["repo", "--cwd", root], 60000)) }; }
      catch (e) { this.gh[root] = { ...was, at: Date.now(), busy: false, error: String(e.message ?? e) }; }
      cx.notify();
    });
  }

  keep() { localStorage.setItem("kept", JSON.stringify(this.kept)); }

  // The board redraws as soon as a worker moves its card.
  follow(cx) {
    const dir = this.data?.dir;
    if (!dir || this.following === dir || !this.data.cards.length) return;
    this.following = dir;
    cx.spawn(async (cx) => {
      try { while (this.following === dir) { await watchFolder(dir); this.load(cx); } } catch { this.following = null; }
    });
  }

  loadJira(cx, refresh) {
    if (this.busy.jira) return;
    this.busy.jira = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try { this.jira = JSON.parse(await crew(null, refresh ? ["jira", "--refresh"] : ["jira"], 180000)); this.jiraError = null; }
      catch (e) { this.jiraError = String(e.message ?? e); }
      this.busy.jira = false;
      cx.notify();
    });
  }

  loadSlack(cx, refresh, more = []) {
    if (this.busy.slack) return;
    this.busy.slack = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        this.slack = JSON.parse(await crew(null, ["slack", ...(refresh ? ["--refresh"] : []), ...more], 180000));
        this.slackError = null;
        setShared("crew.slack", { at: this.slack.at, last: Math.max(0, ...this.slack.messages.filter((m) => m.kind !== "channel").map((m) => m.at)) });
      } catch (e) { this.slackError = String(e.message ?? e); }
      this.busy.slack = false;
      cx.notify();
    });
  }

  // Which channels and keywords Slack is searched for. Saving reads Slack again.
  watch(cx, channels, words) {
    const now = this.slack?.watch ?? { channels: [], words: [] };
    this.loadSlack(cx, true, ["--watch", (channels ?? now.channels).join(","), "--words", words ?? now.words.join(",")]);
  }

  // Changes the account gh and git use everywhere on this computer, as `gh auth switch` does.
  switchAccount(cx, login) {
    this.picking = false;
    if (this.busy.account) return;
    this.busy.account = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try { this.accounts = JSON.parse(await crew(null, ["accounts", "--switch", login])); setShared("crew.github", null); this.gh = {}; }
      catch (e) { notify({ title: "GitHub", body: String(e.message ?? e), level: "warning" }); }
      this.busy.account = false;
      this.load(cx);
      cx.notify();
    });
  }

  // Runs a crew command for a button. `done`: the title of the notification; `then`: what to do when it worked.
  act(cx, id, args, done, then, at = where()) {
    if (this.busy[id]) return;
    this.busy[id] = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try { const text = await crew(at, args, 180000); if (done) notify({ title: done, body: text, level: "success" }); then?.(cx); }
      catch (e) { notify({ title: "Crew", body: String(e.message ?? e), level: "warning" }); }
      this.busy[id] = false;
      if (this.view === "board") this.load(cx);
      cx.notify();
    });
  }

  // ---- Decisions: what agents of every project ask the user.
  askId(n) { return `${n.key}-${n.id}-${n.at}`; }

  reply(cx, n, text) {
    this.act(cx, this.askId(n), ["answer", "--cwd", n.root, n.id, "--", text], `${n.project} ${n.id}`, (cx) => {
      this.answering = null;
      setShared("crew.needs", (shared("crew.needs") ?? []).filter((x) => this.askId(x) !== this.askId(n)));
      cx.notify();
    }, null);
  }

  // The terminal of whoever asked: the card's worker, else the project's leader.
  asker(n) {
    const of = terminals().filter((x) => x.state === "live" && x.labels?.["crew.key"] === n.key);
    return of.find((x) => x.labels["crew.card"] === n.id) ?? of.find((x) => x.labels["crew.role"] === "leader");
  }

  decision(t, n, wide) {
    const id = this.askId(n), busy = this.busy[id], who = this.asker(n), open = this.answering === id;
    const pic = hub()?.who(who?.labels["crew.agent"] ?? n.agent ?? "claude", n.worker ? "worker" : "leader", n.worker, "blocked");
    const button = (key, label, strong, fn, tip) => h_flex().id(`${id}-${key}`).min_h(28).px(12).py(4).items_center().rounded_full().cursor_pointer().text_size(12).max_w_full()
      .bg(strong ? t.accent : "#ffffff1f").text_color(strong ? "#14171d" : t.foreground).when(strong, (el) => el.font_semibold()).hover((s) => s.bg(strong ? "#9dbbd6" : "#ffffff38"))
      .when(Boolean(tip), (el) => el.tooltip(tip)).on_click((_e, cx) => { cx.stop_propagation(); if (!busy) fn(cx); }).child(div().min_w(0).child(label));
    return v_flex().id(`ask-${id}`).p(12).gap(9).flex_none().rounded(14).bg("#ffffff17").border(1).border_color("#ffffff26").when(wide, (el) => el.w(430)).when(!wide, (el) => el.mx(10).mt(6))
      .child(h_flex().gap(8).items_center()
        .when(Boolean(pic), (el) => el.child(image(pic).size(26).flex_none()))
        .child(div().min_w(0).truncate().font_semibold().text_color(t.foreground).child(n.worker ?? "Leader"))
        .child(div().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(`${n.project} ${n.id}`))
        .child(div().flex_1()).child(div().flex_none().text_size(11).text_color(t.dim).child(ago(n.at * 1000)))
        .when(Boolean(who), (el) => el.child(this.action(t, `${id}-open`, "external", "Open its terminal", () => run("agent.focus", { terminal: who.address })))))
      .child(div().text_size(13).line_height(1.42).text_color(t.foreground).child(n.text))
      .when(n.text !== n.title && Boolean(n.worker), (el) => el.child(div().truncate().text_size(11.5).text_color(t.dim).child(n.title)))
      .child(h_flex().flex_wrap().gap(6).items_center()
        .children(n.options.map((o, i) => button(`o${i}`, o, o === n.recommend, (cx) => this.reply(cx, n, o), o === n.recommend ? "Recommended by the agent" : "Answer with this")))
        .when(!open, (el) => el.child(button("write", n.options.length ? "Something else…" : "Answer…", false, (cx) => { this.answering = id; this.answer.set_value(""); this.answer.focus?.(); cx.notify(); })))
        .when(Boolean(busy), (el) => el.child(svg("mods/workspace-chrome/spinner.svg").size(13).flex_none().text_color(t.dim).spin(900))))
      .when(open, (el) => el.child(this.field(t, this.answer, 32)));
  }

  field(t, state, height) {
    return div().h(height).px(12).flex().flex_none().items_center().rounded_full().bg("#0000002e").border(1).border_color("#ffffff26").child(Input.new(state).h_full().text_size(12.5).text_color(t.foreground));
  }

  chip(t, text, color) {
    return div().flex_none().px(7).py(1).rounded_full().text_size(10.5).bg(`${(color ?? t.muted).slice(0, 7)}26`).text_color(color ?? t.muted).child(text);
  }

  // `face`: an icon of this mod.
  action(t, id, face, tip, fn, busy) {
    return h_flex().id(id).size(24).flex_none().items_center().justify_center().rounded_full().text_color(t.dim).tooltip(tip)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => { cx.stop_propagation(); fn(cx); })
      .child(busy ? svg("mods/workspace-chrome/spinner.svg").size(12).spin(900) : icon(face, 13));
  }

  head(t, title, sub, ...right) {
    return h_flex().h(40).px(14).gap(8).flex_none().items_center().border_b(1).border_color("#ffffff1a")
      .child(div().text_size(13).font_semibold().text_color(t.foreground).child(title))
      .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(sub ?? ""))
      .children(right);
  }

  empty(t, text) { return div().px(14).py(6).text_size(12).text_color(t.dim).child(text); }

  render() {
    const t = theme();
    if (this.view === "space") return this.space(t);
    const body = this.view === "git" ? this.git(t) : this.view === "inbox" ? this.inbox(t) : this.board(t);
    return v_flex().size_full().min_h(0).text_size(12.5).children(body);
  }

  git(t) {
    const g = this.data;
    const head = this.head(t, "Git", "");
    if (this.error) return [head, this.empty(t, this.error)];
    if (!g) return [head, this.empty(t, "Reading branches…")];
    if (!g.repo && g.repos?.length) return [this.head(t, "Git", `${g.repos.length} repositories`, this.sectionsButton(t)), this.sectionsBar(t), v_flex().id("git-repos").flex_1().min_h(0).pb(12).overflow_y_scrollbar().children(g.repos.filter((r) => r.count || r.ahead || r.behind || !this.kept.hidden.clean).flatMap((r) => this.repo(t, r)))];
    if (!g.repo) return [head, this.empty(t, "No git repository here.")];
    const at = where(), now = g.worktrees.find((w) => w.path === g.root) ?? g.worktrees[0];
    return [this.head(t, "Git", g.repo, this.about(t, g.root, "diff"), this.about(t, g.root, "history"), this.sectionsButton(t),
      this.action(t, "git-refresh", "refresh", "Fetch from the remote", (cx) => { this.act(cx, "fetch", ["sync", "fetch", "--cwd", g.root], null, (cx) => { this.load(cx); this.loadHub(cx, g.root, true); }, null); }, this.busy.fetch || this.gh?.[g.root]?.busy)),
    this.sectionsBar(t),
    v_flex().id("git-list").flex_1().min_h(0).pb(12).overflow_y_scrollbar()
      .child(this.current(t, g, now, at))
      .children(this.branches(t, g, g.root))];
  }

  // Which sections the Git panel shows. Hidden ones stay hidden until they are switched on again.
  sectionsButton(t) { return this.action(t, "git-sections", "sections", "Choose what to show", (cx) => { this.picks = !this.picks; cx.notify(); }); }

  sectionsBar(t) {
    if (!this.picks) return div();
    const chip = ([id, label, face]) => {
      const off = this.kept.hidden[id];
      return h_flex().id(`show-${id}`).h(26).px(10).gap(6).flex_none().items_center().rounded_full().cursor_pointer().text_size(11.5).bg(off ? "#ffffff0d" : "#ffffff2e").text_color(off ? t.dim : t.foreground)
        .hover((s) => s.bg("#ffffff24")).tooltip(off ? "Hidden, click to show" : "Shown, click to hide").on_click((_e, cx) => { if (off) delete this.kept.hidden[id]; else this.kept.hidden[id] = true; this.keep(); cx.notify(); })
        .child(icon(off ? "close" : face, 12)).child(label);
    };
    return h_flex().flex_wrap().gap(5).px(12).pt(10).pb(2).flex_none().children([["prs", "Pull requests", "pull-request"], ["issues", "Issues", "issue"], ["worktrees", "Worktrees", "worktree"], ["branches", "Branches", "branch"], ["gone", "Deleted on remote", "stale"], ["clean", "Repos without changes", "repo"]].map(chip));
  }

  // The branch checked out now, with what can be done about it.
  current(t, g, w, at) {
    const b = g.branches.find((x) => x.name === w?.branch), pr = this.gh?.[g.root]?.data?.prs.find((p) => p.branch === b?.name);
    const main = /^(main|master)$/.test(b?.name ?? "");
    const sync = (what, face, label, strong) => h_flex().id(`sync-${what}`).h(28).px(11).gap(6).items_center().rounded_full().cursor_pointer().text_size(12).bg(strong ? t.accent : "#ffffff1f").text_color(strong ? "#14171d" : t.foreground).hover((s) => s.bg(strong ? "#9dbbd6" : "#ffffff38"))
      .on_click((_e, cx) => this.act(cx, what, ["sync", what, "--cwd", g.root], g.repo, (cx) => { this.load(cx); this.loadHub(cx, g.root, true); }, null))
      .child(this.busy[what] ? svg("mods/workspace-chrome/spinner.svg").size(12).spin(900) : icon(face, 12)).child(label);
    return v_flex().mx(10).mt(10).p(12).gap(9).flex_none().rounded(14).bg("#ffffff12").border(1).border_color("#ffffff1f")
      .child(h_flex().gap(8).items_center().child(icon("branch", 15).text_color(t.ansi4)).child(div().min_w(0).truncate().font_semibold().text_color(t.foreground).child(b?.name ?? "No branch"))
        .child(div().flex_1()).when(w?.changes > 0, (el) => el.child(this.chip(t, `${w.changes} changed`, t.ansi3))).when(w?.changes === 0, (el) => el.child(this.chip(t, "clean", t.ansi2))))
      .when(Boolean(b), (el) => el.child(h_flex().gap(6).text_size(11.5).text_color(t.dim).child(div().flex_1().min_w(0).truncate().child(b.subject)).child(div().flex_none().child(ago(b.at * 1000)))))
      .when(Boolean(b), (el) => el.child(h_flex().flex_wrap().gap(6)
        .when(b.behind > 0, (x) => x.child(sync("pull", "pull", `Pull ${b.behind}`, true)))
        .when(b.ahead > 0 || (!b.upstream && !b.gone), (x) => x.child(sync("push", "push", b.ahead > 0 ? `Push ${b.ahead}` : "Push branch", b.behind === 0)))
        .when(!main && !pr && Boolean(this.gh?.[g.root]?.data?.repo), (x) => x.child(sync("pr", "pull-request", "Open pull request")))
        .when(Boolean(pr), (x) => x.child(h_flex().id("sync-openpr").h(28).px(11).gap(6).items_center().rounded_full().cursor_pointer().text_size(12).bg("#ffffff1f").text_color(t.foreground).hover((s) => s.bg("#ffffff38")).on_click(() => hub()?.page("pr", pr)).child(icon("pull-request", 12).text_color(t.ansi2)).child(`#${pr?.number}`)))
        .when(Boolean(at), (x) => x.child(h_flex().id("sync-tree").h(28).px(11).gap(6).items_center().rounded_full().cursor_pointer().text_size(12).bg("#ffffff1f").text_color(t.foreground).hover((s) => s.bg("#ffffff38")).tooltip("A branch in a folder of its own, for work beside this one")
          .on_click(() => openOverlay({ mod: "crew-worktree", kind: "dialog", frame: "none", width: 460, height: 280, props: { space: at.space.id, folder: at.cwd, action: "new" } })).child(icon("plus", 12)).child("Worktree")))));
  }

  about(t, path, mode) {
    return this.action(t, `${mode}-${path}`, mode === "diff" ? "compare" : "history", mode === "diff" ? "All changes, before and after" : "History and branches", () => hub()?.open({ path, on: null, repo: true, mode }));
  }

  // One repository of a folder that holds several. Opening it reads its branches.
  repo(t, r) {
    this.opened ??= {};
    const open = this.opened[r.path], cut = r.name.lastIndexOf("/") + 1;
    return [h_flex().id(`repo-${r.path}`).mx(6).mt(1).px(8).h(31).gap(8).flex_none().items_center().rounded(10).cursor_pointer().when(Boolean(open), (el) => el.bg("#ffffff17")).hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => {
        if (open) { delete this.opened[r.path]; cx.notify(); return; }
        this.opened[r.path] = {};
        this.loadHub(cx, r.path);
        cx.notify();
        cx.spawn(async (cx) => {
          try { this.opened[r.path] = JSON.parse(await crew({ cwd: r.path }, ["git", "--cwd", r.path])); } catch (e) { this.opened[r.path] = { error: String(e.message ?? e) }; }
          cx.notify();
        });
      })
      .child(svg(`mods/files/chevron-${open ? "down" : "right"}.svg`).size(12).flex_none().text_color(t.dim))
      .child(icon("repo", 14).text_color(r.count ? t.ansi3 : t.ansi2))
      .child(h_flex().flex_1().min_w(0).child(div().min_w(0).truncate().text_color(t.dim).child(r.name.slice(0, cut))).child(div().max_w(200).flex_none().truncate().font_semibold().text_color(t.foreground).child(r.name.slice(cut))))
      .child(div().max_w(120).truncate().text_size(11).text_color(t.dim).child(r.branch))
      .when(r.ahead > 0, (el) => el.child(div().text_size(11).text_color(t.ansi2).child(`↑${r.ahead}`))).when(r.behind > 0, (el) => el.child(div().text_size(11).text_color(t.ansi1).child(`↓${r.behind}`)))
      .when(r.count > 0, (el) => el.child(this.chip(t, String(r.count), t.ansi3)))
      .child(this.about(t, r.path, "diff")).child(this.about(t, r.path, "history")),
    ...(!open ? [] : open.error ? [this.empty(t, open.error)] : open.repo ? this.branches(t, open, r.path) : [this.empty(t, "Reading branches…")])];
  }

  // Worktrees and branches of one repository.
  branches(t, g, key) {
    const inTree = new Set(g.worktrees.map((w) => w.branch));
    const byName = Object.fromEntries(g.branches.map((b) => [b.name, b]));
    const sync = (b) => h_flex().gap(5).flex_none().text_size(11)
      .when(b?.ahead > 0, (el) => el.child(div().text_color(t.ansi2).child(`↑${b.ahead}`)))
      .when(b?.behind > 0, (el) => el.child(div().text_color(t.ansi1).child(`↓${b.behind}`)))
      .when(Boolean(b?.gone), (el) => el.child(this.chip(t, "remote gone", t.ansi3)))
      .when(Boolean(b) && !b.upstream, (el) => el.child(this.chip(t, "not pushed")));
    const row = (id, face, title, b, color, extra, click, tip) => h_flex().id(`${id}-${key}`).mx(6).px(8).py(6).gap(10).flex_none().items_start().rounded(10).tooltip(tip)
      .hover((s) => s.bg("#ffffff17")).when(Boolean(click), (el) => el.cursor_pointer().on_click(click))
      .child(div().pt(2).flex_none().child(icon(face, 14).text_color(color)))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(h_flex().gap(6).items_center().child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(title)).children(extra).child(sync(b)))
        .when(Boolean(b), (el) => el.child(h_flex().gap(6).text_size(11).text_color(t.dim)
          .child(div().flex_1().min_w(0).truncate().child(b.subject)).child(div().flex_none().child(ago(b.at * 1000))))));
    const others = g.branches.filter((b) => !inTree.has(b.name));
    const list = (branches, kind, color) => branches.map((b, i) => row(`${kind}-${i}`, "branch", b.name, b, color, [], () => hub()?.open({ path: g.root, on: null, repo: true, mode: "branch", branch: b.name }), `What ${b.name} changes. ${b.author}: ${b.subject}`));
    const trees = g.worktrees.filter((w) => w.path !== g.root), gh = this.gh?.[key], hide = this.kept.hidden, me = shared("crew.github")?.data?.account;
    const gone = others.filter((b) => b.gone), rest = others.filter((b) => !b.gone);
    // A section without rows takes no room, apart from the two that say what GitHub answered.
    return [
      ...(hide.prs || (gh?.data && !gh.data.repo) ? [] : this.group(t, `prs${key}`, "Pull requests", t.ansi2, gh?.data ? gh.data.prs.map((p) => this.prRow(t, p, me, "git")) : [], false, "pull-request", gh?.error ?? (gh?.data ? "None open" : "Asking GitHub…"))),
      ...(hide.issues || (gh?.data && !gh.data.repo) ? [] : this.group(t, `issues${key}`, "Issues", t.accent, gh?.data ? gh.data.issues.map((x) => this.issueRow(t, x, "git")) : [], false, "issue", gh?.error ? "Not loaded" : gh?.data ? "None open" : "Asking GitHub…")),
      ...(hide.worktrees || !trees.length ? [] : this.group(t, `worktrees${key}`, "Worktrees", t.ansi4, trees.map((w, i) => row(`wt-${i}`, "worktree", w.branch ?? "(detached)", byName[w.branch], w.changes > 0 ? t.ansi3 : t.ansi4,
        w.changes > 0 ? [this.chip(t, `${w.changes} changed`, t.ansi3)] : [], () => run("tab.new", { folder: w.path }), `Open a terminal in ${w.path}`)), false, "worktree")),
      ...(hide.branches || !rest.length ? [] : this.group(t, `branches${key}`, "Branches", t.ansi5, list(rest, "br", t.ansi5), rest.length > 12, "branch")),
      ...(hide.gone || !gone.length ? [] : this.group(t, `gone${key}`, "Deleted on the remote", t.ansi1, list(gone, "gone", t.ansi1), true, "close")),
    ];
  }

  // A pull request: its state in words and colour, a click opens it here.
  prRow(t, p, me, kind) {
    const why = hub()?.stuck(p), bad = why && why !== "ready to merge";
    const color = p.draft ? t.dim : bad ? t.ansi1 : why ? t.ansi2 : p.checks === "running" ? t.ansi3 : t.ansi2;
    return this.item(t, { id: `${kind}-${p.repo}-${p.number}`, face: "pull-request", ref: `${kind === "git" ? "" : p.repo}#${p.number}`, source: `${p.repo}#${p.number}`, title: p.title, url: p.url, color, meta: ago(Date.parse(p.updated)), open: () => hub()?.page("pr", p),
      chips: [...(p.author !== me ? [div().flex_none().max_w(110).truncate().child(p.author)] : []), ...(p.draft ? [this.chip(t, "draft")] : []), ...(why ? [this.chip(t, why, color)] : p.checks === "ok" ? [icon("passed", 12).text_color(t.ansi2)] : p.checks === "running" ? [this.chip(t, "checks running", t.ansi3)] : [])] });
  }

  issueRow(t, x, kind) {
    return this.item(t, { id: `${kind}-i-${x.repo}-${x.number}`, face: "issue", ref: `${kind === "git" ? "" : x.repo}#${x.number}`, source: `${x.repo}#${x.number}`, title: x.title, url: x.url, color: t.accent, meta: ago(Date.parse(x.updated)), open: () => hub()?.page("issue", x),
      chips: [...x.labels.slice(0, 2).map((l) => this.chip(t, l)), ...(x.comments ? [h_flex().gap(3).items_center().flex_none().child(icon("message", 11)).child(String(x.comments))] : [])] });
  }

  // What needs the user first, then one tab per service under its own logo.
  inbox(t) {
    const opts = layoutOptions(), gh = shared("crew.github"), d = gh?.data, asks = shared("crew.needs") ?? [];
    const issues = this.jira?.issues ?? [], messages = this.slack?.messages ?? [];
    const seen = shared("crew.slack.seen") ?? 0, stuck = (d?.mine ?? []).filter((p) => hub()?.stuck(p));
    const unread = messages.filter((m) => m.at > seen && (m.kind === "mention" || m.kind === "dm"));
    const you = asks.length + (d?.review.length ?? 0) + stuck.length + unread.length;
    const tabs = [
      ["you", "For you", () => icon("foryou", 15).text_color(t.accent), you],
      ["prs", "GitHub", () => svg("icons/gh.svg").size(15).text_color(t.foreground), d ? d.mine.length + d.review.length + d.issues.length : 0],
      ...(opts.crew_jira === false ? [] : [["jira", "Jira", () => image("mods/crew-panel/jira.svg").size(14), issues.length]]),
      ["slack", "Slack", () => image("mods/crew-panel/slack.svg").size(14), messages.filter((m) => m.at > seen).length],
    ];
    const tab = tabs.some(([id]) => id === this.tab) ? this.tab : "you";
    const newest = messages[0]?.at ?? 0;
    // Only the chosen tab spells its name, so all of them fit a narrow panel.
    const pick = ([id, label, logo, count]) => h_flex().id(`inbox-${id}`).h(28).px(8).gap(6).items_center().justify_center().rounded_full().cursor_pointer().tooltip(label)
      .when(tab === id, (el) => el.flex_1().bg("#ffffff2e").text_color(t.foreground)).when(tab !== id, (el) => el.min_w(48).text_color(t.muted).hover((s) => s.bg(t.hover)))
      .on_click((_e, cx) => { this.tab = id; if (id === "slack") setShared("crew.slack.seen", newest); cx.notify(); })
      .child(logo()).when(tab === id, (el) => el.child(div().font_medium().child(label))).when(count > 0, (el) => el.child(div().text_size(11).text_color(tab === id ? t.foreground : t.dim).child(String(count))));
    const bar = {
      you: () => [you ? `${you} waiting` : "", this.action(t, "you-refresh", "refresh", "Refresh decisions and GitHub", (cx) => { hub()?.needs().catch(() => {}); this.load(cx); }, this.loading)],
      prs: () => [d ? `updated ${ago(gh.at)}` : "asking GitHub…", this.action(t, "pr-refresh", "refresh", "Refresh GitHub", (cx) => this.load(cx), this.loading)],
      jira: () => [this.since(this.jira, this.busy.jira), this.action(t, "jira-refresh", "refresh", "Refresh from every Jira site your Atlassian logins reach. Uses two small Claude calls, about 25 s.", (cx) => this.loadJira(cx, true), this.busy.jira)],
      slack: () => [this.since(this.slack, this.busy.slack),
        this.action(t, "slack-filter", "filter", "Choose channels and keywords", (cx) => {
          this.choosing = !this.choosing;
          if (this.choosing) this.words.set_value((this.slack?.watch.words ?? []).join(", "));
          cx.notify();
        }),
        this.action(t, "slack-refresh", "refresh", "Refresh from Slack. Uses a small Claude call, about 10 s.", (cx) => this.loadSlack(cx, true), this.busy.slack)],
    };
    const [sub, ...buttons] = bar[tab]();
    const forYou = () => you ? [
      ...(asks.length ? this.group(t, "asks", "Your decision", t.ansi1, asks.map((n) => this.decision(t, n, false)), false, "question") : []),
      ...(d?.review.length ? this.group(t, "review", "Waiting for my review", t.ansi5, d.review.map((p) => this.prRow(t, p, d.account, "you")), false, "review") : []),
      ...(stuck.length ? this.group(t, "stuck", "My pull requests", t.ansi3, stuck.map((p) => this.prRow(t, p, d.account, "you")), false, "pull-request") : []),
      ...(unread.length ? this.group(t, "unread", "New on Slack", t.ansi4, this.slackRows(t, unread, true), false, "message") : []),
    ] : [this.empty(t, gh?.error ?? "Nothing needs you. Questions from agents, reviews and new messages show up here.")];
    const rows = { you: forYou, prs: () => this.prRows(t, d, Number(opts.crew_stale ?? 7), gh?.error), jira: () => this.jiraRows(t, issues), slack: () => this.slackRows(t, messages) };
    return [
      this.head(t, "Inbox", sub, ...buttons),
      h_flex().mx(10).my(8).p(3).gap(2).flex_none().rounded_full().bg("#ffffff12").border(1).border_color("#ffffff1f").children(tabs.map(pick)),
      ...(tab === "prs" ? [this.accountBar(t)] : tab === "slack" ? [this.slackBar(t, messages)] : []),
      v_flex().id(`inbox-list-${tab}`).flex_1().min_h(0).pb(12).overflow_y_scrollbar().children(rows[tab]()),
    ];
  }

  since(data, busy) { return busy ? "loading…" : data?.at ? `updated ${ago(data.at * 1000)}` : "not loaded yet"; }

  accountBar(t) {
    const list = this.accounts ?? [], now = list.find((a) => a.active);
    const row = (a) => h_flex().id(`account-${a.login}`).h(30).px(10).gap(8).items_center().rounded(8).cursor_pointer().hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => { if (a.active) { this.picking = false; cx.notify(); } else this.switchAccount(cx, a.login); })
      .child(icon("account", 15).text_color(a.active ? t.accent : t.dim))
      .child(div().flex_1().min_w(0).truncate().text_color(a.active ? t.foreground : t.muted).child(a.login))
      .when(!a.ok, (el) => el.child(this.chip(t, "login expired", t.ansi1)))
      .when(a.active, (el) => el.child(icon("check", 14).text_color(t.accent)));
    return v_flex().mx(12).mb(2).flex_none().rounded(12).bg("#ffffff0d").border(1).border_color("#ffffff1f")
      .child(h_flex().id("account").h(34).px(10).gap(8).items_center().rounded(12).cursor_pointer().hover((s) => s.bg(t.hover)).tooltip("Switch the GitHub account gh and git use")
        .on_click((_e, cx) => { this.picking = !this.picking; cx.notify(); })
        .child(this.busy.account ? svg("mods/workspace-chrome/spinner.svg").size(14).flex_none().spin(900) : icon("account", 15).text_color(t.accent))
        .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(now?.login ?? "GitHub"))
        .when(list.length > 1, (el) => el.child(this.chip(t, `${list.length} accounts`)))
        .child(svg(`mods/files/chevron-${this.picking ? "down" : "right"}.svg`).size(12).flex_none().text_color(t.dim)))
      .when(Boolean(this.picking), (el) => el.child(v_flex().p(4).border_t(1).border_color("#ffffff1f").children(list.map(row))));
  }

  // Filter chips; the funnel opens the channel and keyword choice.
  slackBar(t, messages) {
    const watch = this.slack?.watch ?? { channels: [], words: [] }, channels = this.slack?.channels ?? [];
    const filters = [["all", "All", "inbox"], ["mention", "Mentions", "mention"], ["dm", "DMs", "message"], ...(watch.words.length ? [["word", "Keywords", "filter"]] : []),
      ...[...new Set(messages.map((m) => m.channel).filter((c) => c.startsWith("#")))].map((c) => [c, c.slice(1), "channel"])];
    const on = filters.some(([id]) => id === this.only) ? this.only : "all";
    const chip = ([id, label, face]) => h_flex().id(`slack-${id}`).h(24).px(9).gap(5).flex_none().items_center().rounded_full().cursor_pointer().text_size(11.5)
      .bg(on === id ? "#ffffff2e" : "#ffffff0d").text_color(on === id ? t.foreground : t.muted).hover((s) => s.bg("#ffffff24"))
      .on_click((_e, cx) => { this.only = id; cx.notify(); }).child(icon(face, 11)).child(label);
    const toggle = (c) => {
      const picked = watch.channels.includes(c.id);
      return h_flex().id(`watch-${c.id}`).h(26).px(8).gap(7).flex_none().items_center().rounded(8).cursor_pointer().hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => this.watch(cx, picked ? watch.channels.filter((x) => x !== c.id) : [...watch.channels, c.id], null))
        .child(icon("channel", 12).text_color(picked ? t.accent : t.dim))
        .child(div().flex_1().min_w(0).truncate().text_color(picked ? t.foreground : t.muted).child(c.name.slice(1)))
        .when(picked, (el) => el.child(icon("check", 13).text_color(t.accent)));
    };
    return v_flex().mx(12).mb(2).gap(6).flex_none()
      .child(h_flex().flex_wrap().gap(5).children(filters.map(chip)))
      .when(Boolean(this.choosing), (el) => el.child(v_flex().p(8).gap(6).rounded(12).bg("#ffffff0d").border(1).border_color("#ffffff1f")
        .child(div().px(4).text_size(11.5).text_color(t.dim).child("Mentions and direct messages always show. Also show:"))
        .child(div().h(30).px(10).flex().items_center().rounded(8).bg("#00000033").border(1).border_color("#ffffff26").child(Input.new(this.words).h_full().text_size(12).text_color(t.foreground)))
        .child(div().px(4).text_size(11).text_color(t.dim).child("Press Enter to save keywords"))
        .child(v_flex().h(Math.min(channels.length, 7) * 26).child(v_flex().id("slack-channels").flex_1().min_h(0).overflow_y_scrollbar().children(channels.map(toggle))))));
  }

  slackRows(t, messages, all) {
    // A failed refresh keeps the messages that were there.
    const failed = this.slackError ? [this.empty(t, this.slackError)] : [];
    if (!this.slack?.at) return failed.length ? failed : [this.empty(t, this.busy.slack ? "Asking Slack…" : "Nothing loaded yet. Press refresh.")];
    const only = all ? "all" : this.only ?? "all";
    const list = messages.filter((m) => only === "all" || m.kind === only || m.channel === only);
    const look = { mention: [t.ansi3, "mention"], dm: [t.ansi4, "message"], word: [t.ansi5, "filter"], channel: [t.ansi6, "channel"] };
    if (!list.length) return [...failed, this.empty(t, "Nothing in the last 7 days.")];
    return failed.concat(list.map((m) => {
      const [color, face] = look[m.kind];
      return this.item(t, { id: `slack-${m.id}`, face, open: () => hub()?.page("slack", m), ref: m.channel, title: m.text.slice(0, 400), url: m.url, color, meta: ago(m.at * 1000), source: `Slack ${m.channel}, ${m.from}`,
        lead: h_flex().gap(6).items_center().child(div().min_w(0).truncate().font_semibold().text_color(t.foreground).child(m.from)) });
    }));
  }

  // A colored heading that folds its rows. `shut`: folded until the user opens it.
  group(t, id, title, color, rows, shut = false, face = null, none = null) {
    const closed = this.kept.folds[id] ?? shut;
    return [h_flex().id(`group-${id}`).mx(6).mt(8).px(8).h(28).gap(10).flex_none().items_center().rounded(8).cursor_pointer().hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => { this.kept.folds[id] = !closed; this.keep(); cx.notify(); })
      .child(face ? icon(face, 14).text_color(color) : div().size(8).flex_none().rounded_full().bg(color))
      .child(div().text_size(12).font_semibold().text_color(t.muted).child(title))
      .child(div().flex_1().text_size(11.5).text_color(t.dim).child(rows.length ? String(rows.length) : ""))
      .child(svg(`mods/files/chevron-${closed ? "right" : "down"}.svg`).size(12).flex_none().text_color(t.dim)), ...(closed ? [] : rows.length || !none ? rows : [div().pl(38).pb(4).text_size(11.5).text_color(t.dim).child(none)])];
  }

  // `open`: shows it in the app; without it the row opens the browser.
  item(t, { id, ref, title, url, color, chips = [], meta, lead, source, face, open }) {
    return h_flex().id(id).mx(6).px(8).py(7).gap(10).flex_none().items_start().rounded(10).cursor_pointer().tooltip(title)
      .hover((s) => s.bg("#ffffff17")).on_click(() => { if (open) open(); else exec("xdg-open", [url]); })
      .child(div().pt(2).flex_none().child(face ? icon(face, 14).text_color(color) : div().mt(3).size(8).rounded_full().bg(color)))
      .child(v_flex().flex_1().min_w(0).gap(3)
        .when(Boolean(lead), (el) => el.child(lead))
        .child(div().line_height(1.36).max_h(lead ? 50 : 34).overflow_hidden().text_color(lead ? t.muted : t.foreground).child(title))
        .child(h_flex().gap(6).items_center().text_size(11).text_color(t.dim).child(div().min_w(0).truncate().child(ref)).children(chips).child(div().flex_1()).when(Boolean(meta), (el) => el.child(div().flex_none().child(meta)))))
      .child(this.action(t, `${id}-go`, "delegate", "Give it to this space's leader", (cx) => this.act(cx, id, ["delegate", source ?? ref, url], "Delegated"), this.busy[id]));
  }

  prRows(t, d, staleDays, error) {
    if (!d) return [this.empty(t, error ?? "Asking GitHub…")];
    const old = (p) => Date.now() - Date.parse(p.updated) > staleDays * 86400000;
    const rows = (list, kind) => [...list].sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated)).map((p) => this.prRow(t, p, d.account, kind));
    const stale = d.mine.filter(old), fresh = d.mine.filter((p) => !old(p));
    return [
      ...(error ? [this.empty(t, error)] : []),
      ...this.group(t, "review", "Waiting for my review", t.ansi5, rows(d.review, "review"), false, "review", "None"),
      ...this.group(t, "mine", "My pull requests", t.ansi2, rows(fresh, "mine"), false, "pull-request", "None"),
      ...(stale.length ? this.group(t, "stale", `No activity for ${staleDays} days`, t.ansi3, rows(stale, "stale"), false, "stale") : []),
      ...this.group(t, "assigned", "Issues assigned to me", t.accent, d.issues.map((x) => this.issueRow(t, x, "mine")), false, "issue", "None"),
    ];
  }

  jiraRows(t, issues) {
    const failed = this.jiraError ? [this.empty(t, this.jiraError)] : [];
    if (!issues.length) return failed.length ? failed : [this.empty(t, "No open tasks loaded. Press refresh to ask Jira.")];
    const groups = new Map();
    for (const i of issues) groups.set(i.status, [...(groups.get(i.status) ?? []), i]);
    const rank = (name, list) => /review|test|qa/i.test(name) ? 1 : list[0].started ? 0 : 2;
    const color = [t.ansi3, t.ansi5, t.ansi4];
    return failed.concat([...groups].sort((a, b) => rank(...a) - rank(...b)).flatMap(([name, list]) => {
      const c = color[rank(name, list)];
      return this.group(t, `jira-${name}`, name, c, list.map((i) => this.item(t, { id: `jira-${i.key}`, ref: i.key, title: i.summary, url: i.url, color: c,
        chips: i.mine ? [this.chip(t, "mine", t.ansi2)] : [] })), rank(name, list) === 2 && groups.size > 1);
    }));
  }

  board(t) {
    const d = this.data;
    if (this.error || !d) return [this.head(t, "Board", d?.name ?? ""), this.empty(t, this.error ?? "Loading…")];
    const live = {};
    for (const x of terminals()) if (x.labels?.["crew.key"] === d.key && x.labels["crew.role"] === "worker" && x.state === "live") live[x.labels["crew.card"]] = x;
    const colors = { todo: t.ansi4, doing: t.ansi3, review: t.ansi5, blocked: t.ansi1, done: t.ansi2 };
    const tint = (color, alpha) => color.slice(0, 7) + alpha;
    const asks = shared("crew.needs") ?? [], leader = Boolean(where()?.leader);
    const total = d.cards.length, done = d.cards.filter((c) => c.status === "done").length;
    const workers = Object.keys(live).length;
    const head = h_flex().h(44).px(16).gap(10).flex_none().items_center()
      .child(div().text_size(13.5).font_semibold().text_color(t.foreground).child(d.name))
      .child(div().text_size(11.5).text_color(t.dim).child(total ? `${done} of ${total} done` : "No tasks yet"))
      .when(total > 0, (el) => el.child(h_flex().w(140).h(5).rounded_full().overflow_hidden().bg("#ffffff1a")
        .children(STATUSES.toReversed().map(([s]) => [s, d.cards.filter((c) => c.status === s).length]).filter(([, n]) => n).map(([s, n]) => div().w((140 * n) / total).h_full().flex_none().bg(colors[s]).transition("width", 500)))))
      .child(div().flex_1())
      .child(h_flex().gap(6).items_center().text_size(11.5).text_color(t.dim).child(icon("worker", 13)).child(`${workers} active ${workers === 1 ? "worker" : "workers"}`));
    const card = (c) => {
      const w = live[c.id], at = STATUSES.findIndex(([s]) => s === c.status), color = colors[c.status], note = c.notes.at(-1)?.text.split("\n")[0];
      const step = (by, label) => STATUSES[at + by] && this.action(t, `${c.id}${by}`, label, `Move to ${STATUSES[at + by][1]}`, (cx) => this.act(cx, c.id, ["move", c.id, STATUSES[at + by][0]]));
      const looks = c.branch && c.repo && c.status !== "todo" && c.status !== "done";
      return v_flex().id(`card-${c.id}`).p(10).gap(6).flex_none().rounded(12).bg("#ffffff14").border(1).border_color("#ffffff24").shadow_md()
        .hover((s) => s.bg("#ffffff21").border_color(tint(color, "99")))
        .when(Boolean(w), (el) => el.cursor_pointer().tooltip("Open this worker").on_click(() => { run("agent.focus", { terminal: w.address }); }))
        .child(h_flex().gap(6).items_center().child(this.chip(t, c.id, color)).when(w?.status === "blocked", (el) => el.child(this.chip(t, "needs you", t.ansi1)))
          .child(div().flex_1()).child(div().text_size(11).text_color(t.dim).child(ago(c.updated * 1000))))
        .child(div().text_size(12.5).line_height(1.35).max_h(51).overflow_hidden().font_medium().text_color(t.foreground).child(c.title))
        .when(Boolean(note), (el) => el.child(div().text_size(11.5).line_height(1.38).max_h(32).overflow_hidden().text_color(t.muted).child(note ?? "")))
        .child(h_flex().gap(6).items_center().text_size(11.5).text_color(t.dim)
          .when(Boolean(c.worker), (el) => el
            .child(((pic) => pic ? image(pic).size(26).flex_none() : h_flex().size(20).flex_none().items_center().justify_center().rounded_full().bg(tint(color, "2e")).child(icon("worker", 12).text_color(color)))(
              globalThis[Symbol.for("crew.hub")]?.who(w ? w.labels["crew.agent"] ?? w.program?.key ?? w.program?.name : c.agent ?? "claude", "worker", c.worker, w ? w.status : c.status === "done" || c.status === "blocked" ? c.status : "idle")))
            .child(div().min_w(0).truncate().text_color(w ? t.foreground : t.dim).child(c.worker)))
          .when(w?.status === "working", (el) => el.child(svg("mods/workspace-chrome/spinner.svg").size(11).flex_none().text_color(t.working).spin(900)))
          .child(div().flex_1())
          .when(Boolean(looks), (el) => el.child(this.action(t, `${c.id}-look`, "review", "Review what it changed", () => hub()?.open({ path: c.repo, on: null, repo: true, mode: "branch", branch: c.branch, name: `Review ${c.id}`, card: { id: c.id, root: d.root, worktree: c.worktree, worker: c.worker } }))))
          .children([step(-1, "left"), step(1, "right")].filter(Boolean)));
    };
    // Beside an open side panel the columns keep a readable width and scroll sideways.
    const want = asks.length === 0 ? [] : [v_flex().mx(12).mb(10).p(12).gap(10).flex_none().max_h(330).rounded(16).bg("#ffffff0d").border(1).border_color("#ffffff1a")
      .child(h_flex().gap(8).items_center().flex_none().child(icon("question", 15).text_color(t.ansi1)).child(div().font_semibold().text_color(t.foreground).child("Needs your decision")).child(div().text_size(11.5).text_color(t.dim).child(asks.length === 1 ? "1 question" : `${asks.length} questions, all projects`)))
      .child(div().id("asks").min_h(0).overflow_y_scrollbar().child(h_flex().flex_wrap().items_start().gap(8).children(asks.map((n) => this.decision(t, n, true)))))];
    const order = h_flex().mx(12).mb(12).gap(8).flex_none().items_center()
      .child(leader ? div().flex_1().child(this.field(t, this.order, 36))
        : h_flex().id("start-leader").flex_1().h(36).px(14).gap(8).items_center().rounded_full().cursor_pointer().bg("#ffffff17").border(1).border_color("#ffffff26").text_color(t.muted).hover((s) => s.bg("#ffffff2b")).on_click(() => run("tab.new", { space: where()?.space.id, argv: ["crew", "leader"] })).child(icon("leader", 14)).child("No leader in this space yet. Click to start one."))
      .when(Boolean(this.busy.order), (el) => el.child(svg("mods/workspace-chrome/spinner.svg").size(14).flex_none().text_color(t.dim).spin(900)));
    return [head, ...want, div().id("board-x").relative().flex_1().min_h(0).overflow_x_scrollbar().child(h_flex().absolute().top(0).left(0).size_full().min_w(5 * 150).px(12).pb(12).gap(8).items_stretch().children(STATUSES.map(([s, name]) => {
      const cards = d.cards.filter((c) => c.status === s).sort((a, b) => b.updated - a.updated).slice(0, s === "done" ? 20 : 200);
      return v_flex().flex_1().min_w(0).min_h(0).rounded(14).overflow_hidden().bg("#ffffff0d").border(1).border_color("#ffffff1a")
        .child(h_flex().px(12).h(36).gap(8).items_center().flex_none()
          .child(div().size(8).flex_none().rounded_full().bg(colors[s])).child(div().flex_1().text_size(12.5).font_semibold().text_color(t.foreground).child(name)).child(this.chip(t, String(cards.length), colors[s])))
        .child(v_flex().id(`col-${s}`).flex_1().min_h(0).px(8).pb(8).gap(8).overflow_y_scrollbar().children(cards.map(card))
          .when(!cards.length, (el) => el.child(div().py(18).text_center().text_size(11.5).text_color(t.dim).child(s === "todo" && !total ? "Give the leader a task to start." : "Empty"))));
    }))), order];
  }

  space(t) {
    const p = props() ?? {}, folder = p.folder ?? "";
    const choices = [
      ["Leader with Claude", image("icons/claude.svg").size(16), ["crew", "leader", "--with", "claude"], "Enter"],
      ["Leader with Codex", image("icons/codex.svg").size(16), ["crew", "leader", "--with", "codex"], "2"],
      ["Terminal only", svg("icons/shell.svg").size(16).text_color(t.muted), null, "3"],
    ];
    const go = (i) => { closeOverlay(p.overlay); run("space.new", { folder, ...(choices[i][2] ? { argv: choices[i][2] } : {}) }); };
    return glass(v_flex().id("space-choice").track_focus(this.handle).on_key_down((e, cx) => {
      const i = e.key === "enter" ? 0 : ["1", "2", "3"].indexOf(e.key);
      if (i >= 0) { cx.stop_propagation(); go(i); }
    }).w_full().p(10).gap(3).text_size(13)
      .child(v_flex().px(8).pt(4).pb(8).gap(2).child(div().font_semibold().text_color(t.foreground).child(folder.split("/").filter(Boolean).pop() ?? "~"))
        .child(div().truncate().text_size(11.5).text_color(t.dim).child(folder.replace(home(), "~"))))
      .children(choices.map(([name, pic, , key], i) => h_flex().id(`choice-${i}`).h(36).px(10).gap(10).items_center().rounded(10).cursor_pointer()
        .when(i === 0, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover)).on_click(() => go(i))
        .child(pic).child(div().flex_1().text_color(t.foreground).child(name)).child(div().text_size(11).text_color(t.dim).child(key)))), this);
  }
}

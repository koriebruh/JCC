// glass: a clone of Herdr's `tabs` mod 0.1.18 (Apache-2.0, see NOTICE), changed for Herdr Glass:
// no bottom border, since the bar sits in a glass card with its own border, and the
// sidebar's spacing: tab pills 8px from the card's edge with an 8px radius, 26px high like
// the panel buttons. Blocks after it in its row (a mod's own panel button) get the edge.
import { View, div, svg, image, PathBuilder, Background } from "gpui-kit";
import { h_flex, ScrollHandle } from "gpui-base";
import { spaces, panes, run, openOverlay, theme, window, shared, layout, layoutOptions, settings, terminals, exec, home, notify, setShared, checking, readTextFile } from "herdr";
import { startHub } from "./hub.js";

// glass: true when this mod's block has blocks after it in its row, such as a mod's own
// panel button; then they carry the bar's right edge and this one ends with the 3px gap.
function followed(node) {
  const kids = node?.children ?? [];
  const at = kids.findIndex(k => k.content?.mod === "crew-tabs");
  if (at >= 0) return node.type === "row" && at < kids.length - 1;
  return kids.some(followed);
}

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// crew: glass capsules over the desktop's own blur, a leader or worker mark per tab.
// A pill as one path. `w` and `h` only set its proportions: the points are percentages, so zoom keeps it exact.
function pill(w, h, builder) {
  const rx = (h / 2 / w) * 100, k = 0.4477 * rx, p = (n) => `${n}%`;
  return builder.move_to(p(rx), "0%").line_to(p(100 - rx), "0%")
    .cubic_bezier_to("100%", "50%", p(100 - k), "0%", "100%", "22.4%").cubic_bezier_to(p(100 - rx), "100%", "100%", "77.6%", p(100 - k), "100%")
    .line_to(p(rx), "100%").cubic_bezier_to("0%", "50%", p(k), "100%", "0%", "77.6%").cubic_bezier_to(p(rx), "0%", "0%", "22.4%", p(k), "0%").close().build();
}
const alpha = (n) => Math.round(Math.max(0, Math.min(1, n)) * 255).toString(16).padStart(2, "0");
const white = (n) => `#ffffff${alpha(n)}`;

// Lens-like glass: light enters at the top edge and gathers again at the bottom one.
// Tint and thickness come from the Appearance dialog's sliders.
function lens(w, h) {
  const g = shared("crew.glass") ?? {}, tint = (g.tint ?? 30) / 100, depth = (g.depth ?? 60) / 100;
  const layer = (path, from, to, inset = 0) => globalThis.window.paint_path(path, Background.linear_gradient(180, from, to)).absolute().top(inset).left(inset).right(inset).bottom(inset);
  const fill = () => pill(w, h, PathBuilder.fill()), rim = (d) => pill(w - d, h - d, PathBuilder.stroke(1));
  return [
    layer(fill(), `#15171d${alpha(0.08 + tint * 0.6)}`, `#15171d${alpha(0.16 + tint * 0.7)}`),
    layer(fill(), white(0.06 + depth * 0.26), white(0.02)),
    layer(rim(1), white(0.25 + depth * 0.7), white(0.08), 0.5),
    layer(rim(1), white(0), white(depth * 0.6), 0.5),
    layer(rim(5), white(depth * 0.2), white(0), 2.5),
  ];
}

// Same as the agents mod: drops a status glyph, keeps a leading bracket or quote.
const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").trim();

// A tab Herdr named (unnamed, or after its program) follows its agent's live
// title, as the agents list does; a name the person gave stays.
function label(tab, lead) {
  const prog = lead?.program?.name;
  const base = tab.named ? tab.name : prog ?? "Terminal";
  if (!lead?.program?.agent) return base;
  const live = clean(lead.title);
  // clean() would strip a path's leading ~ or /: test the title with only its status glyph gone.
  const path = /^[~/]|^[A-Za-z]:\\/.test((lead.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== lead.terminal && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== lead.program.key;
  return (tab.name === prog || !tab.named) && telling ? live : base;
}

export default class Tabs extends View {
  init(_p, cx) {
    this.pressed = null;
    this.scroll = ScrollHandle.new();
    try { this.panels = JSON.parse(localStorage.getItem("panels") ?? "{}"); } catch { this.panels = {}; }
    if (!this.panels || typeof this.panels !== "object" || Array.isArray(this.panels)) this.panels = {};
    this.widths = {};
    if (!checking()) {
      cx.spawn(async (cx) => { await startHub(); cx.notify(); });
      cx.timer.every(20000, (cx) => this.checkSlack(cx));
      cx.timer.every(4000, (cx) => this.checkBoard(cx));
      cx.timer.every(5000, (cx) => this.checkNeeds(cx));
    }
    this.swipe = { acc: 0, steps: 0, at: 0, last: 0 };
  }

  // How many cards of the shown project wait for a decision: the number on the Board button.
  checkBoard(cx) {
    if (!window()?.visible) return;
    cx.spawn(async (cx) => {
      let waiting = 0;
      try {
        const text = this.crewKey && await readTextFile(`${home()}/.local/share/crew/${this.crewKey}/board.json`);
        waiting = text ? JSON.parse(text).cards.filter((c) => c.status === "review").length : 0;
      } catch { /* the CLI is writing it; the next look reads it */ return; }
      if (waiting !== this.waiting) { this.waiting = waiting; cx.notify(); }
    });
  }

  // Questions from every project, and GitHub every five minutes. A new question also shows as a notification.
  checkNeeds(cx) {
    const hub = globalThis[Symbol.for("crew.hub")];
    if (!hub || !window()?.visible || this.asking) return;
    this.asking = true;
    cx.spawn(async (cx) => {
      try {
        const list = await hub.needs(), ids = list.map((n) => `${n.key}${n.id}${n.at}`);
        if (this.knownNeeds) for (const n of list.filter((_n, i) => !this.knownNeeds.has(ids[i])).slice(0, 3)) notify({ title: `${n.project}: your decision`, body: n.text.slice(0, 140), level: "warning" });
        this.knownNeeds = new Set(ids);
        if (Date.now() - (shared("crew.github")?.at ?? 0) > 300000) await hub.prs();
      } catch { /* the next look tries again */ }
      this.asking = false;
      cx.notify();
    });
  }

  // Slack is read on a timer here because the header is always on screen; the inbox may not be.
  checkSlack(cx) {
    const minutes = Number(layoutOptions().crew_slack ?? 30);
    if (!minutes || this.reading || !window()?.visible || Date.now() - Math.max((shared("crew.slack")?.at ?? 0) * 1000, this.triedSlack ?? 0) < minutes * 60000) return;
    this.reading = true;
    this.triedSlack = Date.now();
    cx.spawn(async () => {
      try {
        const r = await exec("env", ["-u", "CREW_ROLE", `${home()}/.local/bin/crew`, "slack", "--refresh"], { cwd: home(), timeout: 180000 });
        if (r.code !== 0) return;
        const d = JSON.parse(r.stdout), fresh = d.messages.filter((m) => d.fresh.includes(m.id));
        setShared("crew.slack", { at: d.at, last: Math.max(0, ...d.messages.filter((m) => m.kind !== "channel").map((m) => m.at)) });
        for (const m of fresh.slice(0, 3)) notify({ title: `Slack ${m.channel}: ${m.from}`, body: m.text.slice(0, 140), icon: "mods/crew-panel/slack.svg", level: "info", action: { name: "layout.show", args: { id: "panel" } } });
        if (fresh.length > 3) notify({ title: "Slack", body: `${fresh.length - 3} more new messages`, level: "info" });
      } catch { /* the inbox shows the error when it is opened */ } finally { this.reading = false; }
    });
  }

  // A capsule of glass. Its path needs the real width, known after the first layout.
  capsule(id) {
    const w = this.widths[id];
    return h_flex().id(`glass-${id}`).relative().h(38).flex_none().px(5).gap(3).items_center().rounded_full().shadow_lg()
      .on_size_change((size, cx) => { if (Math.abs((this.widths[id] ?? 0) - size.width) > 0.5) { this.widths[id] = size.width; cx.notify(); } })
      .when(!w, (el) => el.bg("#ffffff24")).when(Boolean(w), (el) => el.children(lens(w, 38 * (Number(settings()?.zoom) || 1))));
  }

  // One tab per wheel notch. A touchpad or smooth-scrolling mouse sends many
  // small events per gesture: a short swipe or one smoothed notch (about
  // 25 px) switches one tab, a longer swipe keeps going a tab per 60 px, at
  // most one every 100 ms so each shows.
  wheel(e) {
    if (e.delta_lines) {
      if (e.delta_lines.y) run(e.delta_lines.y > 0 ? "tab.prev" : "tab.next");
      return;
    }
    const s = this.swipe, now = Date.now();
    // Phases often arrive only as moves (a macOS touchpad included): a pause
    // or a turn starts a new gesture.
    if (e.touch_phase === "started" || now - s.at > 250 || e.delta.y * s.acc < 0) Object.assign(s, { acc: 0, steps: 0 });
    s.at = now;
    s.acc += e.delta.y;
    const need = s.steps ? 60 : 20;
    if (Math.abs(s.acc) < need || now - s.last < 100) return;
    s.acc -= Math.sign(s.acc) * need;
    s.steps++;
    s.last = now;
    run(e.delta.y > 0 ? "tab.prev" : "tab.next");
  }

  // The side panel is remembered per space: switching shows that space's choice
  // (closed if it never had one), and opening or closing it records it.
  syncPanel(space, panel, body, enabled) {
    if (!space || !panel) return;
    const now = panel.hidden ? null : body?.active ?? null;
    if (space.id !== this.space) {
      const first = this.space === undefined;
      this.space = space.id; this.pending = null;
      if (!(first && !(space.id in this.panels))) {
        const stored = this.panels[space.id] ?? null, want = enabled.includes(stored) ? stored : null;
        if (want !== now) {
          this.pending = { want, until: Date.now() + 1000 };
          if (want) { run("layout.select", { stack: "panel-body", child: want }); run("layout.show", { id: "panel" }); }
          else run("layout.hide", { id: "panel" });
          return;
        }
      }
    }
    // Until the restore lands (or something else won), the old state isn't a choice.
    if (this.pending) {
      if (this.pending.want !== now && Date.now() < this.pending.until) return;
      this.pending = null;
    }
    if (this.panels[space.id] === now) return;
    this.panels[space.id] = now;
    localStorage.setItem("panels", JSON.stringify(this.panels));
  }

  render() {
    const t = theme();
    const space = spaces().find(p => p.active);
    const shown = space?.tabs ?? [];
    const active = shown.findIndex(tab => tab.active);
    const selected = shown[active]?.id;
    if (selected !== this.selected || active !== this.selectedIndex) {
      this.selected = selected;
      this.selectedIndex = active;
      if (active >= 0) this.scroll.scroll_to_item(active);
    }
    const stop = (_e, cx) => cx.stop_propagation();
    const button = (id, label, action) => div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(8).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", stop).on_click(action).child(label);
    const labels = Object.fromEntries(terminals().map(x => [x.address, x.labels ?? {}]));
    const roleOf = (id) => panes().filter(p => p.tab === id && p.terminal).map(p => labels[p.terminal]?.["crew.role"]).find(Boolean);
    this.crewKey = panes().filter(p => p.terminal && shown.some(c => c.id === p.tab)).map(p => labels[p.terminal]).find(l => l?.["crew.role"] === "leader")?.["crew.key"] ?? null;
    const boss = panes().find(p => p.terminal && shown.some(c => c.id === p.tab) && labels[p.terminal]?.["crew.role"] === "leader")?.cwd ?? null;
    if (boss !== (shared("crew.here") ?? null)) setShared("crew.here", boss);
    const hub = globalThis[Symbol.for("crew.hub")];
    const leaders = shown.filter(c => roleOf(c.id) === "leader").length;
    const item = (c, i) => {
      const role = roleOf(c.id);
      const lead = panes().find(p => p.tab === c.id && p.program?.agent) ?? panes().find(p => p.tab === c.id);
      const program = lead?.program;
      const live = label(c, lead);
      const name = role !== "leader" ? live : leaders > 1 && live !== program?.name ? `Leader: ${live}` : "Leader";
      return h_flex().id(`tab-${c.id}`).h(28).px(11).gap(7).rounded_full().items_center().flex_none().text_size(12.8)
        // A rename or status dot on this or an earlier tab can push the active one out.
        .when(i <= active, el => el.on_size_change((_size, cx) => { this.scroll.scroll_to_item(active); cx.notify(); }))
        .border(1).border_color(c.active ? "#ffffff4d" : t.chrome).bg(c.active ? "#ffffff38" : t.chrome).text_color(c.active ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover))
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.pressed = i; if (e.click_count === 2) run("tab.rename", { id: c.id }); })
        .on_mouse_up("left", () => {
          const from = this.pressed; this.pressed = null;
          if (from !== null && from !== i) run("tab.move", { id: shown[from].id, index: space.tabs.findIndex(x => x.id === c.id) + 1 });
          else run("tab.select", { id: c.id });
        })
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "crew-context", kind: "popup", frame: "none", width: 200, props: { tab: "tab", target: { id: c.id, space: space.id } } }); })
        .when(Boolean(role), el => { const pic = hub?.who(labels[lead?.terminal]?.["crew.agent"] ?? program?.key ?? program?.name, role, lead?.name, c.status === "working" ? "idle" : c.status); return el.child(pic ? image(pic).size(22).flex_none() : svg(`mods/crew-panel/${role}.svg`).size(14).flex_none().text_color(role === "leader" ? t.ansi3 : t.accent)); })
        .when(lead?.mod === "crew-panel", el => el.child(svg("mods/crew-panel/board.svg").size(14).flex_none().text_color(t.accent)))
        .when(lead?.mod === "crew-viewer" && Boolean(hub), el => el.child(image(hub.picture(hub.target(c.id) ?? { path: name })).size(15).flex_none()))
        .when(Boolean(program?.icon) && !role, el => el.child(program.tint ? svg(program.icon).size(14).text_color(t.muted) : image(program.icon).size(14)))
        .child(div().max_w(170).truncate().when(lead?.mod === "crew-viewer" && !hub?.target(c.id)?.pin, el => el.italic()).child(c.zoomed ? `${name} Z` : name))
        .when(c.status === "working", el => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
        .when(c.status === "blocked" || c.status === "done", el => el.child(div().size(6).rounded(3).bg(t[c.status])))
        .when(c.active, el => el.child(div().id(`close-${c.id}`).text_color(t.dim).on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); run("tab.close", { id: c.id }); }).child(svg("mods/pane/close.svg").size(12))));
    };
    const root = layout(), sidebar = find(root, "sidebar"), w = window();
    // Old saved rails and a dragged-narrow sidebar can be smaller than the window buttons.
    const lightsPadding = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights
      ? Math.max(8, (root.traffic_lights[0] + 64) / settings().zoom - (sidebar?.hidden ? 0 : sidebar?.size?.px ?? 0))
      : 8;
    const panel = find(root, "panel"), body = find(root, "panel-body");
    // Herdr's welcome stores [] once its panel page is seen, even when skipped: treat that as unset.
    const picked = shared("workspace.panels");
    const enabled = [...(picked?.length ? picked : ["files", "changes"]), "git", "inbox"];
    this.syncPanel(space, panel, body, enabled);
    const go = (id) => {
      if (panel && !panel.hidden && body?.active === id) run("layout.hide", { id: "panel" });
      else { run("layout.select", { stack: "panel-body", child: id }); run("layout.show", { id: "panel" }); }
    };
    const board = panes().find(p => p.mod === "crew-panel" && shown.some(c => c.id === p.tab));
    // Opens the board's tab; a second click goes back to the tab before it.
    const openBoard = () => {
      if (!board) { this.before = selected; run("tab.new", { name: "Board", mod: "crew-panel" }); }
      else if (board.tab !== selected) { this.before = selected; run("tab.select", { id: board.tab }); }
      else if (shown.some(c => c.id === this.before)) run("tab.select", { id: this.before });
    };
    const unread = (shared("crew.slack")?.last ?? 0) > (shared("crew.slack.seen") ?? 0);
    const panelButton = (id, label, icon, action, lit) => {
      const gh = shared("crew.github")?.data, asks = id === "board" ? (shared("crew.needs") ?? []).length : id === "inbox" && gh ? gh.review.length + gh.mine.filter(hub?.stuck ?? (() => false)).length : 0;
      const on = lit ?? Boolean(!action && panel && !panel.hidden && body?.active === id);
      return h_flex().id(`panel-${id}`).h(28).px(10).gap(6).flex_none().items_center().rounded_full()
        .text_size(12.3).when(on, el => el.bg(t.selected)).text_color(on ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover).text_color(t.foreground)).on_mouse_down("left", stop)
        .on_click(action ?? (() => go(id))).child(svg(icon).size(14)).child(label)
        .when(asks > 0, el => el.child(div().min_w(16).h(16).px(4).flex().items_center().justify_center().rounded_full().bg(id === "board" ? t.ansi1 : t.accent).text_size(10.5).font_bold().text_color("#1b1d23").child(String(asks))))
        .when(id === "board" && this.waiting > 0, el => el.child(div().min_w(16).h(16).px(4).flex().items_center().justify_center().rounded_full().bg(t.ansi3.slice(0, 7) + "33").text_size(10.5).font_semibold().text_color(t.ansi3).child(String(this.waiting))))
        .when(id === "inbox" && unread, el => el.child(div().size(6).flex_none().rounded_full().bg(t.ansi3)));
    };
    const lead = panes().find(p => p.tab === selected && p.branch) ?? (panes().some(p => p.tab === selected && p.terminal) ? null : panes().find(p => p.branch && shown.some(c => c.id === p.tab)));
    return h_flex().size_full().min_w(0).pl(lightsPadding > 8 ? lightsPadding : 0).gap(6).items_center()
      .on_mouse_up("left", () => { this.pressed = null; })
      .on_scroll_wheel(e => this.wheel(e))
      .child(this.capsule("space").px(14).gap(8).max_w(280)
        .child(svg("mods/crew-chrome/folder.svg").size(14).flex_none().text_color(t.muted))
        .child(div().min_w(0).truncate().text_size(13).font_semibold().text_color(t.foreground).child(space?.name ?? "Herdr"))
        .when(Boolean(lead), el => el.child(div().min_w(0).truncate().text_size(11.8).text_color(t.dim).child(lead?.branch ?? ""))))
      .child(this.capsule("tabs").flex_1().min_w(0)
        .child(h_flex().id("tab-scroll").flex_1().min_w(0).h_full().items_center().gap(3).overflow_x_scroll().track_scroll(this.scroll)
          .on_size_change((_size, cx) => { if (active >= 0) { this.scroll.scroll_to_item(active); cx.notify(); } })
          .children(shown.map(item)))
        .child(button("tab-new", svg("mods/workspace-chrome/plus.svg").size(14), () => run("tab.new", { space: space?.id, argv: ["crew", "leader"] })).rounded_full().tooltip("New leader tab"))
        .child(button("tab-menu", svg("mods/workspace-chrome/chevron-down.svg").size(12), () => openOverlay({ mod: "crew-menu", kind: "popup", frame: "none", width: 250, height: 574 })).rounded_full().tooltip("Terminal, other agents, worktrees")))
      .child(this.capsule("panels")
        .child(panelButton("board", "Board", "mods/crew-panel/board.svg", openBoard, Boolean(board && board.tab === selected)))
        .child(panelButton("git", "Git", "mods/crew-panel/branch.svg"))
        .child(panelButton("inbox", "Inbox", "mods/crew-panel/inbox.svg"))
        .when(enabled.includes("files"), el => el.child(panelButton("files", "Files", "mods/files/file.svg")))
        .when(enabled.includes("changes"), el => el.child(panelButton("changes", "Changes", "mods/changes/changes.svg"))))
      .when(Boolean(w?.buttons), el => el.child(this.capsule("window")
        .child(button("minimize", "\u2212", () => run("window.minimize")))
        .child(button("maximize", "\u25a1", () => run("window.maximize")))
        .child(button("close-window", svg("mods/pane/close.svg").size(13), () => run("window.close")))));
  }
}

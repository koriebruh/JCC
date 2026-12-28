// The page of a pull request, an issue or a Slack message, and the bar with what can be done about it.
import { div, svg, image } from "gpui-kit";
import { v_flex, h_flex, Input } from "gpui-base";
import { exec, shared, run, terminals } from "herdr";

const icon = (name, size = 14) => svg(`mods/crew-panel/${name}.svg`).size(size).flex_none();
const spin = () => svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().spin(900);
const when = (iso) => new Date(iso).toISOString().slice(0, 16).replace("T", " ");
const GOOD = new Set(["SUCCESS", "NEUTRAL", "SKIPPED"]), WAIT = new Set(["", "QUEUED", "IN_PROGRESS", "PENDING", "WAITING", "REQUESTED", "EXPECTED"]);
const chip = (text, color) => div().flex_none().px(9).py(2).rounded_full().text_size(11.5).font_medium().bg(`${color.slice(0, 7)}2b`).text_color(color).child(text);
const card = () => v_flex().flex_none().rounded(14).bg("#ffffff0f").border(1).border_color("#ffffff1a");

export function pageView(view, t, want, cx) {
  const p = view.page, column = (...rows) => v_flex().id(`page-${want.url}`).flex_1().min_h(0).overflow_y_scrollbar()
    .child(v_flex().w_full().max_w(860).mx_auto().px(28).pt(want.kind === "pr" ? 52 : 24).pb(28).gap(14).text_size(14).line_height(1.55).text_color(t.foreground).children(rows.flat().filter(Boolean)));
  if (want.kind === "slack") {
    return column(h_flex().gap(10).items_center().child(image("mods/crew-panel/slack.svg").size(18).flex_none()).child(div().text_size(17).font_semibold().child(want.slack.channel === "DM" ? want.slack.from : want.slack.channel)),
      p.messages.map((m, i) => card().p(14).gap(5).when(p.messages.length > 1 && m.at === want.slack.at, (el) => el.border_color("#ffffff4d"))
        .child(h_flex().gap(8).items_center().child(div().font_semibold().child(m.from)).child(div().text_size(12).text_color(t.dim).child(when(m.at * 1000))))
        .child(v_flex().text_color(t.muted).children(m.text.split("\n").map((l) => div().child(l || " "))))),
      p.messages.length === 1 && !view.threaded && h_flex().child(button(view, t, "thread", "message", "Load the whole thread", (cx) => thread(view, want, cx)).tooltip("Asks Slack through a small Claude call, about 10 s")));
  }
  const state = p.state === "MERGED" ? ["Merged", t.ansi5] : p.state === "CLOSED" ? ["Closed", t.ansi1] : p.draft ? ["Draft", "#a9afb9"] : ["Open", t.ansi2];
  const failed = (p.checks ?? []).filter((c) => !GOOD.has(c.state) && !WAIT.has(c.state)), waiting = (p.checks ?? []).filter((c) => WAIT.has(c.state));
  const fact = (face, color, text, more) => h_flex().gap(10).items_center().child(icon(face, 15).text_color(color)).child(div().flex_none().child(text)).child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(t.dim).child(more ?? ""));
  const review = { APPROVED: ["passed", t.ansi2, "Approved"], CHANGES_REQUESTED: ["failed", t.ansi1, "Changes requested"], REVIEW_REQUIRED: ["review", t.ansi3, "Waiting for a review"] }[p.review];
  const words = (parts, id, none) => parts.length ? view.markdown(t, parts, id, want, cx) : [div().text_color(t.dim).child(none)];
  return column(
    v_flex().gap(8)
      .child(div().text_size(20).line_height(1.3).font_semibold().child(p.title))
      .child(h_flex().flex_wrap().gap(8).items_center().text_size(12.5).text_color(t.dim).child(chip(state[0], state[1])).child(`#${p.number}`).child(div().text_color(t.muted).child(p.author)).child(when(p.created))
        .when(p.kind === "pr", (el) => el.child(h_flex().gap(6).items_center().child(icon("branch", 12)).child(`${p.head} into ${p.base}`)).child(div().text_color(t.ansi2).child(`+${p.add}`)).child(div().text_color(t.ansi1).child(`−${p.del}`)).child(`${p.files} ${p.files === 1 ? "file" : "files"}`))
        .children(p.labels.map((l) => chip(l, t.accent)))),
    p.kind === "pr" && p.state === "OPEN" && card().p(14).gap(8)
      .child(!p.checks.length ? fact("stale", t.dim, "No checks on this pull request") : failed.length ? fact("failed", t.ansi1, `${failed.length} of ${p.checks.length} checks failed`) : waiting.length ? fact("stale", t.ansi3, `${waiting.length} checks still running`) : fact("passed", t.ansi2, `All ${p.checks.length} checks passed`))
      .children(failed.slice(0, 8).map((c, i) => h_flex().id(`check-${i}`).pl(25).gap(8).items_center().rounded(8).text_size(12.5).text_color(t.muted).when(/^https:/.test(c.url ?? ""), (el) => el.cursor_pointer().tooltip("Open the log in the browser").hover((s) => s.bg(t.hover)).on_click(() => { exec("xdg-open", [c.url]); })).child(div().min_w(0).truncate().child(c.name)).child(icon("external", 11).text_color(t.dim))))
      .when(Boolean(review), (el) => el.child(fact(...review)))
      .child(p.conflict ? fact("failed", t.ansi1, "Conflicts with the base branch") : fact("merge", t.ansi2, "No conflicts with the base branch")),
    card().px(18).py(12).child(div().w_full().children(words(view.page.parts, `body-${want.url}`, "No description."))),
    p.talk.map((c, i) => card().px(18).py(12).gap(4).child(h_flex().gap(8).items_center().text_size(12.5).child(div().font_semibold().child(c.who)).when(Boolean(c.did), (el) => el.child(div().text_color(c.did === "approved" ? t.ansi2 : t.ansi3).child(c.did))).child(div().text_color(t.dim).child(c.at ? when(c.at) : ""))).child(div().w_full().children(c.parts.length ? words(c.parts, `talk-${i}-${want.url}`) : []))));
}

function button(view, t, id, face, label, fn, look) {
  const busy = view.doing === id, strong = look === "strong", bad = look === "danger";
  return h_flex().id(`do-${id}`).h(32).px(13).gap(7).flex_none().items_center().rounded_full().cursor_pointer().text_size(12.5)
    .bg(strong ? t.accent : bad ? `${t.ansi1.slice(0, 7)}38` : "#ffffff1f").text_color(strong ? "#14171d" : bad ? t.ansi1 : t.foreground).when(strong, (el) => el.font_semibold())
    .hover((s) => s.bg(strong ? "#9dbbd6" : bad ? `${t.ansi1.slice(0, 7)}59` : "#ffffff38")).when(Boolean(view.doing) && !busy, (el) => el.opacity(0.5))
    .on_click((_e, cx) => { if (!view.doing) fn(cx); }).child(busy ? spin() : icon(face, 13)).child(label);
}

function thread(view, want, cx) {
  const m = want.slack;
  view.act(cx, "thread", ["thread", m.channel_id, m.thread ?? m.id.split("-").pop()], (_cx, said) => {
    const messages = JSON.parse(said);
    if (messages.length) { view.page = { messages }; view.threaded = true; }
  });
}

// Merge, close and finish ask for a second click within four seconds.
function sure(view, id, label, cx, fn) {
  if (view.sure === id) { view.sure = null; fn(cx); return; }
  view.sure = id;
  cx.notify();
  cx.timer.after(4000, (cx) => { if (view.sure === id) { view.sure = null; cx.notify(); } });
}

/** The bar below a page: empty for plain files. */
export function bar(view, t, want, mode) {
  const text = () => view.words.value().trim(), clear = () => view.words.set_value(""), row = [];
  const ask = (id, face, label, fn, look, warn) => button(view, t, id, face, view.sure === id ? warn ?? "Click again to confirm" : label, (cx) => sure(view, id, label, cx, fn), view.sure === id ? "danger" : look);
  if (want.kind === "slack") {
    const m = want.slack, ts = m.thread ?? m.id.split("-").pop();
    const send = (cx) => { if (text()) view.act(cx, "send", ["thread", m.channel_id, ts, `--reply=${text()}`], (cx) => { view.page = { messages: [...view.page.messages, { from: "You", at: Date.now() / 1000, text: text() }] }; clear(); }); };
    view.enter = null; // a message to other people is sent by its button, not by a stray Enter
    row.push(button(view, t, "send", "send", "Reply in Slack", send, "strong"));
    row.push(button(view, t, "give", "delegate", "Ask the leader", (cx) => leader(view, cx, `Slack message from ${m.from} in ${m.channel}: ${want.url}\n${text() || "Read the thread, then tell me what is needed and propose a reply."}`, clear)));
  } else if (want.url) {
    const p = view.about, open = p?.state === "OPEN", mine = p && p.author === shared("crew.github")?.data?.account, sha = view.seen[want.url] ?? p?.sha;
    if (!p || p.url !== want.url) return [];
    const done = () => { clear(); view.again(); }, act = (id, ...more) => (cx) => view.act(cx, id, ["act", id, want.url, ...(text() ? [`--text=${text()}`] : []), ...more], done);
    view.enter = null;
    row.push(button(view, t, "comment", "message", "Comment", (cx) => { if (text()) act("comment")(cx); }));
    if (p.kind === "pr" && open && !mine) row.push(button(view, t, "changes", "failed", "Request changes", (cx) => { if (text()) act("changes")(cx); }), button(view, t, "approve", "passed", "Approve", act("approve", "--sha", sha), "strong"));
    if (p.kind === "pr" && open && p.draft && mine) row.push(button(view, t, "ready", "passed", "Ready for review", act("ready")));
    if (p.kind === "pr" && open && !p.draft && !p.conflict) row.push(ask("merge", "merge", "Merge", act("merge", "--sha", sha), mine ? "strong" : undefined, p.checks.some((c) => !GOOD.has(c.state)) ? "Checks are not green. Merge anyway?" : undefined));
    if (p.kind === "issue" && open) row.push(ask("close", "passed", "Close issue", act("close")));
    row.push(button(view, t, "give", "delegate", p.kind === "pr" ? "Let an agent review" : "Give to the leader", (cx) => leader(view, cx, `${p.kind === "pr" ? "Pull request" : "Issue"} ${want.url}\n${text() || (p.kind === "pr" ? "Have a worker review this for correctness, security and missing tests. Report to me; post nothing." : "Work on this issue.")}`, clear)));
  } else if (want.card && ["branch", "diff"].includes(mode)) {
    const c = want.card, at = ["--cwd", c.root], shown = view.reviewed[`${c.root} ${c.id}`];
    view.enter = null;
    row.push(button(view, t, "back", "send", c.worker ? `Send to ${c.worker}` : "Send back", (cx) => { if (text()) view.act(cx, "back", ["tell", ...at, c.id, "--", text()], clear); }, "strong"));
    if (c.worktree && shown) row.push(button(view, t, "pr", "pull-request", "Open pull request", (cx) => view.act(cx, "pr", ["sync", "pr", ...at, "--card", c.id, "--branch", shown.branch, "--sha", shown.sha])));
    row.push(ask("finish", "passed", "Accept and close", (cx) => view.act(cx, "finish", ["finish", ...at, c.id])));
  } else return [];
  return [v_flex().flex_none().p(12).gap(9).border_t(1).border_color("#ffffff1a").bg("#ffffff0a")
    .child(div().h(34).px(14).flex().items_center().rounded_full().bg("#0000002e").border(1).border_color("#ffffff26").child(Input.new(view.words).h_full().text_size(13).text_color(t.foreground)))
    .child(h_flex().flex_wrap().gap(7).items_center().children(row).child(div().flex_1())
      .when(Boolean(want.url), (el) => el.child(h_flex().id("do-browser").size(30).items_center().justify_center().rounded_full().cursor_pointer().text_color(t.dim).tooltip("Open in the browser").hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(() => { exec("xdg-open", [want.url]); }).child(icon("external", 14)))))];
}

// Hands the page to the leader of the shown space.
function leader(view, cx, words, then) {
  const root = shared("crew.here");
  if (!root) { run("tab.new", { argv: ["crew", "leader"] }); return; }
  view.act(cx, "give", ["tell", "--cwd", root, "leader", "--", words], then);
}

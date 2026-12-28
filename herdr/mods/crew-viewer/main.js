// A file in the middle of the window, as a tab of its own: rendered Markdown and images, colored
// source, or its uncommitted changes. The Files and Changes panels open it through the crew hub.
import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, Input, InputState, Editor, EditorState, Scrollbar, TextView, v_virtual_list } from "gpui-base";
import { spaces, panes, props, exec, appHome, readTextFile, theme, settings, window, checking, shared, setShared, notify, run, terminals } from "herdr";
import { pageView, bar } from "./page.js";
import { typeOf, kindOf, tokens, insideComment } from "./highlight.js";

const hub = () => globalThis[Symbol.for("crew.hub")];
const LIMIT = 400000;
// The app's editor colors these well; source() draws every other language with highlight.js.
const EDITOR = new Set("go js jsx mjs cjs json yaml css java c cpp cs lua py pyi md mdx markdown sh rs rb php sql makefile txt".split(" "));
const GRAMMAR = { jsx: "js", mjs: "js", cjs: "js", pyi: "py", mdx: "md", markdown: "md" };
// The editor takes opaque colors only, and the theme's dim text is translucent.
const COMMENT = "#808793";
const colorsOf = (t) => ({ keyword: t.ansi5, string: t.ansi2, comment: COMMENT, function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6 });
const base = (path) => path.split(/[\\/]/).pop();
const extension = (path) => { const n = base(path).toLowerCase(); return n.includes(".") ? n.split(".").pop() : n; };
const isMarkdown = (path) => /\.(md|mdx|markdown)$/i.test(path);
const isPicture = (path) => /\.(png|jpe?g|gif|webp|bmp|ico|svg)$/i.test(path);
// Text draws a tab as nothing: pad each to the next 4-column stop.
const untab = (text) => text.split("\t").map((part, i, all) => (i < all.length - 1 ? part.padEnd(part.length - part.length % 4 + 4) : part)).join("");

function diffRows(lines) {
  let old = 0, next = 0;
  return lines.map((line) => {
    const at = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line);
    if (at) { old = +at[1]; next = +at[2]; return { kind: "@", text: line }; }
    const kind = line[0], text = untab(line.slice(1)) || " ";
    if (kind === "-") return { kind, number: old++, text };
    if (kind === "+") return { kind, number: next++, text };
    if (kind === " ") return { kind, old: old++, number: next++, text };
    return { kind: "", text: line };
  });
}

const keyOf = (want, mode) => JSON.stringify([want.path, want.on ?? null, mode, mode === "commit" ? want.rev : null, want.branch ?? null]);

const day = (at) => new Date(at * 1000).toISOString().slice(0, 10);

// `git diff` of many files: a heading row per file, then its lines, each with its own language.
function repoRows(text) {
  const rows = [];
  let body = text;
  if (text[0] === "\x01") {
    const [, hash, author, at, message, ...rest] = text.split("\x01");
    rows.push({ kind: "m", text: `${hash.slice(0, 12)}  ${author}  ${day(+at)}` }, ...message.trim().split("\n").map((l) => ({ kind: "m", text: untab(l) || " " })));
    body = rest.join("\x01").replace(/^\n+/, "");
  }
  for (const part of body.split(/^diff --git /m).slice(1)) {
    const lines = part.replace(/\n$/, "").split("\n").map((l) => l.length > 4000 ? l.slice(0, 4000) + " … (line cut here)" : l), first = lines.findIndex((l) => l.startsWith("@@"));
    const head = first < 0 ? lines : lines.slice(0, first), path = (mark) => head.find((l) => l.startsWith(mark))?.slice(6);
    const name = path("+++ b/") ?? path("--- a/") ?? / b\/(.*)$/.exec(lines[0])?.[1] ?? lines[0];
    const note = head.some((l) => l.startsWith("new file")) ? "new" : head.some((l) => l.startsWith("deleted")) ? "deleted" : head.some((l) => l.startsWith("Binary")) ? "binary" : head.some((l) => l.startsWith("old mode")) ? "mode changed" : "";
    const lang = kindOf(name), changed = first < 0 ? [] : diffRows(lines.slice(first)).map((r) => ({ ...r, lang }));
    rows.push({ kind: "f", name, note, add: changed.filter((r) => r.kind === "+").length, del: changed.filter((r) => r.kind === "-").length });
    for (const row of changed) rows.push(row);
  }
  if (text.length >= 4 * LIMIT) rows.unshift({ kind: "m", text: "Too many changes to show: the end is missing here." });
  return rows;
}

function historyRows(text) {
  const draw = { "*": "●", "|": "│", "/": "╱", "\\": "╲", "_": "─", "-": "─" };
  return text.replace(/\n$/, "").split("\n").filter(Boolean).map((line) => {
    const [graph, hash, subject, author, at, refs] = line.split("\x01");
    return { kind: "c", graph: [...graph].map((c) => draw[c] ?? c).join(""), hash, subject, author, when: at ? day(+at) : "", refs: refs ? refs.replace("HEAD -> ", "").split(", ").filter((r) => !/(^|\/)HEAD$/.test(r)) : [] };
  });
}

// Removed lines on the left, the lines that replace them on the right.
function pairRows(rows) {
  const out = [];
  for (let i = 0; i < rows.length;) {
    if (rows[i].kind === " ") { out.push({ kind: "2", left: { ...rows[i], number: rows[i].old }, right: rows[i] }); i++; continue; }
    if (rows[i].kind !== "-" && rows[i].kind !== "+") { out.push(rows[i++]); continue; }
    const gone = [], came = [];
    while (rows[i]?.kind === "-") gone.push(rows[i++]);
    while (rows[i]?.kind === "+") came.push(rows[i++]);
    for (let n = 0; n < Math.max(gone.length, came.length); n++) out.push({ kind: "2", left: gone[n], right: came[n] });
  }
  return out;
}

// Names people write after ``` that are not file extensions.
const NAMES = { typescript: "ts", javascript: "js", python: "py", golang: "go", rust: "rs", shell: "sh", console: "sh", ruby: "rb", kotlin: "kt", csharp: "cs", dockerfile: "sh", make: "mk" };

// Splits Markdown into text and fenced code. The app draws Markdown code in a font it does not let mods
// choose, so blocks are drawn here, and `inline code` becomes bold text with a mark behind it.
function markdownParts(source) {
  const parts = [], lines = source.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "").split(/\r?\n/);
  let text = [], fence = null;
  const flush = () => {
    const raw = text.join("\n"), marks = [];
    text = [];
    if (!raw.trim()) return;
    let out = "", at = 0;
    for (const m of raw.matchAll(/(?<![\\`])(`+)(?!`)([^\n]+?)(?<!`)\1(?!`)/g)) {
      const inner = m[2].trim().replace(/\\\|/g, "|").replace(/[\\`*_{}[\]()<>#+\-.!|~&]/g, "\\$&");
      if (!inner) continue;
      out += raw.slice(at, m.index) + "**";
      marks.push([out.length, out.length + inner.length]);
      out += inner + "**";
      at = m.index + m[0].length;
    }
    parts.push({ text: out + raw.slice(at), marks });
  };
  for (const line of lines) {
    const mark = /^(\s*)(`{3,}|~{3,})\s*([\w+-]*)/.exec(line);
    if (fence) {
      if (mark && mark[2].startsWith(fence.mark) && !mark[3]) { parts.push({ code: fence.lines, lang: fence.lang }); fence = null; }
      else fence.lines.push(untab(line.startsWith(fence.indent) ? line.slice(fence.indent.length) : line));
    } else if (mark) { flush(); fence = { mark: mark[2], indent: mark[1], lang: mark[3].toLowerCase(), lines: [] }; }
    else text.push(line);
  }
  if (fence) parts.push({ code: fence.lines, lang: fence.lang });
  flush();
  return parts;
}

export default class Viewer extends View {
  init(_props, cx) {
    this.words = InputState.new({ placeholder: "Write a comment…" });
    this.words.on("submit", (_e, cx) => this.enter?.(cx));
    this.seen = {};
    this.reviewed = {}; // card -> the branch and commit its page showed
    if (checking()) return;
    // An agent may be editing this file: follow it while the tab is on screen.
    cx.timer.every(2500, (cx) => {
      // A whole repository is more work, and history changes rarely.
      if (this.target()?.url) return; // GitHub and Slack are asked once, and again after an action
      if (this.target()?.repo && (this.mode(this.target()) === "commit" || Date.now() - (this.read ?? 0) < 10000)) return;
      const shown = spaces().some((s) => s.active && s.tabs.some((t) => t.active && t.id === this.tab));
      if (shown && window()?.visible && !this.target()?.on) this.load(cx);
    });
  }

  // A mod is not told which tab it is in. Its `id` prop finds the entry it wrote before; the first time,
  // it is the shown tab, once the app says that tab holds a viewer.
  findTab(cx) {
    const { id, path, on, mode, pin, repo, rev, branch, card, url, kind, name, sub, slack } = props() ?? {}, h = hub();
    if (this.tab || !h || !path) return;
    this.tab = h.tabOf(id);
    if (this.tab) return;
    const tab = spaces().find((s) => s.active)?.tabs.find((t) => t.active)?.id;
    if (!panes().some((p) => p.tab === tab && p.mod === "crew-viewer") || h.target(tab)) return;
    this.tab = tab;
    cx.spawn(async () => h.put(tab, { id, path, on, mode, pin, repo, rev, branch, card, url, kind, name, sub, slack }));
  }

  target() { return (this.tab && hub()?.target(this.tab)) ?? (props()?.path ? props() : null); }

  modes(want) {
    if (want.url) return want.kind === "pr" ? [["view", "Overview"], ["diff", "Changes"]] : [["view", "Overview"]];
    if (want.repo && want.branch) return [["branch", want.branch], ["diff", "Uncommitted"], ["history", "History"]];
    if (want.repo) return [["diff", "Changes"], ["history", "History"], ...(want.rev ? [["commit", want.rev]] : [])];
    return [...(isMarkdown(want.path) || isPicture(want.path) ? [["view", "Preview"]] : []), ...(isPicture(want.path) && !/\.svg$/i.test(want.path) ? [] : [["source", "Source"]]), ["diff", "Changes"]];
  }

  mode(want) { return want.mode ?? this.modes(want)[0][0]; }

  load(cx) {
    const want = this.target();
    if (!want || this.loading) return;
    const key = keyOf(want, this.mode(want)), fresh = key !== this.key;
    this.loading = true;
    this.read = Date.now();
    cx.spawn(async (cx) => {
      let text = null, error = null;
      try {
        if (want.url) text = await this.remote(want, this.mode(want));
        else if (want.repo) text = await this.repository(want, this.mode(want));
        else if (this.mode(want) === "diff") text = await this.diff(want);
        else if (isPicture(want.path) && this.mode(want) === "view") text = await this.picture(want);
        else {
          text = await readTextFile(want.path, { on: want.on });
          if (text === null) error = "This file no longer exists.";
          else if (text.includes("\0")) { text = null; error = "Binary file, nothing to show."; }
        }
      } catch (e) { error = want.repo || want.url ? String(e.message ?? e) : "This file cannot be shown (binary, too large, or unreadable)."; }
      this.loading = false;
      if (!fresh && text === this.text && error === this.error) return;
      this.key = key; this.text = text; this.error = error;
      try { this.prepare(want, fresh); } catch (e) { this.rows = null; this.error = `This cannot be shown: ${e.message ?? e}`; }
      cx.notify();
    });
  }

  // The app draws pictures from its own folder only, so the shown one is copied there. The name carries the
  // file's time, so a changed picture is drawn again.
  async picture({ path, on }) {
    if (on) throw new Error("pictures of another machine are not copied");
    const ext = extension(path), dir = `${appHome()}/mods/crew-viewer/.shown`;
    const r = await exec("sh", ["-c", `mkdir -p "$2" && find "$2" -type f -mmin +60 -delete; to="$2/$(printf %s "$1" | cksum | tr -d ' ')-$(stat -c %Y "$1").$3" && cp "$1" "$to" && touch "$to" && printf %s "\${to##*/}"`, "picture", path, dir, ext]);
    if (r.code !== 0) throw new Error(r.stderr);
    return `mods/crew-viewer/.shown/${r.stdout}`;
  }

  // A pull request, issue or Slack message. The commit the user looked at is kept: approving and merging name it.
  async remote(want, mode) {
    if (want.kind === "slack") return JSON.stringify({ messages: [want.slack] });
    const about = await hub().crew(["show", want.url], 60000);
    this.about = JSON.parse(about);
    if (mode !== "diff") return about;
    const text = await hub().crew(["show", want.url, "--diff"], 90000);
    this.seen[want.url] = this.about.sha;
    return text;
  }

  // A button of the page: runs, says what happened, reads the page again.
  act(cx, id, args, then) {
    if (this.doing) return;
    this.doing = id;
    const place = this.place, name = this.target()?.name ?? "Crew", remote = Boolean(this.target()?.url);
    cx.notify();
    cx.spawn(async (cx) => {
      try { const said = await hub().crew(args, 180000); notify({ title: name, body: id === "thread" ? "Thread loaded" : said.slice(0, 200), level: "success" });
        // The user may have opened another page meanwhile: leave that one alone, and drop the sent draft of this one.
        if (this.place === place) then?.(cx, said); else if (!["thread", "pr", "finish"].includes(id)) delete this.drafts[place];
        if (remote) hub().prs();
      }
      catch (e) { notify({ title: "It did not work", body: String(e.message ?? e), level: "warning" }); }
      this.doing = null;
      cx.notify();
    });
  }

  again() { this.key = null; }

  // Every change of a repository, its history, or one commit, as git prints it.
  async repository({ path, on, rev, branch, card }, mode) {
    if (branch && mode === "diff" && card?.worktree) path = card.worktree;
    const git = async (args, ok = [0]) => {
      const r = await exec("git", ["--no-optional-locks", "--no-replace-objects", "-c", "core.fsmonitor=false", "-c", "log.showSignature=false", "-c", "core.quotePath=false", ...args], { cwd: path, on });
      if (!ok.includes(r.code)) throw new Error(r.stderr.trim());
      return r.stdout;
    };
    const plain = ["--no-ext-diff", "--no-textconv", "--no-color", "--no-renames", "--ignore-submodules=none"];
    if (mode === "history") return git(["log", "--graph", "--all", "--date-order", "-n", "400", "--no-color", "--format=%x01%h%x01%s%x01%an%x01%ct%x01%D"]);
    if (mode === "commit") return git(["show", ...plain, "-m", "--first-parent", "--format=%x01%H%x01%an%x01%ct%x01%B%x01", rev]);
    if (mode === "branch") {
      // Against the default branch, from where the two parted: what a pull request would show.
      const refs = (await git(["for-each-ref", "--format=%(refname:short)", "refs/remotes/origin/HEAD", "refs/heads/main", "refs/heads/master"])).split("\n").filter(Boolean);
      const head = refs.some((r) => r.startsWith("origin")) ? (await git(["rev-parse", "--abbrev-ref", "origin/HEAD"])).trim() : null;
      const from = (head && head !== `origin/${branch}` ? head : null) ?? refs.find((r) => !r.startsWith("origin") && r !== branch);
      if (!from) throw new Error("There is no main branch to compare with.");
      const sha = (await git(["rev-parse", "--verify", `refs/heads/${branch}^{commit}`])).trim();
      const base = from === head ? `refs/remotes/${from}` : `refs/heads/${from}`, text = await git(["diff", ...plain, `${base}...${sha}`]);
      const log = await git(["log", "--no-color", "--format=%h %an: %B", `${base}..${sha}`]), count = (await git(["rev-list", "--count", `${base}..${sha}`])).trim(), at = (await git(["show", "-s", "--format=%ct", sha])).trim();
      // Only a page that shows everything counts as reviewed.
      if (card && text.length < 4 * LIMIT - log.length - 200) this.reviewed[`${card.root} ${card.id}`] = { branch, sha };
      else if (card) delete this.reviewed[`${card.root} ${card.id}`];
      return `\x01${sha}\x01${count} commit${count === "1" ? "" : "s"}\x01${at}\x01${log.replaceAll("\x01", "").replace(/\n{2,}/g, "\n")}\x01${text}`;
    }
    const hasHead = (await exec("git", ["rev-parse", "--verify", "-q", "HEAD"], { cwd: path, on })).code === 0;
    const parts = [await git(["diff", ...(hasHead ? ["HEAD"] : ["--cached"]), ...plain])];
    const fresh = (await git(["ls-files", "--others", "--exclude-standard", "-z"])).split("\0").filter(Boolean);
    // New files until there is more than the tab shows; each one costs a git call.
    let size = parts[0].length, read = 0;
    for (; read < Math.min(fresh.length, 60) && size < 4 * LIMIT; read++) {
      const part = await git(["diff", "--no-index", ...plain, "--", "/dev/null", fresh[read]], [0, 1]);
      parts.push(part.length > LIMIT / 4 ? part.slice(0, LIMIT / 4) + "\n… (file truncated)\n" : part);
      size += Math.min(part.length, LIMIT / 4);
    }
    if (read < fresh.length) parts.push(`diff --git a/… b/… and ${fresh.length - read} more new files\n`);
    return parts.join("");
  }

  async diff({ path, on }) {
    const cwd = path.slice(0, path.length - base(path).length) || "/";
    const git = (...args) => exec("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", ...args], { cwd, on });
    const known = (await git("ls-files", "--error-unmatch", "--", base(path))).code === 0;
    if (known) {
      const r = await git("diff", "HEAD", "--no-ext-diff", "--no-textconv", "--no-color", "--", base(path));
      if (r.code === 0) {
        const lines = r.stdout.replace(/\n$/, "").split("\n"), first = lines.findIndex((l) => l.startsWith("@@"));
        return first < 0 ? "" : lines.slice(first).join("\n");
      }
    } else if ((await git("rev-parse", "--git-dir")).code !== 0) return "";
    const text = (await readTextFile(path, { on })) ?? "";
    if (text.includes("\0")) return "";
    const lines = text.replace(/\n$/, "").split("\n");
    return [`@@ -0,0 +1,${lines.length} @@ new file`, ...lines.map((l) => `+${l}`)].join("\n");
  }

  // Lines for the virtual list, or an editor for the languages it colors well.
  prepare(want, fresh) {
    const mode = this.mode(want), t = theme();
    this.rows = null;
    if (fresh || mode === "view") { this.code?.release(); this.code = null; }
    if (want.url && mode === "view") { this.parts = []; this.page = this.text === null ? null : this.pageOf(JSON.parse(this.text)); return; }
    this.parts = mode === "view" && this.text !== null && !isPicture(want.path) ? markdownParts(this.text) : [];
    if (this.text === null || mode === "view") return;
    if (want.repo || want.url) {
      this.rows = mode === "history" ? historyRows(this.text) : repoRows(this.text.length > 4 * LIMIT ? this.text.slice(0, 4 * LIMIT) + "\n… (cut here: too many changes to show)" : this.text);
      this.longest = this.rows.reduce((n, r) => Math.max(n, r.text?.length ?? 0), 0);
      return;
    }
    const type = typeOf(want.path, this.text);
    this.lang = kindOf(want.path, mode === "diff" ? "" : this.text);
    const cut = this.text.length > LIMIT ? this.text.slice(0, LIMIT) + "\n… (file truncated)" : this.text;
    if (mode === "diff") this.rows = this.text ? diffRows(cut.split("\n").map((l) => l.slice(0, 4000))) : [];
    else if (!EDITOR.has(type)) {
      const lines = cut.replace(/\n$/, "").split(/\r?\n/).map((l) => untab(l.slice(0, 4000))), inside = insideComment(lines, this.lang);
      this.rows = lines.map((text, i) => ({ kind: " ", number: i + 1, text, comment: inside[i] }));
    } else if (this.code) this.code.set_value(cut);
    else this.code = EditorState.new({ language: GRAMMAR[type] ?? type, readonly: true, value: cut, syntax: colorsOf(t) });
    if (this.rows) this.longest = this.rows.reduce((n, r) => Math.max(n, r.text.length), 0);
  }

  pageOf(p) {
    const md = (text) => markdownParts((text ?? "").replace(/<!--[\s\S]*?-->/g, "").replace(/<\/?(details|summary|br|p|div|sub|sup|b|i)\b[^>]*>/g, "\n"));
    return { ...p, parts: md(p.body), talk: (p.talk ?? []).map((c) => ({ ...c, parts: md(c.text) })) };
  }

  // Markdown drawn as elements: code blocks here, the rest by the app.
  markdown(t, parts, id, want, cx) {
    return parts.map((part, i) => part.code !== undefined ? this.block(t, part, `${id}-${i}`)
      : part.marks.reduce((el, [from, to]) => el.highlight_range(from, to, "#ffffff1c"), TextView.markdown(`${id}-${i}`, part.text).selectable(true).on_link_click((url, cx) => want.url ? (/^https?:/i.test(url) && cx.open_url(url)) : this.follow(url, want, cx))));
  }

  // A fenced block of a Markdown file.
  block(t, { code, lang }, id) {
    const colors = colorsOf(t), kind = lang ? kindOf(`x.${NAMES[lang] ?? lang}`) : null, inside = insideComment(code, kind);
    return div().h(code.length * 21 + 24).flex_none().my(8).child(div().id(id).size_full().rounded(10).bg("#0000003d").border(1).border_color("#ffffff1f").overflow_x_scrollbar()
      .child(v_flex().px(14).py(10).font_family(settings().font_family ?? "monospace").text_size(13.5)
        .children(code.map((line, i) => h_flex().h(21).flex_none().children((inside[i] ? [[line, "comment"]] : tokens(line || " ", kind)).map(([text, role]) => div().flex_none().whitespace_nowrap().when(Boolean(role), (e) => e.text_color(colors[role])).child(text)))))));
  }

  // Before and after side by side, for every kind of diff.
  splits(want) { return ["diff", "commit", "branch"].includes(this.mode(want)) && shared("crew.unified") !== true; }

  // The line of a history: the graph, then the commit. A click opens the commit's changes.
  commit(t, want, height, row) {
    const line = [t.ansi4, t.ansi2, t.ansi5, t.ansi3, t.ansi6, t.ansi1];
    const graph = h_flex().flex_none().children([...row.graph].map((c, i) => div().flex_none().text_color(c === "●" ? t.foreground : line[(i >> 1) % line.length]).child(c)));
    if (!row.hash) return h_flex().w_full().h(height).px(16).child(graph);
    return h_flex().id(`commit-${row.hash}`).w_full().h(height).flex_none().px(16).gap(10).items_center().cursor_pointer().hover((s) => s.bg(t.hover))
      .child(graph).child(div().flex_none().text_color(t.ansi3).child(row.hash))
      .children(row.refs.map((r) => div().flex_none().px(7).rounded_full().text_size(11).bg((r.startsWith("tag: ") ? t.ansi3 : r.includes("/") ? t.ansi5 : t.ansi2).slice(0, 7) + "2e").text_color(r.startsWith("tag: ") ? t.ansi3 : r.includes("/") ? t.ansi5 : t.ansi2).child(r.replace("tag: ", ""))))
      .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(row.subject))
      .child(div().flex_none().text_size(12).text_color(t.dim).child(row.author)).child(div().w(92).flex_none().text_right().text_size(12).text_color(t.dim).child(row.when));
  }

  source(t, id, want) {
    const { font_size: size, font_family } = settings(), height = Math.ceil(size * 1.6), char = size * 0.64, colors = colorsOf(t);
    const two = this.splits(want), rows = two ? (this.pairs?.from === this.rows ? this.pairs.rows : (this.pairs = { from: this.rows, rows: pairRows(this.rows) }).rows) : this.rows;
    const list = `${id}-${two}`;
    const gutter = Math.ceil(String(this.rows.reduce((n, r) => Math.max(n, r.number ?? 0), 0)).length * char) + 18;
    const words = (text, comment, lang) => (comment ? [[text, "comment"]] : tokens(text, lang)).map(([part, role]) => div().flex_none().whitespace_nowrap().when(Boolean(role), (e) => e.text_color(colors[role])).child(part));
    const fileRow = (r) => h_flex().id(`file-${r.name}`).w_full().h(height).flex_none().px(14).gap(8).items_center().bg("#ffffff1f").cursor_pointer().hover((s) => s.bg("#ffffff2e"))
      .child(image(hub().file(base(r.name))).size(15).flex_none()).child(div().font_semibold().text_color(t.foreground).child(r.name))
      .child(div().text_size(12).text_color(t.ansi2).child(`+${r.add}`)).child(div().text_size(12).text_color(t.ansi1).child(`−${r.del}`)).when(Boolean(r.note), (e) => e.child(div().text_size(12).text_color(t.dim).child(r.note)));
    const half = (r, color, edge) => h_flex().flex_1().min_w(0).h_full().gap(12).overflow_hidden().when(edge, (e) => e.border_l(1).border_color("#ffffff1f"))
      .when(!r, (e) => e.bg("#0000001f")).when(Boolean(r) && r.kind !== " ", (e) => e.bg(color.slice(0, 7) + "1f"))
      .when(Boolean(r), (e) => e.child(div().w(gutter).flex_none().text_right().text_color(t.dim).child(String(r.number ?? ""))).child(h_flex().flex_1().min_w(0).overflow_hidden().children(words(r.text, false, r.lang ?? this.lang))));
    const line = (r) => r.kind === "f" ? fileRow(r) : r.kind === "c" ? this.commit(t, want, height, r)
      : r.kind === "m" ? h_flex().w_full().h(height).px(16).text_color(t.muted).child(r.text)
      : r.kind === "2" ? h_flex().w_full().h(height).flex_none().child(half(r.left, t.ansi1)).child(half(r.right, t.ansi2, true)) : one(r);
    const one = ({ kind, number, text, comment, lang }) => kind === "@"
      ? div().w_full().h(height).flex_none().px(16).truncate().bg("#ffffff0f").text_color(t.dim).child(text)
      : h_flex().w_full().h(height).flex_none().gap(14).when(kind === "+", (e) => e.bg(t.ansi2.slice(0, 7) + "1f")).when(kind === "-", (e) => e.bg(t.ansi1.slice(0, 7) + "1f"))
        .child(div().w(gutter).flex_none().text_right().text_color(t.dim).child(number === undefined ? "" : String(number)))
        .child(h_flex().flex_none().children(words(text, comment, lang ?? this.lang)));
    // Diffs and histories start below the buttons, whose corner their rows reach into.
    return div().flex_1().min_h(0).relative().mt(this.mode(want) === "source" ? 0 : 42).font_family(font_family ?? "monospace").text_size(size)
      .child(div().id("source-x").size_full().overflow_x_scrollbar()
        .child(div().w_full().min_w(two || rows[0]?.kind === "c" ? 200 : Math.max(200, this.longest * char + gutter + 40)).h_full()
          .child(v_virtual_list(list, rows.length, height, (i) => String(i), (range) => rows.slice(range.start, range.end).map(line))
            // Rows of a virtual list cannot take clicks themselves: a commit opens its changes, a file heading the file.
            .on_item_click((i) => {
              const r = rows[+i];
              if (r?.hash) hub()?.put(this.tab, { ...want, mode: "commit", rev: r.hash });
              else if (r?.kind === "f" && !want.url && !want.branch) hub()?.open({ path: `${want.path}/${r.name}`, on: want.on ?? null, mode: "diff" });
            }).size_full())))
      .child(Scrollbar.vertical(list).viewport_from_layout().absolute().inset_0());
  }

  // Markdown links: web addresses go to the browser, files open here.
  follow(url, want, cx) {
    if (/^(https?|mailto):/i.test(url)) return cx.open_url(url);
    const clean = decodeURIComponent(url.replace(/^file:\/\//, "").split("#")[0]);
    if (!clean) return;
    const parts = (clean.startsWith("/") ? clean : `${want.path.slice(0, -base(want.path).length)}${clean}`).split("/"), out = [];
    for (const p of parts) if (p === "..") out.pop(); else if (p !== "." && (p || !out.length)) out.push(p);
    hub()?.open({ path: out.join("/"), on: want.on ?? null });
  }

  render(cx) {
    this.findTab(cx);
    const t = theme(), want = this.target();
    if (!want) return div().p(16).text_color(t.dim).child("No file");
    const mode = this.mode(want), key = keyOf(want, mode), id = `view-${key}`, place = `${want.path}|${want.branch ?? ""}|${want.card?.id ?? ""}`;
    // One tab shows many pages in turn: a draft, a thread or a half confirmed click stays with its own page.
    if (place !== this.place) {
      this.drafts ??= {};
      if (this.place) this.drafts[this.place] = this.words.value();
      this.place = place; this.threaded = false; this.sure = null; this.about = null;
      this.words.set_value(this.drafts[place] ?? "");
    }
    if (key !== this.key) this.load(cx);
    const ready = key === this.key;
    const note = (text) => div().flex_1().flex().items_center().justify_center().text_size(13).text_color(t.dim).child(text);
    const picker = h_flex().absolute().top(8).right(18).p(3).gap(2).rounded_full().bg("#2a2e36f2").border(1).border_color("#ffffff30").shadow_md()
      .children(this.modes(want).map(([m, name]) => div().id(`mode-${m}`).px(10).h(22).flex().items_center().rounded_full().cursor_pointer().text_size(11.5)
        .bg(m === mode ? "#ffffff2e" : "#ffffff00").text_color(m === mode ? t.foreground : t.muted).hover((s) => s.text_color(t.foreground))
        .on_click(() => hub()?.put(this.tab, { ...want, mode: m })).child(name)))
      .when(["diff", "commit", "branch"].includes(mode), (el) => el.child(div().id("split").size(22).flex().items_center().justify_center().rounded_full().cursor_pointer().text_color(t.muted)
        .hover((s) => s.bg("#ffffff24").text_color(t.foreground)).tooltip(this.splits(want) ? "One column" : "Before and after side by side").on_click((_e, cx) => { setShared("crew.unified", this.splits(want)); cx.notify(); })
        .child(svg(`mods/crew-viewer/${this.splits(want) ? "unified" : "split"}.svg`).size(13))))
      .when(typeof this.text === "string" && !(mode === "view" && isPicture(want.path)), (el) => el.child(div().id("copy").size(22).flex().items_center().justify_center().rounded_full().cursor_pointer().text_color(this.copied === key ? t.ansi2 : t.muted)
        .hover((s) => s.bg("#ffffff24").text_color(t.foreground)).tooltip("Copy all").on_click((_e, cx) => { cx.write_to_clipboard(this.text); this.copied = key; cx.notify(); cx.timer.after(1500, (cx) => { this.copied = null; cx.notify(); }); })
        .child(svg(`mods/crew-viewer/${this.copied === key ? "check" : "copy"}.svg`).size(13))));
    const body = () => {
      if (!ready) return note("Loading…");
      if (this.error) return note(this.error);
      if (mode === "branch" && !this.rows?.length) return note("This branch has no commits of its own yet. See Uncommitted.");
      if (want.url && mode === "view") return this.page ? pageView(this, t, want, cx) : note("Nothing to show.");
      if (mode === "diff" && !this.rows?.length) return note(want.repo ? "No uncommitted changes in this repository." : "No uncommitted changes in this file.");
      if (mode === "view" && isPicture(want.path)) return div().flex_1().min_h(0).p(24).flex().items_center().justify_center().child(image(this.text).max_w_full().max_h_full());
      if (mode === "view") return v_flex().id(id).flex_1().min_h(0).overflow_y_scrollbar()
        .child(div().w_full().max_w(860).mx_auto().px(32).pt(20).pb(40).text_size(14.5).line_height(1.6).text_color(t.foreground)
          .children(this.markdown(t, this.parts, id, want, cx)));
      if (this.rows) return this.source(t, id, want);
      return this.code ? Editor.new(this.code).font_family(settings().font_family).text_size(settings().font_size).flex_1().min_h(0) : note("");
    };
    return v_flex().id("viewer").relative().size_full().min_h(0).overflow_hidden().text_color(t.foreground).child(body()).children(ready ? bar(this, t, want, mode) : []).when(this.modes(want).length > 1 || !want.url, (el) => el.child(picker));
  }
}

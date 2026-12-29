// The bar under the terminals: agents and branch on the left, this computer and the AI plans on the right.
// A click on the meters opens the details. Numbers come from /proc, stats.sh and `crew usage`
// (the transcripts of Claude Code and Codex); a hidden window reads nothing.
import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { spaces, agents, focused, theme, run, window, keys, exec, home, appHome, props, readTextFile, openOverlay, shared, setShared, checking } from "herdr";

// The surface shared by the crew popups, from crew-tabs/hub.js; they open with frame "none".
const glass = (el, view) => (globalThis[Symbol.for("crew.hub")]?.glass ?? ((x) => x.bg(theme().popover)))(el, view);

const pct = (n) => `${Math.round(n)}%`;
const gb = (kb) => `${(kb / 1048576).toFixed(kb < 10485760 ? 1 : 0)}G`;
const short = (n) => n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n);
const spent = (u) => u ? u.input + u.cache_write + u.output : 0;
const until = (at) => { const m = Math.max(0, Math.round((at * 1000 - Date.now()) / 60000)); return m < 60 ? `${m}m` : m < 2880 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${Math.floor(m / 1440)}d`; };

export default class Status extends View {
  init(_props, cx) {
    if (checking() || props()?.details) return;
    this.width = Infinity;
    this.tick = 0;
    this.poll(cx);
    cx.timer.every(4000, (cx) => { if (window()?.visible) this.poll(cx); });
  }

  // The popup reads the same numbers through shared("crew.stats").
  poll(cx) {
    if (this.reading) return;
    this.reading = true;
    const n = this.tick++;
    cx.spawn(async (cx) => {
      const s = { ...(shared("crew.stats") ?? {}) }, read = (path) => readTextFile(path).catch(() => null);
      try {
        const [stat, mem, load] = await Promise.all([read("/proc/stat"), read("/proc/meminfo"), read("/proc/loadavg")]);
        if (stat) {
          const t = stat.split("\n")[0].trim().split(/\s+/).slice(1, 9).map(Number), idle = t[3] + t[4], all = t.reduce((a, b) => a + b, 0);
          if (this.before && all > this.before.all) s.cpu = 100 * (1 - (idle - this.before.idle) / (all - this.before.all));
          this.before = { idle, all };
        }
        if (mem) {
          const of = (k) => Number(new RegExp(`${k}:\\s+(\\d+)`).exec(mem)?.[1] ?? 0);
          s.mem = { total: of("MemTotal"), free: of("MemAvailable"), swap: of("SwapTotal") - of("SwapFree") };
        }
        if (load) s.load = load.split(" ").slice(0, 3).join("  ");
        // Written by Claude Code's status line, one file per terminal.
        const at = focused()?.terminal;
        const facts = at && !at.includes("/") ? JSON.parse((await read(`${home()}/.local/share/crew/status/${at}.json`)) ?? "null") : null;
        s.context = facts?.context_window?.used_percentage != null ? { used: facts.context_window.used_percentage, model: facts.model?.display_name ?? "" } : null;
        if (n % 4 === 0) {
          const r = await exec("sh", [`${appHome()}/mods/crew-status/stats.sh`], { timeout: 8000 });
          const got = Object.fromEntries(r.stdout.trim().split("\n").map((l) => { const [k, ...v] = l.split(" "); return [k, v]; }));
          s.temp = got.temp ? got.temp[0] / 1000 : null;
          s.battery = got.bat ? { level: Number(got.bat[0]), charging: got.bat[1] !== "Discharging" } : null;
          s.gpu = !got.gpu ? null : got.gpu[0] === "asleep" ? "asleep" : { use: +got.gpu[0], used: +got.gpu[1], total: +got.gpu[2], temp: +got.gpu[3] };
          s.disk = got.disk ? { total: +got.disk[0], free: +got.disk[1] } : null;
          if (!stat && got.cpu) s.cpu = +got.cpu[0];
          if (!mem && got.mem) s.mem = { total: +got.mem[0], free: +got.mem[1], swap: +got.mem[2] };
        }
        if (n % 15 === 0) {
          const r = await exec(`${home()}/.local/bin/crew`, ["usage"], { cwd: home(), timeout: 60000 });
          if (r.code === 0) s.usage = JSON.parse(r.stdout);
        }
      } catch { /* the next round tries again; old numbers stay */ }
      this.reading = false;
      setShared("crew.stats", s);
      cx.notify();
    });
  }

  heat(t, n) { return n >= 85 ? t.ansi1 : n >= 60 ? t.ansi3 : t.ansi2; }

  bar(t, n, width) {
    return div().w(width).h(5).flex_none().rounded_full().overflow_hidden().bg("#ffffff24")
      .child(div().h_full().w(Math.max(2, (width * Math.min(100, n)) / 100)).rounded_full().bg(this.heat(t, n)).transition("width", 600));
  }

  // The palette key as bound; without one the hint still names the button.
  hint() {
    const b = keys().find((k) => k.section === "global" && k.action === "app.palette");
    const name = { ctrl: "Ctrl", shift: "Shift", alt: "Alt", cmd: "Super" };
    return b ? `${b.keys.split("-").map((p) => name[p] ?? p.toUpperCase()).join("+")}  commands` : "commands";
  }

  details(t) {
    const s = shared("crew.stats") ?? {}, u = s.usage ?? {};
    const title = (text, logo) => h_flex().pt(10).pb(4).gap(7).items_center().text_size(12).font_semibold().text_color(t.foreground).when(Boolean(logo), (el) => el.child(image(logo).size(14))).child(text);
    const row = (name, n, value) => h_flex().h(24).gap(10).items_center().text_size(12).child(div().w(76).flex_none().text_color(t.muted).child(name))
      .when(n != null, (el) => el.child(this.bar(t, n, 80))).child(div().flex_1().min_w(0).truncate().text_right().text_color(t.foreground).child(value));
    const plan = (list) => (list ?? []).map((l) => row(l.minutes === 300 ? "5 hours" : l.minutes === 10080 ? "Week" : `${l.minutes} min`, l.used, `${pct(l.used)}${l.resets && l.used ? `, resets in ${until(l.resets)}` : ""}`));
    const tokens = (x) => x ? [row("Today", null, `${short(spent(x))} tokens`), row("", null, `${short(x.output)} written, ${short(x.cache_read)} from cache`)] : [];
    return glass(v_flex().w_full().px(16).pt(4).pb(14)
      .child(title("This computer"))
      .when(s.cpu != null, (el) => el.child(row("CPU", s.cpu, `${pct(s.cpu)}${s.temp ? `, ${Math.round(s.temp)}°C` : ""}`)))
      .when(Boolean(s.load), (el) => el.child(row("Load", null, s.load)))
      .when(Boolean(s.mem), (el) => el.child(row("Memory", 100 * (1 - s.mem.free / s.mem.total), `${gb(s.mem.total - s.mem.free)} of ${gb(s.mem.total)}`)).child(row("Swap", null, gb(s.mem.swap))))
      .when(s.gpu === "asleep", (el) => el.child(row("GPU", null, "asleep")))
      .when(Boolean(s.gpu?.total), (el) => el.child(row("GPU", s.gpu.use, `${pct(s.gpu.use)}, ${Math.round(s.gpu.temp)}°C`)).child(row("GPU memory", (100 * s.gpu.used) / s.gpu.total, `${gb(s.gpu.used * 1024)} of ${gb(s.gpu.total * 1024)}`)))
      .when(Boolean(s.disk), (el) => el.child(row("Disk", 100 * (1 - s.disk.free / s.disk.total), `${gb(s.disk.free)} free`)))
      .when(Boolean(s.battery), (el) => el.child(row("Battery", null, `${s.battery.level}%${s.battery.charging ? ", plugged in" : ""}`)))
      .child(title("Claude Code", "icons/claude.svg")).children(plan(u.claude_limits)).children(tokens(u.claude))
      .child(title("Codex", "icons/codex.svg")).children(plan(u.codex_limits)).children(tokens(u.codex)), this);
  }

  render() {
    const t = theme();
    if (props()?.details) return this.details(t);
    const s = shared("crew.stats") ?? {}, u = s.usage ?? {}, wide = this.width ?? Infinity;
    const space = spaces().find((x) => x.active), list = agents();
    const count = (status) => list.filter((a) => a.status === status).length, busy = count("working"), needs = count("blocked");
    const label = (icon, text) => h_flex().gap(6).flex_none().items_center().child(svg(icon).size(13).flex_none()).child(text);
    const meter = (icon, name, n, text) => h_flex().id(`m-${icon}`).gap(6).flex_none().items_center().tooltip(name).child(svg(`mods/crew-status/${icon}.svg`).size(13).flex_none().text_color(this.heat(t, n))).child(div().text_color(t.foreground).child(text ?? pct(n)));
    const plan = (id, limits) => !limits?.length ? [] : [h_flex().id(`plan-${id}`).gap(7).flex_none().items_center()
      .tooltip(`${id === "claude" ? "Claude" : "Codex"} plan used: ${limits.map((l) => `${pct(l.used)} of ${l.minutes === 300 ? "5 hours" : "the week"}`).join(", ")}`)
      .child(image(`icons/${id}.svg`).size(13).flex_none())
      .children(limits.map((l) => h_flex().gap(5).items_center().child(div().text_color(t.dim).child(l.minutes === 300 ? "5h" : "wk")).child(this.bar(t, l.used, 34)).child(div().text_color(t.foreground).child(pct(l.used)))))];
    const today = spent(u.claude) + spent(u.codex), rule = () => div().w(1).h(12).flex_none().bg("#ffffff2e");
    return h_flex().size_full().px(16).gap(16).items_center().text_size(11.8).text_color(t.muted).overflow_hidden()
      .on_size_change((size, cx) => { if (Math.abs(size.width - this.width) > 1 || this.width === Infinity) { this.width = size.width; cx.notify(); } })
      .child(label(`mods/workspace-chrome/${space?.machine ? "server" : "monitor"}.svg`, space?.machine ?? "This computer"))
      .when(Boolean(space?.branch) && wide > 900, (el) => el.child(label("mods/workspace-chrome/branch.svg", space.branch)))
      .child(h_flex().gap(6).flex_none().items_center().child(div().size(6).rounded(3).bg(needs ? t.blocked : busy ? t.working : t.dim))
        .child(busy ? `${busy} of ${list.length} working` : `${list.length} ${list.length === 1 ? "agent" : "agents"}`)
        .when(needs > 0, (el) => el.child(div().text_color(t.blocked).child(`· ${needs} ${needs === 1 ? "needs" : "need"} you`))))
      .child(div().flex_1())
      .child(h_flex().id("meters").h(22).px(10).gap(14).flex_none().items_center().rounded_full().cursor_pointer().hover((x) => x.bg(t.hover))
        .on_click(() => openOverlay({ mod: "crew-status", kind: "popup", frame: "none", width: 340, props: { details: true } }))
        .when(Boolean(s.context), (el) => el.child(meter("brain", `Context used by the shown agent (${s.context.model})`, s.context.used, `ctx ${pct(s.context.used)}`)).child(rule()))
        .children(wide > 700 ? plan("claude", u.claude_limits) : [])
        .children(wide > 1150 ? plan("codex", u.codex_limits) : [])
        .when(today > 0 && wide > 1000, (el) => el.child(h_flex().id("m-tokens").gap(6).flex_none().items_center().tooltip("Tokens today: sent, cached and written. Reads from cache are not counted.")
          .child(svg("mods/crew-status/coins.svg").size(13).flex_none().text_color(t.ansi5)).child(div().text_color(t.foreground).child(short(today)))))
        .when(wide > 700, (el) => el.child(rule()))
        .when(s.cpu != null, (el) => el.child(meter("cpu", "Processor", s.cpu)))
        .when(Boolean(s.mem), (el) => el.child(meter("memory-stick", "Memory", 100 * (1 - s.mem.free / s.mem.total), `${gb(s.mem.total - s.mem.free)}/${gb(s.mem.total)}`)))
        .when(Boolean(s.gpu?.total) && wide > 1000, (el) => el.child(meter("gpu", "Graphics card", s.gpu.use)))
        .when(Boolean(s.disk) && wide > 1250, (el) => el.child(meter("hard-drive", "Free disk space", 100 * (1 - s.disk.free / s.disk.total), gb(s.disk.free))))
        .when(Boolean(s.battery) && wide > 1250, (el) => el.child(meter(s.battery.charging ? "battery-charging" : "battery-medium", "Battery", 100 - s.battery.level, `${s.battery.level}%`))))
      .when(wide > 1350, (el) => el.child(div().id("palette").flex_none().text_color(t.dim).cursor_pointer().hover((x) => x.text_color(t.foreground)).on_click(() => run("mod.open", { name: "crew-palette" })).child(this.hint())));
  }
}

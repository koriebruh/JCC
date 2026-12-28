// Appearance dialog of the crew layout, from Herdr Glass's own (herdr-glass-bg).
// - Glass: presets, and sliders for tint, thickness and roundness. The header reads them from
//   shared("crew.glass"); the cards and terminal frames are nodes of the layout file.
// - Background: Desktop (what is behind the window, blurred by the compositor), or a picture from
//   ~/.config/herdr-app/backgrounds/. If the picture in use is gone, Desktop comes back.
import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex, Slider, SliderState, SliderTrack, SliderIndicator, SliderThumb } from "gpui-base";
import { props, closeOverlay, theme, exec, appHome, shared, setShared, readTextFile, writeTextFile, checking } from "herdr";

// The surface shared by the crew popups, from crew-tabs/hub.js; they open with frame "none".
const glass = (el, view) => (globalThis[Symbol.for("crew.hub")]?.glass ?? ((x) => x.bg(theme().popover)))(el, view);

const SHIPPED = ["main", "terminals", "win98"];
const IMAGE = /\.(png|jpe?g|webp|gif)$/i;
const DEFAULT = "mods/crew-appearance/presets/graphite.jpg", DESKTOP = "desktop";
// The other presets are copied into backgrounds/ the first time ($1 is this mod, $2 the
// folder); a marker file says it's done, so a deleted one stays deleted. A folder filled
// by the first version (Graphite copied, no Sunset; old marker) only gets Sunset, and
// loses its Graphite copy if untouched, since Graphite is Default now.
const SEED = `cd "$1" || exit 0
[ ! -e "$2/.glass-presets-2" ] || exit 0
mkdir -p "$2" || exit 0
if [ -e "$2/.glass-presets-copied" ]; then
  cmp -s presets/graphite.jpg "$2/Graphite.jpg" && rm -f "$2/Graphite.jpg"
  rm -f "$2/.glass-presets-copied"
else
  for n in Ocean Forest Violet Rose Aurora; do
    cp -n "presets/$(printf %s "$n" | tr A-Z a-z).jpg" "$2/$n.jpg"
  done
fi
cp -n default-bg.png "$2/Sunset.png"
touch "$2/.glass-presets-2"`;
// The image grid: three 170px tiles a row in the 580px dialog, each row 144px tall with
// its gap (measured). Past two rows it scrolls, with the scrollbar always shown.
const PER_ROW = 3, TILE_ROW = 144, GRID_ROWS = 2;
// A picture's name: its file name without the extension.
const label = (path) => path === DESKTOP ? "Desktop, blurred" : path === DEFAULT ? "Graphite" : path.split("/").pop().replace(/\.[^.]+$/, "");

const PRESETS = [
  ["Clear", { tint: 5, depth: 75, radius: 20 }], ["Regular", { tint: 30, depth: 60, radius: 16 }],
  ["Thick", { tint: 45, depth: 100, radius: 22 }], ["Tinted", { tint: 70, depth: 45, radius: 16 }], ["Solid", { tint: 100, depth: 20, radius: 12 }],
];
const SLIDERS = [["tint", "Tint", 0, 100, "How dark the glass is. Raise it when text is hard to read."],
  ["depth", "Thickness", 0, 100, "How strongly the edges catch light."], ["radius", "Roundness", 6, 28, "Corner radius of the cards."]];
const REGULAR = PRESETS[1][1];

const hex = (n) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, "0");
// `rgb` moved toward white by `light` (0..1), at opacity `a`.
const glassColor = (rgb, light, a) => "#" + rgb.map((c) => hex(c + (255 - c) * light)).join("") + hex(a * 255);
const CARD = [21, 23, 29], PANE = [33, 37, 43];

/** Writes the glass into a layout: lit from the top left, darker below. */
export function paint(d, g, wall = [94, 105, 127]) {
  const n = nodes(d), tint = g.tint / 100, depth = g.depth / 100, card = 0.1 + 0.75 * tint, pane = 0.6 + 0.38 * tint;
  const border = { width: 1, color: glassColor([255, 255, 255], 0, 0.14 + 0.36 * depth) };
  const shadow = depth < 0.2 ? "sm" : depth < 0.5 ? "md" : "lg";
  for (const id of ["sidebar", "panel", "status"]) {
    if (!n[id]) continue;
    n[id].background = { gradient: [glassColor(CARD, (0.1 + 0.4 * depth) * (1 - 0.7 * tint), card + 0.06 * depth), glassColor(CARD, 0, card)], angle: 165 };
    n[id].border = border;
    n[id].radius = id === "status" ? Math.min(g.radius, 15) : g.radius;
    if (id !== "status") n[id].shadow = shadow;
  }
  // The surface of Herdr's own dialogs and notifications; the same as glass() in crew-tabs/hub.js.
  // One colour is all Herdr takes for them: the middle of the gradient.
  if (d.colors) d.colors.popover = glassColor(wall.map((c, i) => c + ([22, 25, 32][i] - c) * (0.55 + 0.4 * tint)), 0, 0.92 + 0.06 * tint);
  const frame = n.main?.content?.pane;
  if (frame) Object.assign(frame, { background: glassColor(PANE, 0, pane), radius: g.radius, border, focus: { width: 1, color: glassColor([255, 255, 255], 0, 0.35 + 0.4 * depth) } });
}

function nodes(root) {
  const out = {};
  const walk = (n) => { if (n?.id) out[n.id] = n; (n?.children ?? []).forEach(walk); };
  walk(root);
  return out;
}

export default class Background extends View {
  init(_props, cx) {
    this.images = [];
    this.current = null;
    this.glass = { ...REGULAR, ...shared("crew.glass") };
    this.sliders = Object.fromEntries(SLIDERS.map(([id, , min, max]) => {
      const state = SliderState.new({ min, max, step: 1, value: this.glass[id] });
      // The header follows the drag; the layout file is written once, on release.
      state.on("change", (v, cx) => { this.glass = { ...this.glass, [id]: v }; setShared("crew.glass", this.glass); cx.notify(); });
      state.on("release", (v, cx) => this.setGlass({ ...this.glass, [id]: v }, cx));
      return [id, state];
    }));
    this.message = null;
    this.handle = cx.focus_handle();
    this.handle.focus();
    if (checking()) return;
    this.load(cx);
    // The folder is edited in Finder, maybe with this open: keep the list in step.
    cx.timer.every(3000, (cx) => this.scan(cx));
  }

  dir() { return `${appHome()}/backgrounds`; }
  file() { return `${appHome()}/layouts/${shared("layout")}.json`; }

  load(cx) {
    cx.spawn(async (cx) => {
      await exec("sh", ["-c", SEED, "seed", `${appHome()}/mods/herdr-glass-bg`, this.dir()]);
      try {
        const d = JSON.parse((await readTextFile(this.file())) ?? "{}");
        this.read(d);
      } catch { this.current = null; }
      await this.scan(cx);
    });
  }

  // Rereads backgrounds/. A picture from there that's in use but gone puts Default back.
  async scan(cx) {
    const r = await exec("ls", ["-1", this.dir()]);
    const files = r.code === 0 ? r.stdout.split("\n").filter(n => IMAGE.test(n)).sort().map(n => `backgrounds/${n}`) : [];
    const images = [DESKTOP, DEFAULT, ...files];
    if (images.join("\n") !== this.images.join("\n")) {
      this.images = images;
      cx.notify();
    }
    if (this.current?.startsWith("backgrounds/") && !files.includes(this.current) && !SHIPPED.includes(shared("layout"))) {
      this.apply(DESKTOP, cx);
    }
  }

  read(d) {
    this.current = typeof d.background?.image === "string" ? d.background.image : DESKTOP;
  }

  // Read the shown layout, change it, write it back only if nobody changed it meanwhile.
  edit(cx, change) {
    const layout = shared("layout");
    if (SHIPPED.includes(layout)) {
      this.message = `“${layout}” is Herdr's own layout and is reset on start. Switch to your own layout first.`;
      cx.notify();
      return;
    }
    cx.spawn(async (cx) => {
      try {
        const text = await readTextFile(this.file());
        const d = JSON.parse(text);
        change(d);
        await writeTextFile(this.file(), JSON.stringify(d, null, 2) + "\n", text);
        this.read(d);
        this.message = null;
      } catch (e) {
        this.message = `Couldn't save the layout: ${e}`;
      }
      cx.notify();
    });
  }

  apply(name, cx) {
    this.edit(cx, (d) => { if (name === DESKTOP) delete d.background; else d.background = { image: name, fit: "cover" }; });
  }

  setGlass(g, cx) {
    this.glass = g;
    for (const [id] of SLIDERS) if (this.sliders[id].value() !== g[id]) this.sliders[id].set_value(g[id]);
    setShared("crew.glass", g);
    this.edit(cx, (d) => paint(d, g, globalThis[Symbol.for("crew.hub")]?.wall()));
  }

  // Finder on macOS, the file manager elsewhere.
  openFolder() {
    exec("sh", ["-c", 'mkdir -p "$1" && { open "$1" 2>/dev/null || xdg-open "$1"; }', "open", this.dir()]);
  }

  key(e, cx) {
    if (e.key === "escape") { closeOverlay(props().overlay); cx.stop_propagation(); }
  }

  render() {
    const t = theme();
    const heading = (text, extra) => h_flex().items_center()
      .child(div().flex_1().text_size(12.5).font_semibold().child(text))
      .when(Boolean(extra), el => el.child(extra));
    const segmented = (id, items, on, pick) => h_flex().id(id).p(3).gap(3).rounded(9).bg(t.raised).border_1().border_color(t.border)
      .children(items.map(([key, label]) => div().id(`${id}-${key}`).flex_1().h(26).flex().items_center().justify_center().rounded(7)
        .text_size(12).cursor_pointer().bg(key === on ? t.selected : "#00000000")
        .text_color(key === on ? t.foreground : t.muted).hover(s => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => pick(key, cx)).child(label)));
    const tile = (name) => {
      const on = name === this.current;
      return v_flex().id(`bg-${name}`).w(170).gap(6).p(5).rounded(10).cursor_pointer()
        .border_1().border_color(on ? t.accent : "#00000000").hover(s => s.bg(t.hover))
        .on_click((_e, cx) => this.apply(name, cx))
        .child(name === DESKTOP
          ? div().w(158).h(96).rounded(7).flex().items_center().justify_center().bg("#ffffff1a").border(1).border_color("#ffffff40").child(svg("mods/crew-panel/glass.svg").size(26).text_color(t.foreground))
          : image(name).w(158).h(96).rounded(7))
        .child(div().px(2).truncate().text_size(11.5).text_color(on ? t.foreground : t.muted).child(label(name)));
    };
    const open = div().id("bg-open").px(8).py(3).rounded(6).text_size(12).text_color(t.muted).cursor_pointer()
      .hover(s => s.bg(t.hover).text_color(t.foreground)).tooltip("~/.config/herdr-app/backgrounds")
      .on_click(() => this.openFolder()).child("Open folder");
    const shown = this.images.length ? this.images : [DESKTOP];

    return glass(v_flex().id("crew-appearance").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .w_full().p(18).gap(14).text_color(t.foreground)
      .child(div().text_size(15).font_semibold().child("Appearance"))
      .child(v_flex().gap(6)
        .child(heading("Glass"))
        .child(segmented("glass", PRESETS.map(([name]) => [name, name]), PRESETS.find(([, g]) => SLIDERS.every(([id]) => g[id] === this.glass[id]))?.[0],
          (name, cx) => this.setGlass({ ...PRESETS.find(([n]) => n === name)[1] }, cx)))
        .children(SLIDERS.map(([id, name, , , about]) => h_flex().h(30).gap(12).items_center().id(`row-${id}`).tooltip(about)
          .child(div().w(80).flex_none().text_size(12.5).text_color(t.muted).child(name))
          .child(Slider.new(this.sliders[id]).flex_1().child(SliderTrack.new(this.sliders[id]).flex().items_center().h(24).w_full().child(
            SliderIndicator.new(this.sliders[id]).relative().w_full().h(5).rounded(3).bg("#ffffff26").range_style((fill) => fill.rounded(3).bg(t.accent))
              .child(SliderThumb.new(this.sliders[id]).size(16).rounded(8).bg("#ffffff").shadow_md().ml(-8).mt(-5.5)))))
          .child(div().w(30).flex_none().text_right().text_size(12).text_color(t.dim).child(String(this.glass[id]))))))
      .child(v_flex().gap(6)
        .child(heading("Background", open))
        // A scrollbar wraps its list, so a max_h on it never reaches the layout. Give an outer
        // column the height and let the list fill it (flex_1 + min_h 0), as Herdr's lists do.
        .child(v_flex().h(Math.min(Math.ceil(shown.length / PER_ROW), GRID_ROWS) * TILE_ROW - 6)
          .child(v_flex().id("bg-grid").flex_1().min_h(0).overflow_y_scrollbar().mode("always")
            .child(h_flex().flex_wrap().gap(6).children(shown.map(tile))))))
      .when(Boolean(this.message), el => el.child(div().text_size(12).text_color(t.blocked).child(this.message))), this);
  }
}

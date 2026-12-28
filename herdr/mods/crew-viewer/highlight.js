// Used by the crew-viewer tab: source files and diffs.
// Colors one line of a diff. A diff shows fragments, so there is no whole file to parse.
// ponytail: line by line; the middle of a multi-line string is not recognized. Needs a real parser if that matters.
const HASH = "text pyi ps1 psm1 jl nim cr awk sed http rst tcl py sh bash zsh fish yaml yml toml rb mk makefile dockerfile env gd tf hcl graphql gql pl r ex exs nix cmake properties gitignore dockerignore editorconfig";
const DASH = "sql lua luau hs elm ada vhd";
const MARKUP = "html htm xml svg vue svelte astro xhtml plist xaml csproj";
const INI = "ini cfg conf desktop service timer socket mount inf reg";
const LISP = "el lisp clj cljs edn scm rkt asm s";
const PERCENT = "tex sty cls bib erl hrl m";
const VIM = "vim vimrc";
const SLASH = "mod sum work js jsx ts tsx mjs cjs mts cts java kt kts swift c h cc cpp hpp cs go rs php dart scala proto css scss sass less json jsonc json5 zig groovy gradle prisma sol qml";
const COMMENT = { hash: "#.*", ini: "#.*|^\\s*;.*", lisp: ";.*", percent: "%.*", vim: "^\\s*\".*", dash: "--.*", markup: "<!--.*?(?:-->|$)|//.*", slash: "//.*|/\\*.*?(?:\\*/|$)" };
const KIND = Object.fromEntries([["hash", HASH], ["ini", INI], ["lisp", LISP], ["percent", PERCENT], ["vim", VIM], ["dash", DASH], ["markup", MARKUP], ["slash", SLASH]].flatMap(([k, list]) => list.split(" ").map((e) => [e, k])));
const KEYWORDS = new Set(("abstract as async await break case catch class const continue debugger declare def default defer del delete do elif else end enum export extends extern final finally fn for foreach from fun func function global go goto if impl implements import in include inline instanceof interface internal is lambda let local loop match mod module mut namespace new not and or operator override package pass private protected pub public raise readonly repeat require return select self static struct super switch then this throw throws trait try type typeof union unless unsafe until use using val var virtual void when where while with yield " +
  "FROM RUN CMD COPY ADD ENV ARG WORKDIR EXPOSE ENTRYPOINT LABEL USER VOLUME HEALTHCHECK STOPSIGNAL SHELL AS " +
  "resource variable module provider output data locals message syntax oneof extend returns " +
  "alias unalias eval exec local then until time cd readonly shift trap declare typeset setopt bindkey autoload require replace toolchain " +
  "echo exit export fi done esac source set unset message service rpc optional repeated").split(" "));
const SQL = new Set("select from where insert into values update set delete create table alter drop add column index primary key foreign references not null default unique join left right inner outer full on as and or in is like between group by order having limit offset union all distinct case when then else end begin commit rollback if exists constraint cascade returning with view trigger function grant revoke".split(" "));
const CONSTANTS = new Set("true false null nil none undefined NaN True False None NULL TRUE FALSE".split(" "));
const cache = new Map();

// Files known by their name. Tried on the lower-case name, in order.
const NAMED = [
  [/^\.(bash|zsh|ksh|sh)(rc|env|_?profile|_?login|_?logout|_aliases|_functions)?([_.-].*)?$|^(bash|zsh|ksh)(rc|env|_?profile|_?login|_?logout|_aliases|_functions)$|^\.?(profile|xinitrc|xprofile|xsessionrc|envrc|aliases)$|^(pkgbuild|configure|gradlew|mvnw)$|^\.env/, "sh"],
  [/^(dockerfile|containerfile)\b|\.dockerfile$/, "dockerfile"],
  [/^(gnu)?(makefile|justfile)\b/, "makefile"],
  [/^cmakelists\.txt$/, "cmake"],
  [/^(gemfile|rakefile|vagrantfile|podfile|brewfile|fastfile|guardfile)$/, "rb"],
  [/^jenkinsfile/, "groovy"],
  [/^(build|workspace)(\.bazel)?$|^(sconstruct|tiltfile)$/, "py"],
  [/^(composer|pipfile|flake|deno|bun)\.lock$|^\.(prettier|eslint|babel|swc|stylelint|mocha|nyc|jshint|lintstaged)rc$/, "json"],
  [/^(cargo|poetry|uv|pdm)\.lock$|^pipfile$/, "toml"],
  [/^(yarn\.lock|\.clang-format|\.clang-tidy|\.gemrc)$/, "yaml"],
  [/^\.?(gitconfig|gitmodules|npmrc|yarnrc|editorconfig|curlrc|wgetrc|inputrc|flake8|pylintrc|condarc|my\.cnf|config|caddyfile)$|^(hosts|fstab|sudoers|known_hosts|authorized_keys|crontab)$|\.cnf$/, "conf"],
  [/^\.?(git|docker|npm|eslint|prettier|vercel|helm|stylelint|gcloud)ignore$|^\.?gitattributes$|^codeowners$|^requirements.*\.txt$|^robots\.txt$/, "gitignore"],
  [/^\.?(vimrc|gvimrc|ideavimrc)$/, "vim"],
  [/^go\.(mod|sum|work)$/, "mod"],
];
const ALIAS = { yml: "yaml", mk: "makefile", mak: "makefile", bash: "sh", zsh: "sh", fish: "sh", bats: "sh", htm: "html", h: "c", hh: "cpp", hpp: "cpp", cc: "cpp", cxx: "cpp", hxx: "cpp", ino: "cpp", pyw: "py", pyx: "py",
  jsonl: "json", ndjson: "json", webmanifest: "json", ipynb: "json", geojson: "json", map: "json", topojson: "json", tfvars: "tf", tfstate: "json", gemspec: "rb", rake: "rb", ru: "rb", kts: "kt", sc: "scala", psql: "sql", mysql: "sql", ddl: "sql", j2: "yaml" };
// Prose and data: colors would only be noise.
const TEXT = new Set("txt log csv tsv srt vtt md mdx markdown license copying authors notice changelog readme bash_history".split(" "));
const SHEBANG = [[/\b(ba|z|da|k|fi)?sh\b/, "sh"], [/python/, "py"], [/\b(node|deno|bun)\b/, "js"], [/ruby/, "rb"], [/perl/, "pl"], [/lua/, "lua"], [/php/, "php"]];

/** The language of a file as an extension: from its name, its extension, its first line, then its content. */
export function typeOf(path, text = "") {
  // "settings.json.bak" and ".env.example" are what they were before the suffix.
  const name = path.split(/[\\/]/).pop().toLowerCase().replace(/(.)(~|\.(bak|backup|old|orig|save|example|sample|template|tmpl|dist|disabled|before\w*|rej|tpl)(\.\d+|-[\w-]+)?)+$/, "$1");
  if (name === ".bash_history" || name === ".zsh_history") return "txt";
  const named = NAMED.find(([re]) => re.test(name));
  if (named) return named[1];
  // The last known part wins: "app.json.mine" is JSON.
  const parts = name.split(".").filter(Boolean), known = (parts.length > 1 && !name.startsWith(".") ? parts.slice(1) : parts).map((x) => ALIAS[x] ?? x);
  const ext = known.findLast((x) => KIND[x] || TEXT.has(x));
  if (ext) return ext;
  const first = text.slice(0, 400).trimStart();
  if (first.startsWith("#!")) return SHEBANG.find(([re]) => re.test(first.split("\n")[0]))?.[1] ?? "sh";
  if (/^[[{]\s*(["{[\]}]|$)/.test(first)) return "json";
  if (/^<(\?xml|!doctype|[a-z])/i.test(first)) return "xml";
  return /^\s*(#|\[[\w. "-]+\]\s*$|[\w.-]+\s*=)/m.test(first) ? "conf" : "text";
}

export function kindOf(path, text) {
  const ext = typeOf(path, text);
  return KIND[ext] ? { kind: KIND[ext], ext } : null;
}

/** [[text, role?], …]; the texts joined are exactly `line`. */
export function tokens(line, lang) {
  if (!lang || line.length > 600) return [[line]];
  if (lang.kind === "slash" && /^\s*\*(\s|\/|$)/.test(line)) return [[line, "comment"]];
  let re = cache.get(lang.kind);
  if (!re) {
    // A "#" or "//" only starts a comment at the line's start or after a space, so URLs and "$#" stay as they are.
    re = new RegExp(`((?<=^|\\s|[;{}(),])(?:${COMMENT[lang.kind]}))|("(?:\\\\.|[^"\\\\])*"?|'(?:\\\\.|[^'\\\\])*'|\`(?:\\\\.|[^\`\\\\])*\`?)|(\\b\\d[\\w.]*)|([A-Za-z_$][\\w$]*)`, "g");
    cache.set(lang.kind, re);
  }
  const out = [], push = (text, role) => {
    if (!text) return;
    const last = out.at(-1);
    if (last && last[1] === role) last[0] += text; else out.push(role ? [text, role] : [text]);
  };
  let at = 0;
  for (const m of line.matchAll(re)) {
    push(line.slice(at, m.index));
    at = m.index + m[0].length;
    const rest = line.slice(at), word = m[4];
    if (m[1]) push(m[0], "comment");
    else if (m[2]) push(m[0], /^json/.test(lang.ext) && /^\s*:/.test(rest) ? "function" : "string");
    else if (m[3]) push(m[0], "number");
    else if (lang.kind === "markup" && /<\/?$/.test(line.slice(0, m.index))) push(word, "keyword");
    else if (CONSTANTS.has(word) || (word[0] === "$" && word.length > 1 && /^(sh|php|ps1|pl|makefile|dockerfile)$/.test(lang.ext))) push(word, "constant");
    else if (line[m.index - 1] !== "." && (lang.ext === "sql" ? SQL.has(word.toLowerCase()) : KEYWORDS.has(word) && !/^\s*[:=](?!=)/.test(rest))) push(word, "keyword");
    else if (/^\s*\(/.test(rest)) push(word, "function");
    else if ((lang.kind === "ini" || /^(ya?ml|toml|css|scss|less|env|properties|makefile|editorconfig)$/.test(lang.ext)) && /^[\w.-]*\s*[:=]/.test(rest)) push(word, "function");
    else if (/^[A-Z][a-z]/.test(word)) push(word, "type");
    else push(word);
  }
  push(line.slice(at));
  return out;
}

/** Whole-file version: which lines sit inside a block comment that an earlier line opened. */
export function insideComment(lines, lang) {
  let open = false;
  return lines.map((line) => {
    const before = open;
    const [start, end] = lang?.kind === "slash" ? [/(?:^|\s)\/\*/, "*/"] : lang?.kind === "markup" ? [/<!--/, "-->"] : [];
    if (!start) return false;
    if (open) open = !line.includes(end);
    else { const at = line.search(start); open = at >= 0 && !line.includes(end, at + 2); }
    return before;
  });
}

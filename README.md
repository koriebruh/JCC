# JCC: satu leader, banyak worker

Buka [Herdr](https://herdr.dev), bikin tab leader, terus ngomong aja di situ. Leader yang bagi kerjaan: dia bikin worker (Claude atau Codex), kasih tiap worker folder dan branch sendiri, ngecek hasilnya, terus lapor ke kamu. Kamu gak perlu buka Claude Code satu-satu.

![Leader di Herdr dengan tiga worker, header kaca di atas](herdr/images/leader.webp)

Isi di gambar cuma proyek contoh.

## Mulai kerja

1. Buka Herdr. Klik **+** di sebelah **Spaces**, pilih folder proyek, pilih leader (Claude atau Codex).
2. Udah di dalam proyeknya? `Ctrl+Shift+T` atau **+** di header buat leader baru.
3. Ketik atau dikte apa yang kamu mau. Contoh:

```
benerin bug refund, tambah tes login, sama review PR 12. Tesnya pakai Codex
cek pesan si A di Slack soal deploy, terus kerjain yang dia minta
kerjain PAY-123
lanjutin yang kemarin
```

Habis itu:
- Kerjaan kecil atau pertanyaan dikerjain leader sendiri. Yang beneran kerjaan dikasih ke worker. Kerjaan yang gak saling nunggu jalan bareng, default maksimal 3 worker per proyek.
- Tiap worker muncul di sidebar, di bawah leader-nya, dan punya kartu di **Board**.
- Kalau ada pilihan yang cuma kamu yang bisa mutusin, muncul di Board bagian **Needs your decision**. Klik jawabannya, yang lain tetap jalan.
- Mau nambah atau ngubah? Bilang ke leader yang sama. Dia terusin ke worker yang udah ngerti kerjaannya.
- Leader punya catatan sendiri per proyek, jadi `/clear` atau buka lagi besok tetap nyambung.

![Board: pertanyaan yang nunggu keputusan dan kartu tiap worker](herdr/images/board.webp)

### Yang ada di header
- **Board**: pertanyaan dari agent semua proyek, plus kartu proyek ini. Ikon mata di kartu buka hasil kerja worker: kirim balik, buka PR, atau terima. Kotak paling bawah buat nyuruh leader.
- **Git**: branch sekarang (pull, push, buka PR), PR dan issue repo, worktree. Ikon slider buat sembunyiin bagian yang gak perlu.
- **Inbox**: keputusan, PR yang nunggu review, PR sendiri yang gagal CI atau siap merge, tiket Jira, dan pesan Slack baru. Klik buat baca dan nindak di situ (komentar, approve, minta perubahan, merge, balas Slack).
- **Files** dan **Changes**: isi proyek dan perubahan yang belum di-commit. Klik file, kebuka di tengah.

| Tombol | Buat apa |
|---|---|
| `Ctrl+Shift+T` | Leader baru |
| `Ctrl+Shift+S` | Terminal biasa |
| `Ctrl+Shift+G` | Board |
| `Ctrl+Shift+K` | Pindah ke space, tab, atau agent |
| `Ctrl+Shift+P` | Cari perintah |
| `Ctrl+Shift+/` | Semua tombol |

## Install

Butuh `git`, `python3`, dan Node.js ≥ 22. `uv`, `gh`, dan Claude Code dipasang otomatis kalau belum ada. Codex opsional, pasang sendiri kalau mau dipakai.

1. Install Herdr dari https://herdr.dev, buka sekali.
2. Jalanin:
   ```bash
   git clone https://github.com/koriebruh/JCC.git ~/JCC && cd ~/JCC
   ./install.sh --dry-run        # liat dulu apa aja yang bakal jalan
   ./install.sh                  # install semua, aman di-run ulang
   ```
   Tampilan, font, dan layout **Crew** langsung kepake. Mau layout lain: Settings → Look.
3. `gh auth login`, terus login konektor (Slack, Atlassian, Gmail, …) lewat `/mcp` di Claude. ID Slack dicari sendiri pas pertama kali dipakai. Tiket Jira diambil dari semua site yang kebuka di konektor Atlassian claude.ai maupun plugin `atlassian`, jadi tiap komputer ngikutin login-nya sendiri.
4. Codex nanya "Hooks need review" pas pertama jalan? Itu hook leader/worker dari sini. Cek isinya, terus pilih "Trust all and continue".
5. Browser Harness butuh remote debugging Chrome dinyalain.

Update:
```bash
cd ~/JCC && git pull && ./install.sh herdr claude-md
```
Habis itu buka leader baru, soalnya leader yang udah kebuka masih pakai aturan lama.

Cuma mau sebagian: `./install.sh herdr` (tampilan + leader/worker) atau `./install.sh jcc claude-md` (pipeline + aturan).

### Setelan
Ada di `~/.config/crew/config.json`. File ini punya kamu: gak pernah ditimpa dan gak pernah masuk repo.

| Setelan | Isinya |
|---|---|
| `leader`, `worker` | `claude` atau `codex`, dipakai kalau kamu gak nyebut |
| `max_workers` | Berapa worker boleh jalan bareng per proyek |
| `vault` | Folder vault Obsidian. Kalau diisi, catatan leader disimpan di situ (folder `CREW`) |
| `permission_mode` | `auto`, atau `bypassPermissions` kalau gak mau ditanya-tanya |

**Soal `bypassPermissions`:** agent jalan tanpa penjaga (Codex juga tanpa sandbox), jadi cuma buat komputer dan repo yang kamu percaya. Khusus Claude, perintah yang susah dibatalin (force push, merge PR, `terraform destroy`, hapus repo, dan sejenisnya) masih ditanyain. Itu jaring buat salah langkah, bukan tembok: perintah yang ditulis dengan cara lain bisa lolos, dan Codex gak punya jaring ini. Yang bener-bener gak boleh kejadian, kunci di GitHub (branch protection) dan di hak akses cloud.

## Pipeline `/jcc`: buat kerjaan besar atau berisiko

Sehari-hari gak perlu ini, cukup suruh leader. Pipeline dipakai buat project baru, atau perubahan yang nyentuh uang, auth, data pribadi, migrasi data, kontrak API, atau banyak modul. Ketik command-nya di tab leader Claude, atau bilang "pakai pipeline". Di Codex command ini gak ada.

```
/jcc:kickoff (project baru) ─┐
/jcc:scan (repo yang ada) ───┴─> /jcc:plan ─kamu approve─> /jcc:build ─> /jcc:check ─> /jcc:ship
/jcc:fix (bug berisiko) ───────────────────────────────────────────────> /jcc:check ─> /jcc:ship
```

| Command | Kapan dipakai | Hasilnya |
|---|---|---|
| `/jcc:next [request]` | Lanjut kerjaan yang udah masuk pipeline. Kerjaan kecil gak perlu ini, langsung suruh aja | Baca status, terus jalanin step yang pas |
| `/jcc:kickoff <ide>` | Project baru dari nol | PROJECT, ARCHITECTURE, STANDARDS, ROADMAP, STATUS, ADR, draft OpenAPI |
| `/jcc:scan` | Masuk repo yang belum dikenal, atau map-nya udah basi | `docs/PROJECT-MAP.md` (cara run yang udah dites, konvensi, gap) |
| `/jcc:plan <ticket/fitur>` | Fitur besar atau berisiko (uang, auth, PII, migrasi data, kontrak API, lintas modul) | `docs/features/<ID>-<slug>.md` → kamu approve |
| `/jcc:build <ID>` | Plan udah di-approve | Kode ditulis TDD, commit kecil-kecil, semua gate hijau |
| `/jcc:fix <bug>` | Incident, atau bug yang nyentuh uang/auth/data. Bug biasa langsung dibenerin | Test yang reproduce bug → fix di root cause → lanjut check/ship |
| `/jcc:check <ID>` | Habis build, sebelum PR | Review multi-agent, security + serangan lokal, QA e2e/browser, laporan |
| `/jcc:ship <ID>` | Check udah lolos | PR → CI → merge (pakai OK kamu) → deploy → monitoring |
| `/jcc:decide <pertanyaan>` | "X atau Y?", best practice, trade-off, review desain/plan | Analisis ala principal engineer: ≥ 3 opsi, angka, pre-mortem, rekomendasi, ADR |
| `/jcc:standards [topik]` | Liat atau terapin standar (api, reliability, testing, …) | Aturan default yang dipakai semua step |

Contoh:
```
/jcc:kickoff "payment gateway aggregator buat UMKM"
/jcc:plan PAY-123                               → baca Jira, dampak, kontrak, edge case, task
/jcc:fix "refund dobel kalau user klik 2x"
/jcc:decide "pakai Kafka atau cukup Postgres outbox?"
/jcc:decide docs/features/PAY-123-refund.md     → review kritis plan
```

### Ukuran kerja
| Jalur | Contoh | Prosesnya |
|---|---|---|
| S | satu modul, hasilnya jelas, gak nyentuh kontrak/data/security/uang | langsung dikerjain, tes yang relevan + lint. Tanpa plan, tanpa approval |
| M | endpoint baru, migration, job | plan lengkap + approve, check lengkap |
| L | alur uang baru, ubah model auth, lintas modul/repo, infra baru | plan lengkap + ADR + agent kritik, sebaiknya dipecah |
| HOTFIX | incident SEV1 di production | mitigasi dulu, branch dari versi yang lagi ke-deploy, gate + `/security-review` + gitleaks, habis itu di-backport ke main |

### Yang nunggu OK kamu
Approve plan (M, L, HOTFIX) · merge PR (kalau CI auto-deploy pas merge, OK ini sekaligus OK deploy) · deploy production · ubah atau hapus data production · force-push · post ke Jira, Slack, atau sistem luar · tool yang nulis file ke repo tim (misalnya `gitnexus analyze`).
Aturan bisnis yang belum jelas selalu ditanyain, agent gak boleh ngarang.

### Cara mikirnya
- **Aturan + konteks**: tiap standar punya bagian *Gotchas*, isinya jebakan di mana aturan default justru salah. Contohnya rate limit per IP padahal user di belakang CGNAT, retry pembayaran yang timeout, IDR yang di ISO punya 2 desimal tapi di gateway pakai 0, atau readiness check yang bikin semua pod down barengan. Gotchas dibaca pas plan dan dicek ke diff pas check.
- **Opsi, bukan template**: keputusan penting selalu dikasih ≥ 3 opsi, termasuk opsi paling simpel dan beli/pakai yang udah ada, lengkap sama angka, trade-off, pre-mortem, dan kapan harus ditinjau ulang.
- **Proporsional**: makin mahal keputusannya dibalikin, makin dalam analisisnya. Over-engineering dihitung sebagai defect, sama kayak bagian yang kelewat.
- **Ruflo = memori + koordinasi swarm**: sebelum plan/fix/decide, pipeline nyari pelajaran dari project-project sebelumnya (`memory_search`). Habis ship, keputusan, root cause, dan pola yang berhasil disimpan (`memory_store`, dicek PII dulu). Fitur besar dengan ≥ 3 task independen dikerjain swarm: ruflo ngatur siapa ngerjain apa, subagent Claude yang ngoding di worktree masing-masing. `ruflo init` per project itu opsional, karena nulis ±230 file ke repo.
- **Hemat tapi gak asal**: gate yang udah hijau di commit yang sama gak dijalanin ulang, jumlah reviewer disesuaikan sama jalurnya, dan Browser Harness cuma buat hal yang gak bisa dicover e2e.
- **Makin pintar seiring dipakai**: pas `/jcc:ship`, pelajaran "ternyata…" yang berlaku umum diusulin masuk ke Gotchas (nunggu OK kamu), jadi project berikutnya gak kena jebakan yang sama.

### File yang dibuat di project
```
docs/
  PROJECT.md  ARCHITECTURE.md  STANDARDS.md  ROADMAP.md  RUNBOOK.md  adr/NNNN-*.md   dokumen project (di-commit)
  PROJECT-MAP.md                                  hasil /jcc:scan
  features/<ID>-<slug>.md                         plan → build log → check report → ship notes (ikut PR fiturnya)
  STATUS.md                                       papan status yang di-generate /jcc:next (gak di-commit)
```
- Status fitur cuma disimpan di header file fiturnya. `STATUS.md` cuma tampilan yang dirangkum dari file fitur, branch, dan PR, jadi gak bakal konflik antar branch.
- MERGED/DONE dibaca langsung dari GitHub (PR merged, plus komentar `JCC: deployed …` setelah deploy). Pipeline gak pernah commit langsung ke main.
- Kalau repo tim gak mau file plan ikut ke-commit, pipeline bakal nanya dan pindahin ke `.jcc/` di worktree utama (gak ke-commit).

### Tips
- Kasih ticket id kalau ada (tanpa ticket, ID-nya jadi `NT-<slug>`, branch `feat/NT-<slug>`). Bilang juga kalau ada Confluence, catatan Obsidian, atau dokumen spec (pdf/docx dikonversi pakai AnyDoc).
- Pas approve plan, baca bagian **Decisions** sama **Edge cases → tests**. Kualitas hasil akhirnya ditentukan di situ.
- Standar per project bisa di-override lewat `docs/STANDARDS.md`. Default-nya ada di `plugins/jcc/skills/standards/references/`.

## Isi repo
```
install.sh                      pasang semuanya; daftar plugin, skill, tools ada di bagian atas
CLAUDE.md                       aturan kerja + panduan tools, digabung ke ~/.claude/CLAUDE.md
herdr/
  mods, layouts, themes, keys.json   tampilan: header kaca, sidebar, panel, karakter agent
  bin/crew                      command yang dipakai leader dan worker
  crew/leader.md, worker.md     peran leader dan worker
  config.example.json           setelan awal
  test_crew.py                  tes command crew: python3 herdr/test_crew.py
  sync.sh                       salin perubahan dari aplikasi ke repo; berhenti kalau ada data pribadi
plugins/jcc/skills/             pipeline /jcc, satu SKILL.md per step
  standards/                    standar, template, dan jebakannya (Gotchas)
.claude-plugin/marketplace.json repo ini sekaligus marketplace plugin
```
- Ngubah tampilan atau command `crew`: ubah di komputer kamu, jalanin `herdr/sync.sh` dan `python3 herdr/test_crew.py`, baru commit.
- File Herdr lama yang ketimpa installer disimpan di `~/.config/herdr-app/crew-backup/`.
- Tambah aturan: edit file di `standards/references/`. Tambah stack: tambah baris di `stack-map.md`. Cek format plugin: `claude plugin validate .`
- Share pipeline-nya aja tanpa clone: `claude plugin marketplace add koriebruh/JCC && claude plugin install jcc@jcc`

## Troubleshooting
| Gejala | Penyebab / solusi |
|---|---|
| MCP `ruflo` gagal connect ("Connection closed") | cache npx rusak (`ENOTEMPTY`). Jalanin `./install.sh tools` (otomatis dibersihin), atau hapus folder `~/.npm/_npx/*` yang berisi `@claude-flow/cli`. `ruflo init` gak dibutuhin buat MCP. |
| Context7 minta login | jalanin `/mcp` di Claude Code, terus authenticate `context7` |
| Atlassian timeout | konektor claude.ai; pipeline otomatis minta kamu paste isi ticket |
| `/security-review` error `origin/HEAD` | repo belum punya remote; pipeline pakai `ecc:security-reviewer` sebagai gantinya |
| Inbox bilang "GitHub is not logged in here" | `gh auth login` di terminal, terus refresh Inbox |
| Worker gak mau jalan, "workers already running" | udah kena `max_workers`. Selesaiin satu, atau naikin angkanya |
| Teks susah dibaca karena wallpaper terang | Appearance → **Tinted** atau **Solid** |
| Hook GateGuard (ECC) minta "facts" tiap tulis file atau jalanin command | `./install.sh hooks` matiin pertanyaan rutin (Bash pertama, docs/Markdown/test). Gate buat command destruktif dan file kode tetap nyala, dan JCC jawab pakai data dari plan. |
| Mau matiin telemetry Vercel atau hook ruflo | `./install.sh hooks` (`VERCEL_PLUGIN_TELEMETRY=off`, `RUFLO_HOOK_SKIP_NPX=1`; MCP ruflo tetap jalan) |
| Muncul `.claude-flow/`, `.swarm/`, `*.rvf`, `node_modules/` di repo | state runtime ruflo; pipeline masukin ke `.gitignore` / `.git/info/exclude` |

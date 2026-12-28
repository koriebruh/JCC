# JCC — setup Claude Code + pipeline coding

Repo ini isinya tiga hal:

1. **`install.sh`**: sekali jalan langsung masang semua plugin, skill, CLI tool, MCP, dan `CLAUDE.md` global.
2. **Plugin `jcc`**: workflow coding dari ide sampai deploy (`/jcc:*`). Plugin ini ngatur tools yang udah ke-install (ECC, superpowers, GitNexus, Browser Harness, e2e, reverse-skill, dll) dan ngasih standar engineering yang sama di semua project.
3. **`herdr/`**: tampilan dan sistem leader/worker buat aplikasi desktop [Herdr](https://herdr.dev). Satu tab jadi leader, dia yang bagi kerjaan ke agent lain. Detailnya di [bagian Herdr](#herdr-leader--worker).

![Leader di Herdr dengan tiga worker, header kaca di atas](herdr/images/leader.webp)

## Install

```bash
git clone https://github.com/koriebruh/JCC.git ~/JCC && cd ~/JCC
./install.sh --dry-run        # liat dulu command apa aja yang bakal jalan
./install.sh                  # install semua, aman di-run ulang (sekalian update)
./install.sh jcc claude-md    # cuma pipeline + CLAUDE.md
./install.sh herdr            # cuma tampilan + sistem leader/worker Herdr
```
Butuh `git` dan Node.js ≥ 22. `uv`, `gh`, dan Claude Code dipasang otomatis kalau belum ada.
Habis install: `gh auth login`, restart Claude Code, aktifin remote debugging Chrome buat browser-harness.

Update: `cd ~/JCC && git pull`, terus restart Claude Code (atau `/reload-plugins`). Plugin `jcc` dibaca langsung dari folder ini, jadi gak perlu install ulang. Khusus Herdr dan aturan `CLAUDE.md`, jalanin juga `./install.sh herdr claude-md` biar perubahannya disalin.

## Command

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

## Alur pakai

### A. Project baru
```
/jcc:kickoff "payment gateway aggregator buat UMKM"
   ├─ jawab pertanyaan (tiap pertanyaan ada rekomendasinya)
   ├─ review: stack, keputusan + alternatif yang ditolak, roadmap
   └─ approve
/jcc:plan <ID M0>        → walking skeleton (compose, Makefile, CI, observability)
/jcc:build <ID>  →  /jcc:check <ID>  →  /jcc:ship <ID>
/jcc:next                → ambil fitur berikutnya dari roadmap
```

### B. Repo existing, fitur baru
```
/jcc:scan                → sekali per repo (nanti di-refresh otomatis kalau udah basi)
/jcc:plan PAY-123        → baca Jira, analisis impact, kontrak, edge case, task
   └─ approve
/jcc:build PAY-123  →  /jcc:check PAY-123  →  /jcc:ship PAY-123
```

### C. Bug / hotfix
```
/jcc:fix "refund dobel kalau user klik 2x"     (atau /jcc:fix PAY-456)
   reproduce pakai test yang gagal → root cause → fix sekali di fungsi yang dipakai semua caller
/jcc:check PAY-456  →  /jcc:ship PAY-456
```
SEV1 di production otomatis masuk jalur hotfix: branch dari versi yang lagi ke-deploy, diff sekecil mungkin, deploy pakai OK kamu.

### D. Lanjut besok / sesi baru
```
/jcc:next
```
Semua state disimpan di file (`docs/STATUS.md`, `docs/features/`), jadi bebas `/clear` antar step.

### E. Butuh keputusan teknis / second opinion
```
/jcc:decide "rate limit OTP enaknya gimana?"
/jcc:decide "pakai Kafka atau cukup Postgres outbox?"
/jcc:decide docs/features/PAY-123-refund.md      → review kritis plan/desain
```
Keputusan yang gampang dibalikin (two-way door) dijawab singkat aja. Analisis penuh cuma buat yang mahal dibalikin, misalnya kontrak API, model data uang, pilihan DB/broker, atau model auth. Pas kickoff atau plan nemu keputusan kayak gitu, `decide` otomatis dipanggil.

## Cara mikir pipeline ini
- **Aturan + konteks**: tiap standar punya bagian *Gotchas*, isinya jebakan di mana aturan default justru salah. Contohnya rate limit per IP padahal user di belakang CGNAT, retry pembayaran yang timeout, IDR yang di ISO punya 2 desimal tapi di gateway pakai 0, atau readiness check yang bikin semua pod down barengan. Gotchas dibaca pas plan dan dicek ke diff pas check.
- **Opsi, bukan template**: keputusan penting selalu dikasih ≥ 3 opsi, termasuk opsi paling simpel dan beli/pakai yang udah ada, lengkap sama angka, trade-off, pre-mortem, dan kapan harus ditinjau ulang.
- **Proporsional**: makin mahal keputusannya dibalikin, makin dalam analisisnya. Over-engineering dihitung sebagai defect, sama kayak bagian yang kelewat.
- **Ruflo = memori + koordinasi swarm**: sebelum plan/fix/decide, pipeline nyari pelajaran dari project-project sebelumnya (`memory_search`). Habis ship, keputusan, root cause, dan pola yang berhasil disimpan (`memory_store`, dicek PII dulu). Fitur besar dengan ≥ 3 task independen dikerjain swarm: ruflo ngatur siapa ngerjain apa, subagent Claude yang ngoding di worktree masing-masing. `ruflo init` per project itu opsional, karena nulis ±230 file ke repo.
- **Hemat tapi gak asal**: gate yang udah hijau di commit yang sama gak dijalanin ulang, jumlah reviewer disesuaikan sama jalurnya, dan Browser Harness cuma buat hal yang gak bisa dicover e2e.
- **Makin pintar seiring dipakai**: pas `/jcc:ship`, pelajaran "ternyata…" yang berlaku umum diusulin masuk ke Gotchas (nunggu OK kamu), jadi project berikutnya gak kena jebakan yang sama.

## Titik yang nunggu OK kamu
Approve plan (ukuran S cukup konfirmasi satu baris) · merge PR (kalau CI auto-deploy pas merge, OK ini sekaligus OK deploy) · deploy production · ubah data production · force-push · post ke Jira/sistem luar · `gitnexus analyze` pertama kali di repo tim (karena dia nulis file ke repo).
Selain itu pipeline jalan sendiri, termasuk nanya kalau ada aturan bisnis yang belum jelas (agent gak boleh ngarang).

## Ukuran kerja (dipilih otomatis di plan/fix)
| Jalur | Contoh | Prosesnya |
|---|---|---|
| S | ubah ≤ ~50 baris, 1–2 file, gak nyentuh kontrak/data/security | plan singkat + konfirmasi, check ringan (gate + 1 reviewer + security review) |
| M | endpoint baru, migration, job | plan lengkap + approve, check lengkap |
| L | lintas modul/repo, infra baru, uang/auth/PII | plan lengkap + ADR + agent kritik, sebaiknya dipecah |
| HOTFIX | incident SEV1 di production | mitigasi dulu (rollback/matiin flag, pakai OK kamu), branch dari versi yang lagi ke-deploy, check = gate + `/security-review` + gitleaks, habis deploy di-backport ke main, hardening jadi ticket lanjutan |

## File yang dibuat di project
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

## Herdr: leader + worker

![Board: pertanyaan yang nunggu keputusan dan kartu tiap worker](herdr/images/board.webp)

Isi di gambar cuma proyek contoh.

Pasang di komputer baru:
1. Install Herdr dari https://herdr.dev, buka sekali, tutup.
2. `cd ~/JCC && git pull && ./install.sh herdr`
3. Buka Herdr. Layout **Crew** langsung kepake. Mau balik ke layout lain: Settings → Look.
4. Login konektor (Slack, Atlassian, Gmail, …) lewat `/mcp` di Claude, dan `gh auth login`. ID Slack dan Jira dicari sendiri pas pertama kali dipakai.
5. Opsional: isi `vault` di `~/.config/crew/config.json` pakai folder vault Obsidian, biar memori leader disimpan di situ.

Cara pakai: `Ctrl+Shift+T` buka leader baru. Ngomong aja ke leader ("review PR 12", "cek pesan si A di Slack", "kerjain ini pakai Codex"), dia yang bikin worker, worktree, dan kartu di Board. `Ctrl+Shift+P` cari perintah, `Ctrl+Shift+G` buka Board.

Yang bisa dikontrol dari header, tanpa buka browser:
- **Board**: pertanyaan dari agent semua proyek muncul paling atas ("Needs your decision"), jawab lewat tombol atau ketik. Ikon mata di kartu buka hasil kerja worker buat direview: kirim balik, buka PR, atau terima. Kotak paling bawah buat nyuruh leader.
- **Inbox → For you**: keputusan, PR yang nunggu review, PR sendiri yang gagal CI atau siap merge, dan pesan Slack baru. Klik PR, issue, atau pesan buat baca dan nindak di dalam aplikasi (komentar, approve, minta perubahan, merge, balas Slack).
- **Git**: branch sekarang (pull, push, buka PR), PR dan issue repo, worktree kalau memang ada. Ikon slider di atas buat sembunyiin bagian yang gak perlu.

Mode izin: `permission_mode` di `~/.config/crew/config.json`. Isi `"bypassPermissions"` kalau gak mau ditanya-tanya. Artinya agent jalan tanpa penjaga (Codex juga tanpa sandbox), jadi cuma buat komputer dan repo yang kamu percaya. Khusus Claude, perintah yang susah dibatalin (force push, merge PR, `terraform destroy`, hapus repo, dan sejenisnya) masih ditanyain, tapi itu jaring buat salah langkah, bukan tembok: perintah yang ditulis dengan cara lain bisa lolos, dan Codex gak punya jaring ini. Yang bener-bener gak boleh kejadian, kunci di GitHub (branch protection) dan di hak akses cloud.

| Isi | Buat apa |
|---|---|
| `herdr/mods`, `layouts`, `themes`, `keys.json` | Tampilan: header kaca, sidebar, panel, karakter agent |
| `herdr/bin/crew` | Command `crew` (leader, spawn, board, ask, …) |
| `herdr/crew/*.md` | Peran leader dan worker |
| `herdr/test_crew.py` | Tes command `crew`: `python3 herdr/test_crew.py` |
| `herdr/sync.sh` | Habis ngubah tampilan di aplikasi, jalanin ini buat nyalin balik ke repo. Berhenti sendiri kalau ada data pribadi |

File lama yang ketimpa disimpan di `~/.config/herdr-app/crew-backup/`. `config.json` punya kamu gak pernah ditimpa dan gak pernah masuk repo.

## Tips biar hasilnya optimal
- Satu fitur per sesi. `/clear` setelah satu step selesai, terus lanjut pakai `/jcc:next`.
- Kasih ticket id kalau ada (tanpa ticket, ID-nya jadi `NT-<slug>`, branch `feat/NT-<slug>`). Bilang juga kalau ada Confluence, vault Obsidian, atau dokumen spec (pdf/docx dikonversi pakai AnyDoc).
- Pas approve plan, baca bagian **Decisions** sama **Edge cases → tests**. Kualitas hasil akhirnya ditentukan di situ.
- Standar per project bisa di-override lewat `docs/STANDARDS.md`. Default-nya ada di `plugins/jcc/skills/standards/references/`.

## Maintenance
```
install.sh                      daftar marketplace, plugin, skill, tools (edit list di bagian atas)
CLAUDE.md                       panduan tools, di-merge ke ~/.claude/CLAUDE.md
.claude-plugin/marketplace.json repo ini sekaligus jadi marketplace plugin
herdr/                          layout Crew, mods, command crew (lihat bagian Herdr)
plugins/jcc/skills/
  next scan kickoff plan build fix check ship decide   satu SKILL.md per step
  standards/SKILL.md            kontrak pipeline (artifact, status flow, gate, cara nanya)
  standards/references/*.md     api, reliability, observability, data-security, database,
                                testing, infra-ci, code, frontend, stack-map, decision-making
                                (tiap file diakhiri bagian Gotchas)
  standards/templates/*.md      STATUS, FEATURE, PROJECT, ARCHITECTURE, ROADMAP, ADR, PR, …
```
- Mau tambah aturan? Edit file reference yang sesuai. Mau tambah tool ke satu step? Edit SKILL.md step itu. Mau tambah stack baru? Tambah baris di `stack-map.md`.
- Cek format sebelum commit: `claude plugin validate .`

Share ke teman tanpa clone (cuma pipeline-nya):
```bash
claude plugin marketplace add koriebruh/JCC && claude plugin install jcc@jcc
```

## Troubleshooting
| Gejala | Penyebab / solusi |
|---|---|
| MCP `ruflo` gagal connect ("Connection closed") | cache npx rusak (`ENOTEMPTY`). Jalanin `./install.sh tools` (otomatis dibersihin), atau hapus folder `~/.npm/_npx/*` yang berisi `@claude-flow/cli`. `ruflo init` gak dibutuhin buat MCP. |
| Context7 minta login | jalanin `/mcp` di Claude Code, terus authenticate `context7` |
| Atlassian timeout | konektor claude.ai; pipeline otomatis minta kamu paste isi ticket |
| `/security-review` error `origin/HEAD` | repo belum punya remote; pipeline pakai `ecc:security-reviewer` sebagai gantinya |
| Hook GateGuard (ECC) minta "facts" tiap tulis file atau jalanin command | `./install.sh hooks` matiin pertanyaan rutin (Bash pertama, docs/Markdown/test). Gate buat command destruktif dan file kode tetap nyala, dan JCC jawab pakai data dari plan. |
| Mau matiin telemetry Vercel atau hook ruflo | `./install.sh hooks` (`VERCEL_PLUGIN_TELEMETRY=off`, `RUFLO_HOOK_SKIP_NPX=1`; MCP ruflo tetap jalan) |
| Muncul `.claude-flow/`, `.swarm/`, `*.rvf`, `node_modules/` di repo | state runtime ruflo; pipeline masukin ke `.gitignore` / `.git/info/exclude` |

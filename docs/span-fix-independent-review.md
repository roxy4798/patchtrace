# Review independen fix span parenting PatchTrace

Status saat dokumen ini diterbitkan di branch `fix/span-parenting-local`:
fix terverifikasi lokal saja, tidak di-merge ke `main`, tidak di-deploy,
dan tidak terverifikasi produksi. Produksi tetap di `main` commit
`450eaa04ad33cd5b4d8e86e623966469340e5ed5`. Review di bawah adalah
same-model review, bukan bukti independen manusia. Catatan Low 2 di bawah
sudah diselesaikan sesudah review (file tes final 722 baris, 6 tes, suite
Python lokal 96 tes); isi review lain dipertahankan apa adanya.

Tanggal: 15 Desember 2026. Reviewer bukan pembuat fix dan bukan pembuat tes
di salinan fix lokal. Kode fix tidak diubah. Tidak ada deploy, push,
panggilan Gemini, atau jaringan produksi. Tes reviewer memakai sentry-sdk
asli 3.1.0 yang terinstal lokal, transport di memori, DSN
`example.invalid`, dan satu server HTTP di `127.0.0.1` saja.

Yang dibaca: dokumen span parenting, diff fix, kode fix lokal, kode
terdeploy pembanding, dan isi sentry-sdk 3.1.0 terinstal (`scope.py`,
`traces.py`, `api.py`, `integrations/threading.py`,
`integrations/stdlib.py`, `integrations/google_genai/`).

Catatan waktu: `tests/test_span_parenting.py` berubah saat review berjalan
(menjadi 722 baris, 6 tes). Kode produk `agent.py` dan `tracing.py` tidak
berubah pada waktu itu. Review ini menilai kode produk yang sama dengan
patch, dan tes versi terakhir yang terbaca.

## Verdict

**Lolos untuk bug parenting-nya. Tidak ada temuan Blocker, High, atau
Medium.** Fix-nya kecil, arahnya benar menurut isi SDK asli, dan saya tidak
berhasil membuat counterexample yang mematahkan parenting setelah fix,
termasuk dengan span HTTP asli dari integrasi stdlib. Temuan yang ada
semuanya Low atau Info, dan tidak ada yang menghalangi fix ini dipakai.

Verdict ini hanya soal parenting lokal. Ini bukan bukti produksi, bukan
bukti tampilan Sentry, dan bukan persetujuan deploy.

## Kenapa fix ini benar, dari SDK asli

- Span aktif disimpan di objek scope: `Span._start` menulis
  `self._scope.span = self` (`traces.py:318`) dan `_end` mengembalikan
  span sebelumnya (`traces.py:336`).
- Parent diambil dari current scope saja: `traces.start_span` memanggil
  `sentry_sdk.get_current_scope().start_span(...)` (`traces.py:142`), dan
  `Scope.start_span` memakai `parent_span = self.span` bila parent tidak
  diberikan (`scope.py:992`). Isolation scope tidak ikut menentukan parent.
- `sentry_sdk.new_scope()` mem-fork current scope lalu selalu
  mengembalikan scope lama di `finally` (`scope.py:1748-1761`, termasuk
  menangkap `LookupError`/`ValueError` saat reset).
- Fork adalah `copy(self)` (`scope.py:484`), dan `Scope.__copy__`
  menyalin `_span` (`scope.py:265`) serta `_gen_ai_conversation_id`
  (`scope.py:280`). Jadi root yang sedang aktif benar-benar terwarisi
  sebagai span aktif di copy, dan conversation id ikut. Ini bukan asumsi
  dari nama fungsi; ini isi kodenya.
- Di `agent.py`, context disalin di thread run saat root masih aktif
  (`agent.py:307`), lalu `forked_scope()` dimasuki di dalam worker setelah
  `ctx.run` jalan (`agent.py:303-305`). Urutan ini yang penting: tiap task
  mem-fork untuk dirinya. Thread run sendiri berhenti menunggu
  `future.result()`, dan worker tidak lagi menulis ke scope asli, jadi
  task yang mengantre (batch lebih dari 4) tetap mem-fork dari scope yang
  span aktifnya masih root.
- Pool dibuat baru tiap batch dan ditutup sesudahnya, jadi tidak ada reuse
  antar-batch atau antar-run. Reuse hanya bisa terjadi di dalam satu batch
  yang lebih besar dari `MAX_PARALLEL_TOOLS = 4` (`agent.py:32`), dan tiap
  task membawa objek `Context` sendiri; `Context.run` mengembalikan context
  thread sesudahnya. Skenario ini saya tes, lihat di bawah.
- Span HTTP asli: integrasi stdlib (default, `integrations/__init__.py:63`)
  memulai span dengan `sentry_sdk.start_span(...)`
  (`integrations/stdlib.py:305`) sesudah membaca `get_current_span()`.
  Jadi jalurnya sama dengan span manual: current scope. Fetcher produk
  membaca dan menutup response di dalam tool (`security.py`, blok
  `with opener.open(...)`), jadi span HTTP selesai di dalam tool juga.
- Span model: `generate_content` dipanggil di thread run, berurutan,
  sebelum dan sesudah batch tool (`agent.py:555` dan `agent.py:600`), dan
  integrasi Google Gen AI memulai span dengan `sentry_sdk.start_span`.
  Satu-satunya pemanggil `execute_tool_calls` di kode produk adalah loop
  itu, di bawah root. Yang bisa rusak oleh bug lama adalah scope thread
  run sesudah batch; sesudah fix worker tidak menulis ke scope itu.
- Tanpa Sentry, `forked_scope()` adalah no-op yang jujur
  (`tracing.py:139-161`), sama seperti `start_span`.

## Counterexample yang saya coba sendiri

Script reviewer di luar repo, tidak mengubah kode fix; dijalankan dengan
`PYTHONDONTWRITEBYTECODE=1`. SDK asli 3.1.0,
Python 3.12.3, transport memori. Sepuluh pemeriksaan:

1. **8 tool, pool 4** (antre dan reuse thread benar-benar terjadi, 4 nama
   thread untuk 8 task), barrier 4 yang dipakai ulang: semua tool anak
   root, tiap child di bawah tool-nya sendiri, satu trace, conversation id
   ada di semua span tool, span di thread run sesudah batch tetap anak
   root, dan identitas scope: 8 objek current scope berbeda, 1 objek
   isolation scope.
2. **Span HTTP asli**, bukan pengganti manual: `urllib` ke server
   `127.0.0.1` yang menahan 4 request di satu barrier, jadi 4 span
   `auto.http.stdlib.httplib` terbuka bersamaan. Semua tool anak root,
   tiap span HTTP di bawah tool-nya sendiri.
3. **`ToolError`** di satu worker sesudah barrier: 4 tool tetap anak root,
   status error hanya pada yang gagal, scope thread run utuh sesudahnya.
4. **`RuntimeError`** (bukan `ToolError`): tetap naik ke pemanggil seperti
   sebelumnya, tool lain selesai, 4 tool tetap anak root, scope thread run
   utuh sesudahnya.
5. **Dua run bersamaan**, satu barrier 8 lintas run: dua trace berbeda,
   tool di bawah root dan session-nya sendiri. Catatan: ini level fungsi;
   produksi hanya satu run sekali jalan (`RunGuard` di `server.py`), jadi
   skenario ini lebih berat dari jalur produksi, bukan gambaran produksi.
6. **Jalur berurutan**: v1, satu tool v2, dan batch berisi
   `fetch_manifest`: semua tool anak root.

Hasil: **10/10 lolos di kode fix. Kontrol yang sama di kode terdeploy
hanya 3/10** (parenting batch, scope sesudah batch, identitas scope, HTTP
asli, kedua skenario error, dan run bersamaan semuanya gagal; yang lolos
hanya child-di-bawah-tool pada skenario 1, conversation id, dan jalur
berurutan). Jadi tes ini memang membedakan kode lama dan baru, bukan tes
yang selalu hijau.

Tes penulis versi terakhir juga saya jalankan apa adanya:
`tests.test_span_parenting`, **6 tes, OK**, 28,253 detik. Suite penuh
tidak saya jalankan ulang.

## Temuan per severity

### Blocker / High / Medium

Tidak ada.

### Low 1 — Isolation scope masih dipakai bersama; yang di-fork hanya current scope

`ctx.run` menimpa seluruh context, termasuk fork per-task yang sebenarnya
sudah dibuat SDK sendiri: `ThreadingIntegration` (default) membungkus
`ThreadPoolExecutor.submit` dan mem-fork isolation **dan** current scope
tiap submit (`integrations/threading.py:98`, `149-150`). `copy_context()`
di kode lama mengalahkan bungkus itu, dan fix ini mengembalikan current
scope saja. Terbukti di tes saya: 8 current scope, 1 isolation scope untuk
semua worker dan thread run.

Dampak nyata yang saya temukan: bukan parenting (parent hanya dari current
scope, lihat di atas). Yang bersama adalah breadcrumb HTTP
(`add_breadcrumb` menulis ke isolation scope, `api.py:188`), session,
`_last_event_id`, dan objek propagation context. Breadcrumb antar-worker
jadi tercampur dalam satu daftar run, dan daftar itu dibaca saat span
selesai (`_capture_span` menggabungkan scope). Saya tidak berhasil
membuat ini gagal, jumlah breadcrumb satu run kecil, dan perilaku ini
sudah ada sebelum fix, jadi bukan regresi. Nama `execute_isolated` dan
kalimat "each worker forks its own scope" sedikit lebih besar dari
kenyataannya: yang sendiri adalah current scope.

Kalau suatu saat ingin keduanya sendiri, `sentry_sdk.isolation_scope()`
mem-fork current dan isolation sekaligus, tetapi itu mengubah breadcrumb
mana yang terlihat di run dan belum dites di sini. Bukan syarat untuk bug
ini, dan saya tidak menyarankan mengubah fix yang sudah dites hanya untuk
ini tanpa tes sendiri.

### Low 2 — Patch dan angka tes sempat tidak cocok saat review (sudah diselesaikan)

Saat review berjalan, diff yang terbaca masih berisi versi tes yang lebih
pendek, sedangkan `tests/test_span_parenting.py` sudah menjadi 722 baris
dengan 6 tes. Hunk kode produk tetap cocok dengan `agent.py` dan
`tracing.py` yang dibaca. Sesudah review, diff dibuat ulang dari byte
final dan suite dihitung ulang: 6 tes span parenting lulus dan suite
Python lokal 96 tes. Reviewer sendiri tidak menjalankan suite penuh.

### Low 3 — Celah tes penulis yang masih ada

Tes versi terakhir sudah jauh lebih kuat dari versi di patch: bentuk 12
tool dengan 8 lookup dua gelombang, v1 berurutan, dua run bersamaan,
kedua jenis exception plus batch bersih sesudahnya, dan dua run berurutan.
Yang masih belum disentuh tes penulis:

- Child span tetap span manual yang "stands in for" HTTP, bukan span
  integrasi stdlib asli. Jalurnya memang sama di SDK, dan tes saya nomor 2
  menutup celah ini secara lokal, tetapi tes di repo sendiri belum.
- `sdk_version` dikembalikan skenario tetapi tidak pernah di-assert.
  `requirements.txt` mengunci 3.1.0, jadi ini kecil; tetap saja tes akan
  hijau diam-diam di SDK lain yang semantiknya beda.
- Integrasi Google Gen AI tidak pernah dipasang di tes (client-nya stub),
  jadi span model asli tidak terlatih sama sekali, di tes penulis maupun
  tes saya.

### Info 1 — Exception selain ToolError tetap naik, seperti sebelumnya

`_execute_one` hanya menangkap `ToolError` (`agent.py:188`) dan
`run_agent` hanya menangkap `AgentError` (`agent.py:620`). `RuntimeError`
dari tool tetap keluar dari `execute_tool_calls`; pool menunggu tool lain
selesai saat ditutup. Fix tidak mengubah perilaku ini, dan scope terbukti
utuh sesudahnya. Dicatat supaya tidak ada yang mengira fix ini juga
membuat tool yang crash jadi hasil error yang rapi.

### Info 2 — Propagation context adalah objek yang sama di semua fork

`Scope.__copy__` menyalin rujukan, bukan objeknya (`scope.py:262`). Aman
di sini karena span anak mengambil trace dari parent-nya, bukan dari
propagation context, dan root selalu aktif saat batch jalan (satu-satunya
pemanggil ada di bawah root). Ini asumsi yang membuat fix cukup; kalau
suatu saat `execute_tool_calls` dipanggil tanpa span aktif, worker akan
berbagi propagation context yang sama dan perlu ditinjau lagi.

### Info 3 — Yang tidak tersentuh, dibuktikan dengan diff

Diff seluruh pohon melawan snapshot terdeploy (di luar `__pycache__` dan
font): hanya `patchtrace/agent.py`, `patchtrace/tracing.py` yang berbeda,
dan satu file tes baru. `server.py` dan `security.py` identik, jadi
idempotency, rate limit, run guard, dan fetcher tidak tersentuh.
`requirements.txt` identik (`sentry-sdk==3.1.0`, `google-genai==3.9.0`),
tidak ada dependensi baru, tidak ada import baru di kode produk. Ini bukti
diff, bukan bukti suite penuh dijalankan ulang oleh saya.

## Terbukti / tidak terbukti

Terbukti lokal, dengan SDK asli:

- Root terwarisi ke fork, parenting benar pada batch tumpang tindih,
  termasuk batch lebih besar dari pool, span HTTP stdlib asli, kedua jenis
  exception, dua run bersamaan di level fungsi, jalur berurutan, dan
  conversation id di span tool.
- Kode terdeploy gagal pada pemeriksaan yang sama, jadi perbedaannya
  nyata.
- Scope tidak bocor ke thread pool yang dipakai ulang, dan scope thread
  run utuh sesudah batch dan sesudah exception.
- Idempotency, rate limit, dan dependensi tidak berubah (diff).

Tidak terbukti:

- Run produksi sesudah fix, tampilan pohon di UI Sentry, dan self time
  yang dihitung Sentry. Tidak ada deploy dan tidak ada run baru.
- Span model Google Gen AI asli. Hanya dibaca kodenya dan diganti span
  penanda di thread run; tidak ada panggilan Gemini.
- HTTP ke upstream asli. Yang dites integrasi stdlib asli ke `127.0.0.1`;
  TLS, redirect, dan retry produksi tidak terlatih.
- Suite penuh dan angka tes terakhir. Saya hanya menjalankan 6 tes span
  penulis dan 10 pemeriksaan saya.
- Perilaku di bawah sampling selain 1.0, SDK selain 3.1.0, atau bila
  `execute_tool_calls` dipanggil tanpa root aktif.

## Batas review ini

Ini review same-model: reviewer dan penulis fix adalah model yang sama,
jadi kesepakatan di sini bukan evaluasi independen manusia dan bukan bukti
independen. Yang memberi bobot hanya hal yang bisa diperiksa ulang: isi
SDK terinstal, diff, dan tes yang gagal di kode lama lalu lolos di kode
baru. Lokal bukan produksi: transport memori, DSN tidak valid, upstream
localhost, dan tidak ada yang dikirim ke Sentry. Keputusan sesudahnya: fix diterbitkan di branch terpisah sebagai
terverifikasi lokal saja, tanpa deploy atau run produksi tambahan.

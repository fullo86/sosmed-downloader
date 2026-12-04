# Hasil verifikasi revisi

Catatan revisi awal di bawah bersifat historis. Revisi terbaru **pilihan dan unduhan galeri, 2 Desember 2026** dicatat berikut ini.

## Revisi 2 Desember 2026 — pilihan dan unduhan galeri

- `frontend/src/stores/reels.ts`: `selected` menjadi satu-satunya state ID pilihan. Action `setSelected`/`toggleAll` dan getter turunan dipakai checkbox, highlight, penghitung, indeterminate dan download. Hasil `selected` API tidak disalin lagi; rentang diterapkan setelah scan dan saat nilainya benar-benar berubah.
- `ReelCard.vue`: checkbox dikontrol melalui `checked` dan action store, tanpa state checkbox lokal atau binding dua arah; tetap terpisah dari anchor dan menghentikan propagasi klik.
- `ReelsTable.vue`/`style.css`: toolbar sebelum galeri memuat Pilih semua serta **Unduh N Reel terpilih**, selalu terlihat/nonaktif saat kosong. Semua hasil sesi dipilih, bukan hanya viewport.
- Download mengirim snapshot `{ scanId, ids }` ke `POST /api/reels/download`, lalu membuka SSE batch yang dibuat. `DownloadProgress.vue` menampilkan status menunggu snapshot awal; MP4/ZIP dan pemulihan SSE tetap dipertahankan.

| Pemeriksaan revisi ini | Hasil |
| --- | --- |
| Backend `npm test` (menjalankan `npm run build` dahulu) | **45/45 lulus**, build TypeScript lulus |
| Frontend `npm test` | **26/26 lulus** |
| Frontend `npm run build` | Lulus, vue-tsc dan Vite |
| Backend `npm run test:ui` terhadap Vite dev `127.0.0.1:5173` | Lulus, Chromium/UI Vue asli dengan API simulasi |
| Backend `TEST_UI_URL=http://127.0.0.1:5174 npm run test:ui` terhadap Vite preview | Lulus terhadap hasil build produksi, API simulasi |

Bukti regresi browser: **226 kartu tetap ditampilkan saat rentang 1–20; 20 dicentang otomatis → Pilih semua menghasilkan 226 terpilih/highlight → klik lagi 0 → centang hanya nomor 3 dan 5 menghasilkan Unduh 2 Reel terpilih**. Request POST diverifikasi tepat `{ scanId: "session", ids: ["Code3", "Code5"] }`. Indeterminate benar, kartu terakhir di luar viewport ikut terpilih, checkbox tidak membuka tab, SSE tidak mereset pilihan, tautan ZIP batch tersedia setelah selesai. Perubahan rentang/tanggal dan scan baru tetap mengganti pilihan. Test service backend juga memastikan antrean hanya menerima Code3/Code5 dari 226 hasil.

Thumbnail 9:16, lazy loading, placeholder/fallback, responsif 2/3/4 kolom, 401 → koneksi → retry, metadata, snapshot expired dan reconnect SSE tetap lolos. Tidak ada unduhan Instagram nyata pada revisi ini; media/API pengujian memakai fixture. Tidak membuat ZIP source, mengubah `.env`, dependensi, atau kode scanner.

Lingkungan: Windows, Node.js v25.8.1, yt-dlp `2026.10.10.233141`, FFmpeg `N-124716-g054dffd133-20260531`. Chromium Playwright berhasil dipasang. Dependensi dan dua lockfile diperbarui. Revisi disimpan langsung di proyek, tanpa membuat ZIP source.

## Pengujian nyata — bukan simulasi

Perintah: `npm run test:live -- instagram` dari `backend`.

- Profil: `https://www.instagram.com/instagram/reels/`.
- Instagram dapat dijangkau, tetapi meminta login/verifikasi kepada Chromium publik.
- Hasil: HTTP **401** dengan pesan login/verifikasi; durasi sekitar **8,3 detik**.
- Tidak ada Reel nyata yang berhasil diverifikasi atau diunduh pada pengujian ini. Ini bukan bukti bahwa profil kosong atau fitur dapat membaca semua Reel akun.
- Cookies pengguna tidak digunakan untuk menghindari login wall. Kelengkapan daftar bergantung pada apa yang Instagram tampilkan kepada browser publik.

## Build dan simulasi

| Pemeriksaan | Hasil |
| --- | --- |
| `backend: npm run build` | Lulus, TypeScript NestJS |
| `frontend: npm run build` | Lulus, vue-tsc + Vite |
| `backend: npm test` | Pengujian unit, Chromium fixture dan integrasi API lulus |
| `frontend: npm test` | 4 pengujian store/pilihan lulus |
| `backend: npm run test:ui` | Lulus pada UI Vue asli dalam Chromium, respons API disimulasikan |

Cakupan simulasi:

- Beberapa putaran scroll dengan grid yang diganti/dihapus; semua shortcode terdahulu dipertahankan, deduplikasi dan urutan tetap benar.
- Host/shortcode invalid ditolak; URL dinormalisasi; varian path profil dan query tidak menimbulkan duplikasi.
- Akhir eksplisit vs berhenti tanpa item baru; kosong terkonfirmasi vs halaman tanpa hasil yang tidak pasti.
- 404, privat, login, HTTP 429, timeout total dan Chromium belum terpasang. Browser ditutup pada sukses/gagal; parsial mempertahankan hasil ketika login wall, 429 atau timeout.
- **75 hasil tetap menjadi 75 baris; rentang 1–20 hanya mencentang 20.** Mengubah rentang 20–22 mencentang tiga batas inklusif tanpa scan/API profil ulang.
- Beralih tanggal hanya meminta metadata sekali dari sesi yang sama; maksimum dua pembacaan bersamaan; cache mencakup kegagalan, termasuk request metadata bersamaan.
- Tanggal gagal tetap “Tidak tersedia”, tidak otomatis dicentang, dan dapat dipilih manual.
- Scan kedua ditolak selama permintaan pertama berjalan.
- Integrasi HTTP multipart/cookies, validasi/error `{statusCode,message}`, SSE, antrean dengan retry, file ID sama dilewati, endpoint MP4 dan ZIP berisi nama file yang benar.
- File unduhan pada integrasi adalah **byte fixture**, bukan MP4 dari Instagram. Pengujian ini memverifikasi alur, bukan decoding media atau akses unduh Instagram nyata.

## File yang direvisi/ditambah

- `README.md`, `VERIFICATION.md`.
- `backend/package.json`, `backend/package-lock.json`, `backend/.env.example`.
- `backend/src/common/utils.ts`.
- `backend/src/reels/profile-scanner.service.ts` (baru).
- `backend/src/reels/reels.service.ts`, `reels.controller.ts`, `reels.module.ts`, `dto/reels.dto.ts`.
- `backend/src/ytdlp/ytdlp.service.ts`.
- `backend/test/scanner.test.cjs`, `reels.test.cjs`, `download-api.test.cjs`, `ui-workflow.cjs`, `live-profile.cjs` (baru).
- `frontend/package.json`, `frontend/package-lock.json`.
- `frontend/src/stores/reels.ts`, `frontend/src/utils/selection.ts` (baru).
- `frontend/src/components/ScanForm.vue`, `ReelsTable.vue`, `DownloadProgress.vue`.
- `frontend/src/style.css`, `frontend/test/reels.test.ts` (baru).
- Output build lokal `backend/dist` dan `frontend/dist` diperbarui oleh build; `.env` pengguna tidak ditimpa.

## Kendala tersisa

1. Login wall, rate limit, lokasi/IP dan perubahan DOM Instagram dapat membatasi hasil browser publik. Tidak ada klaim bypass atau kelengkapan seluruh akun.
2. Metadata/unduhan individual tetap tergantung akses dan extractor yt-dlp, serta cookies yang sah jika diperlukan. FFmpeg diperlukan untuk MP4.
3. Tanggal awal bisa lama untuk profil besar: dua pekerja dan timeout 45 detik per item. Hasil gagal di-cache; buat sesi baru untuk mencoba ulang.
4. Sesi di memori, satu backend lokal; restart/kedaluwarsa memerlukan scan baru.
5. Audit npm setelah instalasi: backend **14 advisory (9 moderate, 5 high)** dan frontend **3 moderate** pada dependensi/tooling. `npm audit fix` non-breaking backend tidak menyelesaikannya. Pembaruan major dependensi lama tidak dipaksakan karena di luar revisi alur scan; jangan mengekspos aplikasi ke jaringan publik.

## Lanjutan 1 Desember 2026 — pemulihan progres unduhan

Pemeriksaan awal menemukan alur scan/metadata/unduhan sudah diimplementasikan dan seluruh tes sebelumnya lulus (13 backend, 4 frontend). Tidak ditemukan roadmap terpisah atau task bertanda belum selesai. Tidak ada database/Sequelize, models, associations, migrations atau seeders; sesi dan antrean memang di memori. Direktori ini bukan repository Git, sehingga diff sesi sebelumnya tidak dapat direkonstruksi; dokumen dan kode yang ada menjadi acuan.

Milestone lanjutan menuntaskan pemulihan progres setelah koneksi terputus tanpa mengubah stack, penyimpanan sesi, atau alur scan:

- Endpoint `GET /api/progress/:batchId/snapshot` mengembalikan `{ rows }` dengan `Cache-Control: no-store`, validasi UUID, dan 404 jika batch hilang. Path MP4/cookies tidak ikut dikirim.
- SSE yang terputus memeriksa snapshot, lalu menyambung kembali dengan backoff 1–15 detik. Probe dibatasi 5 detik. Kegagalan jaringan/503 tidak disamakan dengan sesi berakhir.
- Snapshot final menyelesaikan UI tanpa membuka SSE lagi. Snapshot tidak valid tidak menggantikan baris terakhir.
- Hanya 404 terkonfirmasi yang menandai batch kedaluwarsa/hilang: kontrol dibuka kembali, hasil/pilihan scan dipertahankan, dan tautan MP4/ZIP batch lama disembunyikan. ZIP juga tetap mensyaratkan seluruh baris terminal dan setidaknya satu file sukses/dilewati.
- Cleanup menghentikan SSE, timer retry dan probe saat sesi diganti/store di-dispose; respons terlambat dari sesi yang sudah ditutup diabaikan.

| Pemeriksaan terbaru | Hasil |
| --- | --- |
| `backend: npm test` (termasuk build) | **13 lulus**, termasuk regresi scanner dan integrasi snapshot/SSE/MP4/ZIP |
| `frontend: npm test` | **16 lulus**: 7 store/rentang + 9 SSE/pemulihan |
| `frontend: npm run build` | Lulus, vue-tsc + Vite |
| `backend/test/ui-workflow.cjs` di Chromium | Lulus; Vue asli, API simulasi, Vite sementara di `127.0.0.1:5174` ditutup sesudah tes |

Uji browser mempertahankan 75 baris, pilihan inklusif, satu scan/satu enrichment, serta MP4/ZIP; kemudian menguji stream terputus + snapshot 404, snapshot final `skipped`, dan SSE 503 yang berhasil disambung ulang. Tidak ada pengunduhan media Instagram nyata pada lanjutan ini. Hasil uji live di bagian awal adalah hasil historis, bukan pengujian ulang pada tanggal ini. Audit dependensi tidak diulang; tidak ada dependensi/lockfile atau `.env` pengguna yang diubah.

File lanjutan: `backend/src/progress/progress.controller.ts`, `backend/test/download-api.test.cjs`, `backend/test/ui-workflow.cjs`, `frontend/src/composables/useSSE.ts`, `frontend/src/stores/reels.ts`, `frontend/src/components/DownloadProgress.vue`, `frontend/test/reels.test.ts`, `frontend/test/sse.test.ts`, `README.md`, `VERIFICATION.md`, dan `PROGRESS.md`. Output build lokal diperbarui oleh perintah build.

## Revisi 1 Desember 2026 — login manual dan profil Chromium persisten

### Implementasi

- Scan publik tanpa login tetap menjadi percobaan pertama. Jika meminta login/verifikasi dan profil aplikasi sudah ada, lakukan satu fallback memakai sesi browser itu. Tidak ada fallback untuk menghindari 429/akun privat.
- `POST /api/instagram/connect` membuka **Chromium headed** pada Windows. Pengguna menyelesaikan login/verifikasi di Instagram sendiri. Backend tidak membaca isian kredensial dan tidak mengotomasi login/MFA/CAPTCHA.
- Profil khusus `%LOCALAPPDATA%\Reelrange Studio\chromium-profile` berada di luar source. Preferensi profil baru menonaktifkan password manager. Aplikasi tidak mengimpor/mengekspor cookies.txt browser; file tersebut tetap khusus yt-dlp.
- `POST /api/instagram/finish` menutup jendela login dan menyimpan profil sebelum retry. `GET /api/instagram/status` membantu UI menangani jendela yang ditutup/timeout, tanpa mengklaim login berhasil atau mengirim cookie/path/kredensial.
- UI mempertahankan profil/range/unggahan cookies saat retry. 401 dan hasil parsial `login_required` menampilkan tombol koneksi kembali.
- Lock eksklusif aplikasi (`wx`) diambil sebelum Chromium dibuka. Uji awal menunjukkan native lock Chromium saja tidak cukup pada lingkungan Windows ini; **lock aplikasi telah ditambahkan dan diuji dari proses Node kedua**, yang kini ditolak dengan 409. Lock asing/tidak jelas tidak dibersihkan otomatis; pemulihan crash konservatif dijelaskan di README.
- State in-process juga mencegah scan dan login menggunakan profil bersamaan. Cleanup/timeout/shutdown menutup browser sebelum melepas lock. Public + fallback berbagi satu deadline scan. Hasil parsial digabung/dideduplikasi saat verifikasi, pembatasan, penutupan browser atau timeout.

### Pengujian yang benar-benar dijalankan

| Pemeriksaan | Hasil |
| --- | --- |
| `backend: npm run build` dan `npm test` | Build lulus; **23 tes lulus** |
| `frontend: npm run build` | vue-tsc + Vite lulus |
| `frontend: npm test` | **22 tes lulus** |
| `backend/test/ui-workflow.cjs` di Chromium | Lulus; UI Vue asli, API disimulasikan, server Vite sementara di `127.0.0.1:5174` ditutup setelah tes |
| `backend: npm run test:live -- instagram` | Jaringan Instagram nyata; **401 login/verifikasi**, durasi **10.070 ms**. Exit code 1 memang menunjukkan scan publik terhalang, bukan hasil sukses |

`backend/test/instagram.test.cjs` menjalankan Chromium persisten sungguhan, termasuk **jendela login terlihat (`headless:false`)**, tetapi seluruh halaman Instagram pada tes ini dipenuhi dengan **fixture lokal melalui routing Playwright**. Tidak ada kredensial akun nyata. Cookie fixture menggunakan masa berlaku eksplisit agar persistensinya bisa diverifikasi setelah close/reopen dan instance service baru.

Cakupan tambahan:

- Login diperlukan → headed browser → aksi login fixture → close → retry memakai cookie persisten → 75 Reel/20 pilihan → perubahan range indeks/tanggal dari sesi scan yang sama tanpa navigasi ulang.
- Prioritas jalur publik walaupun profil persisten ada; expired kembali 401 tanpa loop.
- Pemakaian profil dari proses Node kedua ditolak; lock sendiri dilepas setelah launch gagal; lock asing dipertahankan.
- Browser login ditutup pengguna, timeout login, scan melewati deadline, browser scan ditutup, verifikasi ulang dan rate limit setelah penemuan; browser/lock dibersihkan dan hasil parsial tetap ada.
- Endpoint Instagram HTTP nyata pada server NestJS fixture dan status tanpa rahasia.
- UI: 401 → tombol koneksi → retry dengan multipart profil/range/cookies tetap sama; range/metadata/checkbox tanpa scan ulang; MP4/ZIP/SSE dan pemulihan progres sebelumnya tetap lulus; expired menampilkan tombol koneksi lagi.

### Verifikasi manual yang masih diperlukan

1. Jalankan backend/frontend pada desktop Windows, masukkan profil publik milik sendiri/berizin dan range.
2. Bila login diperlukan, klik **Hubungkan Instagram**, lalu login dan selesaikan verifikasi **sendiri di jendela Instagram**. Jangan mengirim kredensial kepada aplikasi/asisten.
3. Klik **Coba scan lagi**. Pastikan jendela login ditutup, profil/range/cookies masih sama, dan scan memakai akses yang Instagram izinkan.
4. Ubah range tanpa scan ulang; bandingkan baris/checkbox. Tutup/restart backend normal dan ulangi scan untuk mengecek sesi browser nyata bertahan.
5. Jika Instagram tetap meminta verifikasi/rate limit, berhenti sesuai status; cek hasil parsial jika ada. Keberhasilan membaca seluruh akun/unduhan nyata **belum terbukti**.

Tidak ada login Instagram nyata, bypass verifikasi, atau unduhan media nyata pada revisi ini. `test:live` di atas menguji jalur publik saja. Build dan fixture tidak menggantikan langkah manual tersebut. Tidak ada dependensi, lockfile npm, atau `.env` pengguna yang diganti.

File implementasi baru: `backend/src/reels/instagram-browser.service.ts`, `backend/src/reels/instagram.controller.ts`. File terkait yang direvisi: scanner/module Reels, lifecycle `backend/src/main.ts`, `.env.example`, store/API client/form Vue, tes backend/frontend/UI, README dan catatan progres. yt-dlp, antrean unduhan, format SSE, MP4/ZIP dan arsitektur sesi scan tetap dipertahankan.

## Revisi scanner — batch terlambat dan konfirmasi akhir

Perubahan langsung pada folder proyek; tanpa ZIP source. Implementasi lama menghitung idle setelah penantian singkat dan hanya mencoba parent `main` ketika dokumen tidak panjang. Ini bisa melewatkan container grid serta menghentikan penantian batch terlalu dini.

- Helper DOM `backend/src/reels/scanner-page.ts` mencari leluhur kartu dengan overflow vertikal dan tinggi yang benar-benar dapat digulir, lalu fallback ke dokumen. Kartu terakhir dibawa ke viewport sebelum menggulir target tersebut.
- Set shortcode dan Map hasil tetap mengakumulasi kartu lintas virtualisasi. Snapshot membedakan tautan terlihat, tautan saat ini di DOM, dan jumlah shortcode unik yang pernah ditemukan.
- Log per putaran berisi target, posisi/tinggi sebelum–sesudah, viewport, jumlah tautan/shortcode, loading/perubahannya, pergerakan/perubahan grid, idle, waktu tunggu, dan penanda putaran terputus. Log tidak memuat URL, isi halaman, cookie, token, atau kredensial.
- `SCAN_BATCH_GRACE_MS` baru (default 9.000 ms) menambah waktu tunggu dasar (default 3.000 ms). Transisi loading/perubahan grid memperpanjang tenggang; loading aktif tidak dihitung idle, tetapi tetap tunduk deadline total. Tidak memakai `networkidle`.
- Hanya marker akhir/kosong eksplisit tanpa loading yang dapat menghasilkan `complete: true`. Stagnasi, timeout, login/verifikasi, dan HTTP 429 tetap dibedakan. Hasil parsial menampilkan **“Ditemukan X Reel. Daftar mungkin belum lengkap.”** beserta alasan berhenti.
- Sesi Chromium persisten, fallback publik→sesi, rentang/pilihan, metadata, yt-dlp, antrean dan unduhan tidak diubah. `.env` pengguna dan dependensi/lockfile tidak ditimpa.

### Pengujian revisi

| Pemeriksaan | Hasil |
| --- | --- |
| `backend: npm test` (termasuk `npm run build`) | **29 tes lulus**, TypeScript backend lulus |
| `frontend: npm test` | **22 tes lulus** |
| `frontend: npm run build` | vue-tsc + Vite lulus |
| `backend/test/ui-workflow.cjs`, Vite sementara di `127.0.0.1:5174` | Lulus; server ditutup setelah tes |

Simulasi baru menjalankan Chromium sungguhan dengan halaman fixture lokal:

1. Batch baru muncul **2,6 detik setelah scroll dokumen**, tanpa spinner; batch ditemukan dan kartu lama yang dihapus tetap tercatat.
2. Grid dalam **container overflow** ketika dokumen juga panjang; event scroll container memicu loading **2,3 detik** (melewati beberapa jendela tunggu pendek), lalu batch baru ditemukan. Log membuktikan target container, pergerakan scroll, dan idle tetap nol selama loading.
3. Spinner berhenti pada 700 ms, batch baru muncul pada 1.100 ms; tenggang setelah transisi mencegah berhenti prematur.
4. Scroll dan isi grid sama-sama tidak berubah: hasil parsial, bukan akhir; log hanya metrik, tidak mengandung nilai rahasia fixture.
5. Spinner terus aktif dengan marker akhir di halaman: berhenti karena deadline, bukan klaim lengkap.
6. Verifikasi identitas setelah Reel ditemukan mengalahkan marker akhir dan mempertahankan hasil parsial.

Regresi lain tetap lulus: HTTP 429/login/timeout, virtualisasi/deduplikasi, Chromium persisten dan lock, 75 baris dengan hanya 20 terpilih, perubahan range tanpa scan ulang, metadata, SSE/pemulihan progres, MP4 dan ZIP. UI asli juga memverifikasi teks jumlah/ketidaklengkapan yang baru.

Tidak ada login, scan profil, atau pengunduhan Instagram nyata pada revisi ini. Simulasi membuktikan penanganan batch lambat dan regresi alur lokal, bukan kelengkapan seluruh akun Instagram.

## Revisi 2 Desember 2026 — galeri dan thumbnail Reel

### Implementasi

- `frontend/src/components/ReelsTable.vue` kini menampilkan grid, bukan tabel. `ReelCard.vue` berisi thumbnail 9:16, nomor, checkbox berarea klik 48×48px dan tautan tab baru yang terpisah. Container query menghasilkan 2/3/4 kolom menurut lebar panel.
- Scanner membaca media dari anchor shortcode terkait: `img.currentSrc`, `srcset`, `src`, atribut `data-src`, `data-lazy-src`, `data-original`, `data-original-src`, pasangan lazy srcset, picture/source, video poster dan CSS background. Observer memantau atribut lazy dan event load. Map berdasarkan shortcode mempertahankan urutan, memperbarui URL baru, dan tidak menghapus gambar lama karena kartu berikutnya masih kosong.
- Field `thumbnail` diteruskan lewat NestJS dan Pinia. Vue memakai native lazy loading/async decoding serta `no-referrer`; error gambar menjadi placeholder **Pratinjau tidak tersedia**. Tautan Instagram tetap tersedia.
- Tombol **Ambil pratinjau** hanya pada kartu tanpa gambar yang dapat ditampilkan. Endpoint sesi per item memakai yt-dlp metadata, bukan MP4; antrean bersama metadata berkonkurensi dua, cache promise per sesi mencakup gagal dan request bersamaan. Respons thumbnail hanya memperbarui gambar yang cocok, tidak menyentuh pilihan manual atau rentang. Respons sesi lama diabaikan.
- Vue mengirim `deferMetadata=true`: scan tanggal mengembalikan galeri dahulu, kemudian endpoint metadata memperbarui tanggal/pilihan. API tanpa flag tetap kompatibel dengan perilaku tanggal sebelumnya.
- Tidak mengubah dependensi, lockfile, `.env`, profil Chromium pengguna, atau alur unduhan. Tidak membuat ZIP source.

### Pengujian yang benar-benar dijalankan

| Pemeriksaan | Hasil |
| --- | --- |
| Backend `npm test`, termasuk `npm run build` | **44 lulus**, TypeScript NestJS lulus |
| Frontend `npm test` | **25 lulus** |
| Frontend `npm run build` | vue-tsc + Vite lulus |
| `backend/test/ui-workflow.cjs`, Vite sementara `127.0.0.1:5174` | Lulus; Vue/Chromium asli, API dan gambar fixture |
| `backend/test/live-profile.cjs instagram` + `TEST_UI_URL` | Scan Instagram dan gambar CDN **nyata**; 12 kartu, **12 gambar berhasil dimuat**, 0 gagal |

Cakupan unit/integrasi/fixture:

1. Thumbnail matched per shortcode ketika kartu dihapus, muncul kembali, atau berubah urutan; URL baru mengganti lama, kosong tidak menimpa. Chromium memilih `currentSrc` 2x, bukan `src` fallback. Lazy/srcset/picture/poster/background dibaca dengan benar.
2. **226 kartu** tetap tersedia dengan **Code1–Code20** dicentang pada rentang 1–20; rentang 20–22 inklusif, tanggal, pilihan manual dan jumlah terpilih tetap berfungsi.
3. Gambar valid terdekode, URL 403/expired dan gambar kosong menghasilkan placeholder. Klik gambar membuka URL Reel pada tab baru tanpa mengubah pilihan; klik area label checkbox tidak membuka tab.
4. Rasio 9:16 dan 4/3/2 kolom diverifikasi pada viewport 1440/1024/390px; ponsel tidak overflow. Ratusan URL gambar tidak dimuat sekaligus.
5. Tidak ada yt-dlp thumbnail massal saat scan. Ambil satu pratinjau berhasil; satu gagal tidak menghilangkan kartu, pilihan atau tautan. Cache/deduplikasi/konkurensi dua dan penolakan ID di luar sesi diuji.
6. Multipart enam field termasuk `deferMetadata` dan thumbnail respons HTTP diuji. Galeri tersedia saat enrichment tanggal masih menunggu. Regresi login manual fixture, profil persisten/lock, parsial, SSE/reconnect, MP4 dan ZIP tetap lulus.

Satu tes URL tujuan lintas origin awalnya gagal karena redirect sintetis Playwright mencapai DNS `example.test`. Fixture kini menavigasi langsung ke URL tujuan uji agar sepenuhnya terisolasi dari jaringan; tidak melonggarkan klasifikasi URL produksi. Suite lengkap dijalankan ulang dan lulus.

### Bukti nyata dan batas klaim

- Profil publik: `https://www.instagram.com/instagram/reels/`, tanpa login/cookies atau profil browser pengguna. Percobaan terakhir sekitar **5.320 ms**, termasuk pemuatan galeri.
- **12 Reel ditemukan, 12 URL thumbnail dari DOM, 12/12 gambar CDN berhasil terdekode** (`HTMLImageElement.complete` dan `naturalWidth > 0`) pada komponen galeri Vue asli setelah kartu digulir ke viewport.
- Hasil scan nyata diteruskan ke UI melalui routing respons `/api/reels/scan` pada test browser; **item dan gambar bukan fixture**, request gambar CDN tidak dicegat. Transport NestJS sendiri diverifikasi terpisah pada integrasi HTTP fixture, bukan server produksi yang sedang digunakan pengguna.
- Scan berhenti dengan `complete:false`, `reason:login_required`. Peringatan parsial dipertahankan. Ini **bukan** bukti membaca seluruh profil atau keberhasilan scan nyata 226 item; kasus 226 diuji dengan simulasi.
- Tidak mengunduh MP4 Instagram atau melakukan login nyata. Fallback yt-dlp thumbnail, metadata tanggal dan unduhan/ZIP baru diverifikasi dengan fixture pada revisi ini. URL CDN masih dapat kedaluwarsa; placeholder/link dan pengambilan pratinjau terbatas tetap diperlukan.

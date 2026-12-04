# Reelrange Studio

Aplikasi lokal untuk mengarsipkan Reel Instagram **milik sendiri atau yang sudah mendapat izin pemilik**. Masukkan `@username` atau URL profil publik, lalu klik **Scan Reels**. NestJS membuka `https://www.instagram.com/<username>/reels/` menggunakan Playwright Chromium (headless), membaca kartu grid, dan menggulir halaman. **Jalur publik tanpa login selalu dicoba dahulu.** Jika terhalang login/verifikasi, Anda dapat menghubungkan profil Chromium khusus aplikasi dengan login manual di jendela terlihat. yt-dlp tetap digunakan untuk metadata individual dan MP4, melalui `child_process.spawn` dengan array argumen, tanpa shell.

## Instalasi dan menjalankan di Windows

Gunakan Node.js LTS 22.12+ atau lebih baru. Pasang alat unduhan dari PowerShell:

```powershell
winget install --id yt-dlp.yt-dlp -e
winget install --id Gyan.FFmpeg -e
```

Buka terminal baru agar PATH diperbarui, lalu periksa:

```powershell
node --version
npm --version
yt-dlp --version
ffmpeg -version
```

Terminal pertama (ubah path jika lokasi proyek berbeda):

```powershell
Set-Location "D:\project\Reelrange-Studio\backend"
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
npm ci
npx playwright install chromium
npm run start:dev
```

**Jalankan instalasi Chromium dari folder backend**, bukan frontend. Ini terpisah dari instalasi paket npm; ulangi setelah memperbarui Playwright. `npm install` juga bisa dipakai untuk pemasangan/pembaruan dependensi; `npm ci` menggunakan lockfile secara persis. `.env` yang sudah ada tidak perlu ditimpa.

Terminal kedua:

```powershell
Set-Location "D:\project\Reelrange-Studio\frontend"
npm ci
npm run dev
```

Buka **http://localhost:5173**, sesuai `FRONTEND_ORIGIN`. API hanya mendengarkan di `127.0.0.1:3000`. Jika mengganti port API, sesuaikan proxy di `frontend/vite.config.ts`. Jangan membuka API lokal ini ke internet; sesi tidak memiliki autentikasi pengguna.

## Cara menggunakan

1. Masukkan `@username`, `username`, atau `https://www.instagram.com/username/`. URL tab `/username/reels/` juga diterima. Username divalidasi dahulu; URL navigasi dibentuk kembali dari username tersebut.
2. Pilih **Nomor urut** (dimulai dari 1) atau **Tanggal unggah**, lalu isi kedua batas. Batas awal dan akhir **inklusif**.
3. Klik **Scan Reels**. Status muncul di atas galeri, dan scan kedua dinonaktifkan selama permintaan berjalan. Nomor mengikuti urutan kemunculan grid, termasuk postingan disematkan; bukan jaminan urutan tanggal.
4. **Seluruh hasil selalu ditampilkan.** Jika ditemukan 226 Reel dan rentang 1–20, galeri berisi 226 kartu dengan 20 item pertama dicentang. Grid berisi dua kolom di layar kecil, tiga/empat menurut lebar panel. Klik gambar 9:16 membuka Reel asli di tab baru; checkbox terpisah tidak membuka tautan. Ubah mode atau rentang sesudah scan untuk menerapkan ulang centang tanpa scan profil ulang. Perubahan rentang menggantikan pilihan manual sebelumnya.
5. Mode tanggal menampilkan galeri terlebih dahulu, kemudian melengkapi `upload_date` lewat yt-dlp dengan maksimal dua pembacaan sekaligus, lalu menyimpan metadata dalam sesi. Beralih dari nomor ke tanggal mengambil metadata yang belum diminta tanpa membuka ulang profil. Pembacaan pertama bisa memakan waktu, tergantung jumlah Reel dan akses Instagram. Kegagalan individual tetap ditampilkan sebagai **Tidak tersedia**, tidak otomatis dicentang oleh tanggal, tetapi tetap boleh dicentang manual. Hasil gagal juga di-cache sampai sesi baru.
6. Sesuaikan checkbox, lalu klik **Unduh N Reel terpilih** di toolbar atas galeri, di samping **Pilih semua**. Tombol selalu terlihat dan nonaktif bila pilihan kosong. Pilih semua mencakup seluruh hasil scan, termasuk kartu di luar viewport; klik lagi mengosongkan pilihan. Sebagian pilihan ditandai indeterminate. Checkbox, highlight, penghitung dan request unduhan membaca satu state ID di Pinia; pilihan manual tidak direset oleh thumbnail atau progres. MP4 final tersimpan pada `downloads/username/YYYYMMDD_shortcode.mp4` dengan konfigurasi bawaan. `DOWNLOAD_DIR` relatif dihitung dari direktori kerja backend. ID yang sudah mempunyai file final tidak diunduh lagi.
7. Progres, kecepatan, retry dan status dilewati diterima melalui SSE. Saat koneksi putus, aplikasi memeriksa snapshot dan menyambung ulang otomatis dengan jeda 1–15 detik; kontrol tetap terkunci selama batch masih aktif. Jika batch tidak ditemukan karena kedaluwarsa/backend restart, UI dibuka kembali dan tautan batch lama disembunyikan. MP4 final di disk tidak dihapus. Gunakan **Simpan MP4** untuk file individual. Setelah antrean selesai, **Download semua sebagai ZIP** berisi file sukses dan file yang dilewati dalam batch itu. Jika semua gagal, ZIP tidak tersedia. ZIP di aplikasi tetap tersedia; tidak ada ZIP source proyek.

**Pratinjau:** scanner membaca `currentSrc`, `srcset`, `src`, atribut lazy-load yang ada, picture/poster/background di dalam kartu shortcode yang sama. Thumbnail yang baru muncul dilengkapi tanpa menukar urutan grid; thumbnail kosong tidak menimpa yang sudah ditemukan. Gambar menggunakan lazy loading browser. URL kosong/gagal/kedaluwarsa menjadi **Pratinjau tidak tersedia**, dengan tautan Reel tetap aktif. **Ambil pratinjau** meminta yt-dlp hanya untuk kartu tersebut, tidak mengunduh MP4 atau memperkaya semua item. Permintaan berbagi antrean dua pekerja dan cache metadata per sesi (termasuk gagal), tanpa mereset pilihan manual. Buat sesi scan baru untuk mengulang kegagalan yang sudah di-cache.

### Cookies dan alternatif manual

- `cookies.txt` Netscape bersifat opsional, maksimal 1 MiB, berasal dari sesi Anda yang memang mempunyai izin. Alternatifnya isi `COOKIES_PATH` dengan path lokal. Aplikasi tidak meminta kata sandi.
- Cookies **hanya dipakai yt-dlp untuk metadata/unduhan**, tidak dimasukkan ke Chromium. Jika Instagram meminta login pada browser publik, unggahan cookies tidak akan membuka akses scan profil.
- **Gunakan daftar tautan Reel** tetap tersedia sebagai alternatif: satu URL individual per baris. Shortcode dideduplikasi, urutan pertama dipertahankan, username dipakai sebagai folder tujuan. Daftar manual tidak mengklaim telah memindai seluruh profil.

### Hubungkan Instagram di Windows

1. Jalankan backend dan frontend seperti di atas pada desktop Windows Anda (bukan Windows service tanpa desktop interaktif). Isi profil publik dan rentang, lalu **Scan Reels**.
2. Jika Instagram meminta login/verifikasi, status dan tombol **Hubungkan Instagram** muncul, termasuk jika sebagian Reel sudah ditemukan.
3. Klik **Hubungkan Instagram**. Backend membuka **Chromium Playwright yang terlihat** ke halaman login Instagram. Masukkan kredensial dan selesaikan verifikasi **sendiri di jendela Instagram**, bukan di aplikasi. Tidak ada login otomatis, pengisian kata sandi, penyelesaian CAPTCHA/MFA, atau penilaian otomatis bahwa login sudah berhasil.
4. Setelah selesai, kembali ke Reelrange dan klik **Coba scan lagi**. Aplikasi menutup jendela login terlebih dahulu agar profil disimpan, lalu memindai memakai username, mode/rentang dan file cookies yang masih terisi. Menutup jendela browser sendiri juga ditangani; tombol retry tetap tersedia. Retry membuat sesi scan baru; mengubah rentang pada hasil yang sudah ada **tidak** membuka profil ulang.
5. Scan tetap mencoba jalur publik dahulu. **Hanya bila jalur publik meminta login**, profil browser tersimpan dipakai sekali untuk membuka tab Reels akun publik yang dapat Anda akses. Jika sesi tetap meminta verifikasi, scan berhenti dan tombol koneksi muncul lagi. Pada rate limit, hentikan dan tunggu; aplikasi tidak mengulang otomatis atau berpindah sesi untuk menghindari 429.
6. Hasil sebelum pembatasan/timeout/gangguan dipertahankan dengan peringatan **mungkin belum lengkap**. Jangan menganggap jumlah hasil sama dengan seluruh Reel akun.

**Penyimpanan dan keamanan sesi**

- Profil khusus berada di `%LOCALAPPDATA%\Reelrange Studio\chromium-profile`, **di luar source proyek**. Bukan profil Chrome/Edge pribadi dan tidak disertakan dalam ZIP hasil unduhan.
- Aplikasi tidak meminta, membaca, merekam atau mengirim isian username/password login. Password manager dinonaktifkan saat profil baru diinisialisasi. Chromium menyimpan cookie/token dan data sesi Instagram secara lokal; profil ini tetap **sensitif seperti sesi login**, jangan dibagikan atau dimasukkan ke Git.
- Profil tersimpan dapat digunakan sesudah backend restart, tetapi login tetap dapat kedaluwarsa/dicabut Instagram. `profileAvailable` hanya berarti folder profil ada, **bukan** login sudah terverifikasi.
- **cookies.txt tetap terpisah dan khusus yt-dlp.** Aplikasi tidak mengekspor cookie browser ke yt-dlp dan tidak mengimpor cookies.txt ke Chromium. Metadata/MP4 mungkin tetap memerlukan cookies.txt yang sah walaupun scan browser berhasil.
- Jendela login ditutup otomatis setelah 10 menit secara default. Scan publik + fallback sesi berbagi satu batas waktu scan, bukan masing-masing mendapat batas baru.
- State operasi dan lock file eksklusif `.reelrange-profile.lock` mencegah dua scan/jendela aplikasi membuka profil yang sama, **termasuk dari dua proses backend**. Konflik menghasilkan 409. Native lock Chromium juga tidak dihapus/dilewati. Gunakan satu proses backend; **Coba scan lagi** menutup jendela login sebelum scan memakai profil.
- Shutdown normal (`Ctrl+C`) menutup browser dan melepas lock. Jika backend dihentikan paksa/crash, aplikasi secara konservatif menolak lock tersisa daripada menghapusnya otomatis.

**Pemulihan lock setelah crash, hanya jika diperlukan:** tutup seluruh backend dan jendela Chromium **milik Reelrange**, pastikan prosesnya sudah benar-benar berhenti melalui Task Manager. Baca pemilik lock:

```powershell
$profileDir = Join-Path $env:LOCALAPPDATA "Reelrange Studio\chromium-profile"
$lock = Join-Path $profileDir ".reelrange-profile.lock"
Get-Content -LiteralPath $lock
```

Hanya setelah memastikan tidak ada proses yang memakai profil (PID di lock juga bukan bukti tunggal karena PID dapat digunakan ulang), hapus **file lock aplikasi itu saja**:

```powershell
Remove-Item -LiteralPath $lock
```

Jangan hapus profil, cookie, native lock Chromium, atau mematikan semua Chrome/Edge pribadi. Bila browser masih berjalan, jangan menghapus lock; tutup browser/proses pemiliknya dahulu.

## Kelengkapan dan penanganan kegagalan

**Kelengkapan bergantung pada Reel yang Instagram tampilkan kepada browser publik atau sesi yang Anda hubungkan.** Aplikasi tidak menjamin menemukan semua Reel akun dan tidak melewati login, verifikasi, akses privat, atau pembatasan Instagram.

- Tautan diambil dari kartu grid profil, hostname dan shortcode diperiksa, lalu URL dinormalisasi ke `https://www.instagram.com/reel/<shortcode>/`. Tautan root `/reel/`, `/reels/`, dan `/<username>/reel/` didukung.
- Hasil digabung bertahap dengan deduplikasi shortcode; kartu lama yang dihapus dari DOM tidak menghapus hasil sebelumnya.
- Scanner mencari leluhur kartu yang benar-benar dapat digulir (atau scroll dokumen), membawa kartu terakhir ke viewport, lalu memeriksa pergerakan posisi/tinggi dan perubahan grid. Log ringkas per putaran hanya berisi metrik: target, posisi/tinggi scroll, viewport, tautan terlihat/di DOM, shortcode unik/baru, loading/perubahannya, pergerakan grid, idle, dan waktu tunggu. Tidak mencatat URL, teks halaman, cookie, token, atau kredensial.
- Tiap guliran menunggu shortcode baru atau perubahan loading, dengan tenggang tambahan untuk batch lambat. Loading aktif tidak dihitung idle; loading yang tak kunjung selesai tetap dibatasi deadline scan.
- Scan berhenti pada penanda akhir eksplisit, beberapa putaran tanpa Reel baru, atau batas waktu total. Diamnya grid atau posisi paling bawah **tidak dianggap bukti akhir**. Hasil tanpa akhir terkonfirmasi diberi peringatan **mungkin belum lengkap**.
- Hasil parsial menampilkan **“Ditemukan X Reel. Daftar mungkin belum lengkap.”** disertai alasan berhenti; login/verifikasi dan HTTP 429 tetap dibedakan dari stagnasi/timeout.
- Profil kosong hanya dinyatakan terkonfirmasi bila ada penanda kosong dan identitas profil. Tidak menemukan tautan saja bukan bukti profil kosong.
- Jika sudah ditemukan Reel sebelum login wall, 429, timeout, atau gangguan browser, respons tetap sukses dengan **hasil parsial dan alasan**. Jika belum ada hasil, API mengembalikan error yang sesuai.
- Browser scan selalu ditutup melalui `finally`; jendela login sengaja tetap terbuka sampai retry, ditutup pengguna, timeout login, atau shutdown.

| Kondisi tanpa hasil | HTTP / tindakan |
| --- | --- |
| Profil tidak ditemukan | 404 |
| Akun privat | 403; scan publik tidak bisa membaca akun privat |
| Login/verifikasi diperlukan | 401; Hubungkan Instagram → login manual → Coba scan lagi, atau gunakan daftar tautan |
| Profil browser sedang digunakan | 409; selesaikan jendela login/tunggu scan, tutup backend lain; lihat pemulihan lock jika crash |
| Dibatasi Instagram | 429; hentikan permintaan dan tunggu, jangan scan berulang-ulang |
| Batas waktu total | 504 |
| Chromium belum terpasang | 503; `npx playwright install chromium` dari backend |
| Grid tidak dapat dipastikan / koneksi browser gagal | 502; bukan profil kosong |

Pilihan opsional di `backend/.env` (default juga berlaku jika tidak diisi):

```dotenv
SCAN_TIMEOUT_MS=120000
SCAN_SCROLL_WAIT_MS=3000
SCAN_BATCH_GRACE_MS=9000
SCAN_IDLE_ROUNDS=5
INSTAGRAM_LOGIN_TIMEOUT_MS=600000
```

Timeout scan mencakup peluncuran browser, navigasi, dan seluruh guliran pada jalur publik + fallback sesi, bukan login manual atau enrichment yt-dlp. Batas konfigurasi: total scan 1–600 detik, waktu tunggu perubahan grid 0,1–10 detik ditambah tenggang batch 0,1–60 detik (default total 12 detik sebelum satu putaran tanpa aktivitas dinilai idle), 2–20 putaran idle, serta login manual 1 detik–30 menit. Perubahan grid/loading memberi tenggang baru; loading aktif, scroll yang bergerak, atau grid yang berubah tidak dihitung idle. Peluncuran profil persisten dibatasi maksimal 15 detik dan navigasi awal jendela login 30 detik. yt-dlp metadata dibatasi 45 detik per proses; unduhan dibatasi 30 menit per percobaan. Tidak ada retry metadata otomatis yang menghapus item.

## Antrean dan sesi

p-queue membatasi dua unduhan paralel tanpa Redis. Waktu mulai setiap percobaan dijadwalkan dengan jeda acak 2–5 detik. Setiap unduhan mempunyai satu percobaan awal dan maksimal dua retry. File diproses di direktori sementara lalu dipindah ke lokasi final. Jeda tidak menjamin bebas rate limit. Enrichment metadata memakai antrean terpisah dengan konkurensi dua.

Jalankan satu proses backend untuk satu pengguna lokal. Antrean, scan, cache metadata dan progres ada di memori. Restart membatalkan sesi/antrean, tetapi MP4 final tetap ada. Sesi scan berlaku satu jam sejak scan selesai; batch/SSE/tautan file dan ZIP berlaku satu jam setelah batch selesai. Cookie unggahan dibersihkan setelah sesi kedaluwarsa dan pekerja terkait selesai. Proses yang dihentikan paksa bisa menyisakan direktori `reels-scan-*`, `reelrange-*` atau `.partial-*` di TEMP/folder unduhan.

## Kontrak API

| Metode | Endpoint | Data / hasil |
| --- | --- | --- |
| GET | `/api/instagram/status` | `state`, `message`, `profileAvailable`; tanpa kredensial, cookie atau path lokal. Bukan bukti login berhasil. |
| POST | `/api/instagram/connect` | Tanpa kredensial/body; buka profil Chromium khusus dalam mode terlihat. Konflik operasi/profil: 409. |
| POST | `/api/instagram/finish` | Tutup jendela login dan simpan profil sebelum retry; tidak menutup scan aktif. |
| POST | `/api/reels/scan` | Multipart `profile`, `mode=index/date`, `from`, `to`, `links`, `cookies`, `deferMetadata=true/false` opsional. Hasil: `scanId`, `user`, **semua** `items` (termasuk `thumbnail`), `selected`, `complete`, `reason`, `warning`, `metadataUnavailable`. Vue mengirim `deferMetadata=true` agar galeri muncul sebelum enrichment tanggal; default API tetap menunggu metadata tanggal. |
| POST | `/api/reels/scans/:scanId/metadata` | Lengkapi metadata yang belum diminta; hasil `items`, `metadataUnavailable`. Cache dipakai, tidak membuka profil. |
| POST | `/api/reels/scans/:scanId/items/:shortcode/thumbnail` | Pratinjau satu Reel dalam sesi: `{ id, thumbnail }`. Cache/antrean dibagi dengan metadata tanggal; gagal individual menghasilkan thumbnail kosong, bukan scan gagal. Tidak menerima URL/path dari klien. |
| POST | `/api/reels/scans/:scanId/range` | JSON `mode`, `from`, `to`; semua item dan pilihan baru dari sesi yang sama. Mode tanggal melengkapi metadata. UI menerapkan rentang lokal dan memakai endpoint metadata saat perlu. |
| POST | `/api/reels/download` | JSON `scanId`, `ids` (shortcode dari hasil scan); hasil `batchId`. |
| GET | `/api/progress/:batchId` | SSE snapshot seluruh progres, termasuk saat menyambung kembali. |
| GET | `/api/progress/:batchId/snapshot` | JSON `{ rows }`, tanpa cache/path lokal/cookies; HTTP 404 bila batch tidak ada. Dipakai untuk pemulihan koneksi SSE. |
| GET | `/api/reels/:batchId/files/:shortcode` | MP4 sukses/dilewati yang tercatat dalam batch, tanpa menerima path dari klien. |
| GET | `/api/reels/:batchId/zip` | ZIP streaming dari batch yang selesai. |

Error tetap berbentuk `{ "statusCode": 429, "message": "..." }`. Profil kosong terkonfirmasi adalah respons sukses dengan `items: []`, `complete: true`, `reason: "empty"`. Hasil parsial mempunyai `complete: false` dan `warning`. Saat startup yt-dlp dan FFmpeg diperiksa; mulai ulang backend setelah memperbaiki instalasi/PATH. Metadata tetap bisa dicoba jika hanya FFmpeg yang belum tersedia, tetapi unduhan memerlukan keduanya.

## Build dan pengujian

```powershell
Set-Location "D:\project\Reelrange-Studio\backend"
npm run build
npm test

Set-Location "D:\project\Reelrange-Studio\frontend"
npm run build
npm test
```

Uji UI asli dalam Chromium dengan API simulasi (frontend harus sedang berjalan):

```powershell
Set-Location "D:\project\Reelrange-Studio\backend"
npm run test:ui
```

Uji jalur publik Instagram nyata, terpisah dari simulasi, **tanpa mengunduh media atau membuka profil login tersimpan**:

```powershell
Set-Location "D:\project\Reelrange-Studio\backend"
npm run test:live -- instagram
```

Untuk sekaligus memverifikasi gambar CDN nyata terdekode pada galeri Vue yang sedang berjalan, set `$env:TEST_UI_URL = "http://localhost:5173"` sebelum perintah live. Skrip meneruskan hasil scan nyata ke UI melalui routing respons API; gambar CDN tidak disimulasikan. Hapus variabel sesudahnya dengan `Remove-Item Env:TEST_UI_URL`. Pengujian ini tidak memakai profil login tersimpan atau mengunduh MP4.

Lihat [PROGRESS.md](PROGRESS.md) untuk titik lanjut terbaru dan [VERIFICATION.md](VERIFICATION.md) untuk hasil nyata vs simulasi, daftar revisi, dan kendala yang masih ada. `npm audit` masih melaporkan advisory pada dependensi lama; pembaruan major NestJS/archiver tidak dipaksakan dalam revisi ini. Jangan menjalankan `npm audit fix --force` tanpa meninjau breaking changes.

## Struktur

- `backend/src/reels/profile-scanner.service.ts`: Chromium, observasi grid, scroll, hasil parsial dan klasifikasi halaman.
- `backend/src/reels/instagram-browser.service.ts`, `instagram.controller.ts`: login manual terlihat, profil persisten, lifecycle/timeout dan lock lintas proses.
- `backend/src/reels/reels.service.ts`: validasi rentang, sesi, cache metadata dan pilihan.
- `backend/src/ytdlp`: subprocess metadata dan MP4; `queue`: retry/deduplikasi; `progress`: SSE.
- `frontend/src`: form, seluruh hasil galeri (`ReelsTable.vue` + `ReelCard.vue`), satu state pilihan Pinia, status scan dan progres/MP4/ZIP.
- `backend/test`: fixture browser, integrasi API/antrean/ZIP, UI dan uji jaringan nyata; `frontend/test`: store dan pilihan rentang.

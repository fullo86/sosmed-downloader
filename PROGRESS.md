# Titik lanjut project

Terakhir diperbarui: **2 Desember 2026**.

## Posisi saat melanjutkan

- Project existing: backend NestJS/TypeScript, frontend Vue/Pinia/Vite/Tailwind, Playwright, yt-dlp/FFmpeg, p-queue dan SSE.
- Alur scan publik/manual, semua hasil galeri gambar, pilihan rentang indeks/tanggal, cache metadata, antrean/retry/deduplikasi, MP4 dan ZIP sudah selesai dan diuji.
- Sesi/cache/antrean ada di memori. Tidak ada database atau Sequelize; jangan menambahkan models/migrations/seeders hanya karena instruksi pemeriksaan generik.
- Riwayat percakapan sebelumnya dan roadmap awal tidak tersedia dalam konteks lanjutan. `README.md`, `VERIFICATION.md`, kode dan tes menjadi acuan. Tidak ditemukan task coding setengah selesai yang tercatat. Direktori bukan repository Git.

## Milestone lanjutan — selesai

**Pemulihan progres saat koneksi putus atau batch hilang.**

- [x] API snapshot tanpa cache dan tanpa path/cookies lokal.
- [x] Bedakan 404 batch hilang dari gangguan sementara jaringan/5xx.
- [x] Reconnect SSE dengan backoff, timeout probe, serta cleanup timer/request.
- [x] Pulihkan progres final dari snapshot tanpa mengantrekan unduhan ulang.
- [x] Saat batch hilang, buka kontrol dan sembunyikan tautan lama, tanpa menghapus hasil/pilihan scan atau MP4 di disk.
- [x] Tes backend 13/13, frontend 16/16, build keduanya, serta alur UI Chromium dengan API simulasi.

Detail bukti dan file yang berubah: [VERIFICATION.md](VERIFICATION.md).

## Milestone sesi Instagram persisten — selesai

- [x] Jalur publik tetap dicoba dahulu; fallback sesi hanya setelah login/verifikasi diperlukan.
- [x] Tombol **Hubungkan Instagram** membuka Chromium terlihat untuk login/verifikasi manual, tanpa aplikasi membaca kredensial.
- [x] Profil khusus di `%LOCALAPPDATA%\Reelrange Studio\chromium-profile`, password manager profil baru nonaktif.
- [x] **Coba scan lagi** menutup browser login dan memakai ulang isian profil/range/cookies; profil browser dapat dipakai setelah backend restart.
- [x] Lock file eksklusif sebelum membuka profil, termasuk lintas proses; native lock Chromium tidak dilewati.
- [x] Tangani pengguna menutup browser, timeout login/scan, sesi expired, rate limit, dan hasil parsial.
- [x] Pertahankan cookies.txt untuk yt-dlp, tautan manual, metadata/range/checkbox, SSE, MP4 dan ZIP.
- [x] Build backend/frontend, 23 tes backend, 22 tes frontend, dan alur UI Chromium dengan API fixture.
- [x] Uji Instagram publik nyata: `@instagram` tetap HTTP 401, sekitar 10,07 detik.

## Milestone galeri dan thumbnail — selesai

- [x] Kartu 9:16, dua/tiga/empat kolom menurut panel, nomor dan checkbox 48px terpisah dari tautan Reel.
- [x] Pencocokan thumbnail berdasarkan shortcode, currentSrc/srcset/src/lazy-load/picture/poster/background; lengkapi kartu yang muncul lagi tanpa menghapus thumbnail lama dengan nilai kosong.
- [x] Lazy loading, placeholder URL kosong/gagal/expired dan tombol ambil pratinjau per item; yt-dlp dibatasi dua dengan cache sesi bersama metadata.
- [x] Galeri muncul sebelum enrichment tanggal; pratinjau tidak mereset pilihan manual.
- [x] 226 kartu/20 pilihan, tanggal, hasil parsial, SSE, MP4 dan ZIP lolos regresi.
- [x] Build backend/frontend; **44 tes backend, 25 tes frontend**, UI Chromium simulasi lulus.
- [x] Scan publik nyata `@instagram`: **12 Reel, 12 thumbnail asli berhasil terdekode di galeri Vue**. Hasil parsial `login_required`, bukan seluruh profil. Respons UI dirutekan dari hasil scan nyata; CDN tidak disimulasikan.

## Milestone pilihan dan unduhan galeri — selesai

- [x] Satu state ID pilihan Pinia untuk checkbox terkontrol, highlight, penghitung, pilih semua/indeterminate dan payload download.
- [x] Pilih semua mencakup 226 hasil termasuk di luar viewport; klik kedua menjadi 0.
- [x] Toolbar atas selalu menampilkan **Unduh N Reel terpilih**, nonaktif saat kosong.
- [x] Pilihan manual bertahan; rentang hanya diterapkan setelah scan atau perubahan rentang, bukan render/thumbnail/SSE.
- [x] Uji Chromium memilih hanya nomor 3 dan 5: tombol Unduh 2 Reel terpilih, POST berisi tepat scanId dan Code3/Code5, SSE dan ZIP tersedia.
- [x] Build keduanya lulus; **45 tes backend, 26 tes frontend**, UI simulasi lulus terhadap Vite dev dan build produksi.

## Titik berikutnya

Login Instagram nyata belum dilakukan karena harus diselesaikan pemilik akun sendiri. Ikuti **Hubungkan Instagram → login/verifikasi manual → Coba scan lagi** pada README, lalu cek hasil profil publik yang Anda miliki/berizin. Pengujian otomatis memakai profil dan cookie **fixture**, bukan akun pengguna.

Langkah berikutnya yang masih terbuka adalah **uji metadata/MP4 Instagram nyata menggunakan konten milik sendiri/berizin yang dapat diakses**, termasuk pemeriksaan hasil media melalui FFmpeg. Ini belum terbukti oleh byte fixture dan tidak boleh dinyatakan selesai berdasarkan tes simulasi.

Login wall/rate limit tetap batas akses, bukan task bypass. Sesi scan/antrean masih tidak tahan restart; **profil browser** kini persisten. Advisory dependensi yang tercatat sebelumnya tetap perlu ditinjau secara terpisah tanpa `audit fix --force` atau migrasi major otomatis.

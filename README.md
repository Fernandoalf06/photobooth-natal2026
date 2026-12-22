# Photobooth Natal 2026 | GKOI Maranatha

Aplikasi desktop dan web offline untuk operasional photobooth acara Natal **GKOI Maranatha** (`"TERANG DI TENGAH KEGELAPAN"`, Yohanes 1:15). Dibangun menggunakan **React 19 + TypeScript + Vite 6 + HTML5 Canvas 2D (300 DPI)**, backend lokal **Node.js ESM** tanpa dependensi eksternal, dan dikemas menjadi aplikasi desktop portabel Windows (`.exe`) dengan **Electron**.

## Fitur Utama

- **100% Offline**: Font (`Fraunces`, `Playfair Display`, `Plus Jakarta Sans`), logo, renderer bingkai, suara hitung mundur, dan penyimpanan lokal semuanya berjalan tanpa koneksi internet.
- **10 Bingkai Natal 4R (300 DPI)**:
  - **5 Bingkai 1 Foto Besar** (`#1` s/d `#5`, shortcut tombol `1` sampai `5`): Landscape `1800x1200 px` & Portrait `1200x1800 px`.
  - **5 Bingkai Kolase Potong Tengah** (`#6` s/d `#10`, shortcut tombol `6` sampai `0`): 1 lembar 4R berisi 2 strip (`600x1800 px` kiri & kanan) lengkap dengan garis pandu potong tipis dan tanda potong atas-bawah.
  - Mendukung mode **Semua Slot Beda** (`6 Foto` untuk bingkai `#6, #7, #8, #10` dan `8 Foto` untuk `#9`) serta mode **Duplikat Kiri = Kanan** (`3 / 4 Foto`) lewat tombol 1-klik.
- **Atur Posisi & Zoom Foto di Dalam Bingkai**:
  - Tarik (*drag*) foto langsung pada pratinjau bingkai untuk menggeser posisi.
  - Putar *scroll mouse* pada slot foto atau gunakan slider presisi (**Zoom 100% s/d 300%**, **Geser Kiri/Kanan**, **Geser Atas/Bawah**, dan tombol **Reset Posisi**).
  - Hasil cetak 300 DPI dan file tersimpan akan persis mengikuti posisi dan zoom yang diatur operator.
- **3 Sumber Pengambilan Foto**:
  - **Kamera Live** (webcam, HP via Iriun/Camo, atau kamera DSLR/mirrorless via capture card USB) lengkap dengan hitung mundur (`Instan`, `3 dtk`, `5 dtk`), suara beep/shutter, mode cermin, shortcut `Spasi`, dan mode ambil beruntun.
  - **Watch Folder DSLR** (pemantauan folder otomatis lewat Server-Sent Events untuk software tether seperti digiCamControl / EOS Utility).
  - **Upload Manual** (drag-and-drop atau pilih banyak foto sekaligus).
- **Modal Pratinjau Cetak & Kontrol Kuota 4R**:
  - Pratinjau lembar cetak **4R (`102 x 152 mm` / `4 x 6 in`)** atau **Katalog A4** sebelum dicetak.
  - Daftar printer Windows otomatis (`getPrintersAsync()`), pengatur jumlah cetak (*copies*), pilihan **Isi Penuh / Borderless (Fill)** vs **Utuh (Fit)**, tombol **Cetak via Dialog Windows**, **Cetak Cepat (Langsung)**, dan **Buka Preview PDF**.
  - Penghitung sisa kertas (default `100` lembar), koreksi kertas macet/batal cetak, riwayat sesi untuk cetak ulang/unduh, dan auto-save foto hasil (`output/framed/`) maupun foto asli (`output/raw/`).
- **Identitas & Katalog Dinamis**:
  - Nama gereja, tema Natal, ayat Alkitab, tanggal acara, serta logo gereja & panitia dapat diedit langsung dari tab **Pengaturan & Katalog**.
  - Dilengkapi fitur **Cetak Lembar Katalog (A4)** bernomor `#1` s/d `#10` (termasuk bingkai custom) untuk diletakkan di meja pendaftaran tamu.
- **QR Code Download Softfile via Google Drive (Paket Rp15.000 vs Rp20.000)**:
  - Pilihan paket langsung di Studio: **Cetak Saja (`Rp15.000`)** atau **Cetak + Softfile QR (`Rp20.000`)** (harga dapat diubah di Pengaturan).
  - Terintegrasi dengan **Google Apps Script Web App (`Code.gs`)** sekali pasang (tombol **Salin Script**, **Lihat Kode**, **Unduh Code.gs**, dan **Uji Koneksi Drive** tersedia di Pengaturan), membuat folder shareable unik per sesi berisi hasil 300 DPI + seluruh foto asli, dan menampilkan QR Code siap scan di HP customer.
  - Dilengkapi tombol **Upgrade QR** & **Ringkasan Transaksi Acara** di tab **Riwayat & Kuota**, serta input link Google Drive manual sebagai cadangan.
- **Sistem 3 Operator: Halaman Pelayan `/kasir` (HP/Tablet) & Antrean Real-Time**:
  - Aplikasi desktop otomatis menyajikan Web App lokal (PWA-ready) di alamat `http://<IP-Laptop>:3026/kasir` untuk HP atau tablet operator pelayan customer dalam 1 Wi-Fi atau Hotspot HP yang sama (tanpa cloud & tanpa install APK).
  - Alur 3 langkah di `/kasir`: **Input Nama & Paket** > **Pilih Bingkai (pratinjau langsung)** > **Pembayaran QRIS (gambar statis) atau Cash** dengan tombol konfirmasi manual.
  - Order yang sudah dikonfirmasi langsung masuk ke **Antrean Kasir** di layar Studio laptop secara real-time (lengkap dengan notifikasi suara chime & badge jumlah antrean). Klik **Proses di Studio** untuk otomatis memuat nama pelanggan, paket, dan bingkai.
  - **QR Softfile Google Drive otomatis dikirim ke HP `/kasir`**: setelah foto paket **+ Softfile QR** disimpan/dicetak di laptop, aplikasi mengunggah otomatis di latar belakang tanpa menutup layar operator dengan pop-up, lalu memunculkan banner real-time **QR Siap** (+ tombol permanen **QR Softfile**) di HP pelayan.
  - **Ekspor Laporan Acara Offline** (di tab **Rekap Kas** `/kasir` maupun **Riwayat & Kuota** laptop): mendukung **Excel (`.csv` UTF-8)**, **Cetak / Simpan PDF** ber-kop GKOI Maranatha + tanda tangan panitia, dan **Salin Laporan WhatsApp** 1-klik.
  - Mendukung **PIN 4 digit opsional** (nonaktif secara default, dapat diaktifkan dari tab Pengaturan), **Rekap Pembayaran QRIS vs Cash**, serta tombol **Bersihkan Data Uji Coba** di tab Pengaturan sebelum hari-H.
- **Impor Bingkai Custom PNG Transparan (Buatan Graphic Designer)**:
  - Graphic designer cukup mengekspor desain **PNG transparan** (`1200x1800 px` Portrait/Strip atau `1800x1200 px` Landscape @ 300 DPI, lubang foto dilubangi transparan 100%, margin aman minimal `40 px`).
  - Aplikasi otomatis mendeteksi lubang foto transparan, mendukung koreksi koordinat manual, langsung tampil di galeri Studio, mendukung Pan & Zoom, dan ikut tercetak di lembar Katalog A4 tanpa perlu build ulang `.exe`.

## Stack Teknologi

- **Frontend**: React 19, TypeScript 5.7, Vite 6, CSS murni (CSS Variables), HTML5 Canvas 2D API, `@fontsource/*`, Inline SVG kustom.
- **Backend Lokal**: Node.js ESM (`http`, `fs`, `path`, `child_process`, Server-Sent Events) tanpa dependency npm tambahan.
- **Desktop Packaging**: Electron + `electron-builder` (Windows Portable `.exe` x64).

## Cara Menjalankan

### 1. Mode Desktop Portabel Windows (`.exe`)
1. Pastikan **Node.js 20+** terpasang jika ingin membangun dari source code.
2. Jalankan perintah build:
   ```bash
   npm install
   npm run dist:win
   ```
   *(Pada Windows tanpa sertifikat code signing, jalankan `$env:CSC_IDENTITY_AUTO_DISCOVERY = 'false'; npm run dist:win` di PowerShell.)*
3. File hasil build berada di `release/Photobooth-Natal-2026-GKOI-Maranatha.exe`.
4. Saat `.exe` dijalankan, folder **`Photobooth-Natal-2026-Data`** akan otomatis dibuat tepat di sebelah file `.exe` untuk menyimpan:
   - `data/state.json` (pengaturan acara, kuota kertas, riwayat sesi)
   - `output/framed/` (hasil bingkai 300 DPI)
   - `output/raw/` (foto asli per slot)
   - `watch-folder/` (folder tethering kamera DSLR)

### 2. Mode Web Lokal (Tanpa Electron)
```bash
npm install
npm run build
npm start
```
Lalu buka `http://127.0.0.1:3026` di browser (atau klik dua kali `Mulai-Photobooth.bat` di Windows).

### 3. Mode Development
Jalankan pada 2 terminal:
```bash
npm run dev:server
npm run dev:client
```

## Cara Menggunakan iPhone 15 Pro Max Sebagai Kamera Wireless (`/kamera`)

Tidak perlu sewa DSLR atau install aplikasi webcam berbayar. Operator kamera dapat langsung memakai kamera asli iPhone 15 Pro Max (Smart HDR, tanpa kabel) lewat Wi-Fi/Hotspot lokal yang sama:
1. Di laptop, buka tab **Pengaturan & Katalog** > bagian **Kamera HP / iPhone 15 Pro Max (`/kamera`)**.
2. Scan QR berwarna merah dari kamera iPhone untuk membuka `http://<IP-Laptop>:3026/kamera` di Safari.
3. Layar iPhone otomatis menampilkan nama pelanggan, bingkai pilihan, panduan orientasi (**Tegak/Portrait** atau **Mendatar/Landscape**), dan progres slot secara real-time.
4. Gunakan tombol **Ambil 1 Foto (Kamera Asli iPhone)** atau **Pilih & Kirim Banyak Foto (Galeri)** untuk mengirim 6/8 pose berurutan ke Studio laptop (otomatis dikonversi dari HEIC ke JPEG `2400 px` yang tajam dan ringan).
5. **Opsional Action Button iPhone 15 Pro Max**: buka **Panduan iOS Shortcut (Action Button)** di Pengaturan laptop untuk menghubungkan endpoint `POST /api/camera/upload` langsung ke tombol fisik di sisi iPhone.

## Cara Menghubungkan HP/Tablet Pelayan (`/kasir`)

1. Hubungkan laptop operator dan HP/Tablet pelayan ke **Wi-Fi gereja atau Hotspot HP yang sama**.
2. Saat Windows menampilkan pop-up **Windows Defender Firewall** ketika aplikasi dibuka, centang **Private networks** lalu klik **Allow access** agar HP/Tablet dapat mengakses port `3026`.
3. Di laptop, buka tab **Pengaturan & Katalog** > bagian **Halaman Pelayan (/kasir), QRIS & PIN**.
4. Unggah gambar **QRIS pembayaran** Anda (serta aktifkan PIN 4 digit jika diperlukan) lalu klik **Simpan Pengaturan**.
5. Scan QR alamat `/kasir` dari kamera HP/Tablet pelayan (atau buka URL yang tertera di Chrome/Safari). Pilih **Tambahkan ke Layar Utama / Add to Home Screen** agar tampil penuh seperti aplikasi.

## Pengaturan Printer Borderless (EPSON L3150 / Canon SELPHY)

Agar hasil cetak 4R penuh sampai ujung kertas tanpa border putih:
1. Buka **Settings Windows** > **Bluetooth & devices** > **Printers & scanners**.
2. Pilih printer (misalnya **EPSON L3150 Series**) > **Printing preferences**.
3. Atur **Document Size** ke `4 x 6 in (102 x 152 mm)`, centang **Borderless**, dan pilih **Paper Type** `Photo Paper Glossy`.
4. Klik **Apply** lalu **OK**. Pastikan juga layanan **Print Spooler** Windows berstatus *Running*.

## Struktur Folder

```text
photobooth-natal2026/
  electron/
    main.cjs            # Proses utama Electron, izin kamera, IPC print & dialog folder
    preload.cjs         # Bridge aman contextBridge ke frontend
  server/
    index.mjs           # Server HTTP lokal offline, SSE Watch Folder, penyimpanan sesi & kuota
  public/logos/         # Logo default GKOI Maranatha & Panitia HBG 2026
  build/                # Ikon aplikasi Windows (.ico & .png)
  src/
    components/         # Komponen UI (Studio, HistoryQuota, SettingsCatalog, PrintPreviewModal, FrameCanvas, TopBar)
    frames/             # Definisi & Canvas 2D renderer 10 bingkai Natal 300 DPI
    utils/              # Client API, helper cetak 4R/A4, synthesizer suara Web Audio
    styles.css          # Design tokens & layout responsif
    types.ts            # Tipe data TypeScript
    global.d.ts         # Deklarasi bridge window.electronAPI
  Mulai-Photobooth.bat  # Launcher web lokal Windows
```

## Lisensi & Catatan

Dibuat khusus untuk pelayanan **Perayaan Natal 2026 GKOI Maranatha** (Panitia Hari Besar Gereja). Folder `output/`, `data/`, `watch-folder/`, dan `release/` sengaja dikecualikan di `.gitignore` agar foto jemaat dan file biner besar tidak ikut terunggah ke repositori publik.

# Kalender Konten Workspace

Kalender Konten menggabungkan jadwal campaign aktif dan arsip yang tersedia pada sesi pengguna. Campaign di Sampah tidak ditampilkan. Kalender tidak lagi menggunakan daftar konten standalone (`data.content`) sebagai sumber.

- **Official:** data `content_plans` memakai **jadwal upload**, bukan tanggal produksi atau deadline tugas. Konten rutin tanpa campaign juga dapat dijadwalkan. Ide tanpa tanggal tetap tersimpan pada tab **Tabel Official**.
- Tugas Feed/Carousel atau Reels lama tetap tampil dengan label **Deadline produksi (lama)**. Tombol **Lengkapi konten** menghubungkan tugas ke record editorial. Setelah terhubung, hanya jadwal upload record tersebut yang tampil, sehingga tidak ada duplikat. Tugas dan deadline aslinya tidak diubah.
- **Influencer:** tanggal upload booking yang valid. Tanggal visit dan jam visit tidak digunakan sebagai jadwal upload.
- Pencocokan campaign memakai ID. Booking legacy tanpa ID hanya dipakai bila nama campaign cocok secara unik. Satu jadwal dihitung sekali.

Filter jenis dan campaign diterapkan bersama pada jumlah bulanan, label tanggal, dan detail harian. Bulan awal serta Hari ini memakai WIB. Klik tanggal menampilkan seluruh jadwalnya pada panel kanan (di bawah kalender pada HP). Data yang berubah melalui state workspace otomatis dihitung ulang.

Tombol **Buka campaign** membuka tab Jadwal Konten Campaign yang memakai sumber editorial yang sama. Campaign arsip hanya dapat dibaca. Script dan caption merupakan teks biasa; aplikasi tidak menjalankan HTML dari Notion atau input pengguna.

## Pengelolaan konten

- **Kalender Konten → Tambah konten** menyimpan judul, brand/campaign, PIC, tanggal produksi, jadwal upload dan jam WIB, platform, format, pilar, tujuan, script, caption, CTA, kebutuhan produksi, produk/outlet, promo, file final, link posting, dan catatan pengukuran.
- Jika campaign dipilih, brand mengikuti campaign. Tanpa campaign, brand dipilih sendiri. Pilar dapat diketik sesuai brand. Format terpisah dari platform. Satu record berlaku untuk satu jadwal; buat record terpisah untuk platform yang tayang berbeda waktu.
- Status: Ide → Produksi → Editing → Review → Siap tayang → Terbit, dengan Revisi bila diperlukan. Status dan tanggal adalah pencatatan editorial, bukan publikasi otomatis ke media sosial.
- Owner/Admin/Member dapat membuat, mengedit, dan menghapus konten aktif. Viewer hanya membaca. Seluruh operasi dibatasi workspace oleh RLS dan RPC, termasuk brand, campaign, PIC, tugas, dan file GDrive. Backlog privat tidak dapat dihubungkan anggota. Edit/hapus memerlukan versi terkini untuk mencegah saling menimpa.
- Pilih file GDrive atau LOKAL dari **FILE BERSAMA** tanpa menyalin file. File LAN menggunakan ID dan izin sementara baru saat dibuka; token akses tidak disimpan dalam konten. Menghapus konten tidak menghapus file atau tugas.
- Tab tabel menyediakan seluruh ide Official, termasuk yang belum dijadwalkan. Kalender menggabungkan Official/Influencer dan filter brand, campaign, PIC, status, serta pencarian. Data editorial diperbarui saat jendela aktif kembali dan tiap 30 detik selama halaman terbuka.

## Aktivasi

Terapkan `20261212090000_content_planning.sql` pada database tujuan sebelum deploy. Jika migrasi belum ada, aplikasi tetap membuka kalender lama dan menampilkan pesan bahwa pengelolaan konten belum diaktifkan. Pembuatan record dinonaktifkan sampai tabel tersedia. Development lokal tanpa Supabase menyimpan data demo di browser.

Migrasi ini tidak mengimpor data Notion, tidak memindahkan file, dan tidak menjadwalkan publikasi otomatis. Board produksi dan impor ZIP/CSV Notion merupakan tahap berikutnya; tampilan tabel/form mengikuti struktur yang telah ditinjau.

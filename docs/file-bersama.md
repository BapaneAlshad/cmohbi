# FILE BERSAMA

Menu Tools → FILE BERSAMA menggabungkan antarmuka LOKAL dan GDRIVE. Keduanya tetap menyimpan file pada lokasi asalnya. Pilihan sumber dan tampilan daftar/grid diingat per akun dan workspace pada browser tersebut.

- **LOKAL** memakai Storage LAN kantor yang sudah terpasang, izin workspace berumur pendek, dan transfer langsung ke PC. Sampah 30 hari dan pemulihan Super Admin tetap tersedia.
- **GDRIVE** memakai akun workspace yang dihubungkan melalui Tools → Setting. Foto/video/audio, PDF, DOC/DOCX, XLS/XLSX/XLSM, PPT/PPTX, TXT/CSV, serta ZIP/RAR/7Z didukung. Ukuran maksimal tetap 50 GB/file. Dokumen dan arsip diunduh sebagai attachment, bukan dirender sebagai halaman aplikasi.
- **Tambah file** membuka modal tujuan tanpa folder, folder yang sudah ada, atau folder baru. Folder baru terbentuk ketika unggahan pertama berhasil. Pencarian dan kategori mencakup seluruh folder pada sumber terpilih; klik folder/breadcrumb untuk menjelajah.
- Antrean menyimpan tujuan setiap file ketika ditambahkan. Beralih tab penyimpanan tetap membiarkan transfer berjalan. Progres, batal, dan coba lagi tersedia. Antrean tidak dipersistenkan dan berhenti ketika halaman ditutup; browser menampilkan peringatan saat masih ada transfer. File yang sudah berhasil tetap tersimpan.
- Viewer dapat melihat dan mengunduh. Anggota aktif dapat menambah dan menghapus. Pengaturan koneksi dan pemulihan Sampah LOKAL tetap untuk Super Admin. Kompresi hanya tersedia di GDRIVE melalui companion yang sudah dihubungkan.

Tidak ada perubahan skema database atau pemindahan file. Rilis harus membawa perubahan frontend dan API Drive bersama, karena validasi upload dan sinkronisasi Drive kini mendukung dokumen/arsip. ID view lama `tools-lan`, `tools-drive`, dan `tools` tetap kompatibel; sidebar hanya menampilkan FILE BERSAMA.

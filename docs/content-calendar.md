# Kalender Konten Workspace

Kalender Konten menggabungkan jadwal campaign aktif dan arsip yang tersedia pada sesi pengguna. Campaign di Sampah tidak ditampilkan. Kalender tidak lagi menggunakan daftar konten standalone (`data.content`) sebagai sumber.

- **Official:** tugas campaign dengan jenis Feed/Carousel atau Reels dan deadline valid. Tanggalnya sama dengan kalender di dalam campaign.
- **Influencer:** tanggal upload booking yang valid. Tanggal visit dan jam visit tidak digunakan sebagai jadwal upload.
- Pencocokan campaign memakai ID. Booking legacy tanpa ID hanya dipakai bila nama campaign cocok secara unik. Satu jadwal dihitung sekali.

Filter jenis dan campaign diterapkan bersama pada jumlah bulanan, label tanggal, dan detail harian. Bulan awal serta Hari ini memakai WIB. Klik tanggal menampilkan seluruh jadwalnya pada panel kanan (di bawah kalender pada HP). Data yang berubah melalui state workspace otomatis dihitung ulang.

Tombol **Buka campaign** membuka tab Jadwal Konten Campaign; campaign arsip tetap dalam mode baca saja. Penambahan dan perubahan jadwal dilakukan di campaign sesuai izin akun. Tidak ada penambahan izin database, tabel baru, atau pemindahan data jadwal.

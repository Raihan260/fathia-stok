-- Toko kedua untuk gamis dewasa.
--
-- Inilah alasan seluruh perubahan 0010–0016 dikerjakan: gamis dewasa dijual
-- dari dua toko yang berbagi satu gudang. Sampai migrasi ini dijalankan,
-- strukturnya sudah sanggup menampungnya tapi tokonya sendiri belum ada.
--
-- Trigger `stok_untuk_lokasi_baru` membuatkan baris stok untuk seluruh ukuran
-- gamis dewasa di toko yang baru ini, dimulai dari nol.

update lokasi
   set nama = 'Toko 1'
 where jenis = 'toko'
   and nama = 'Toko'
   and kategori_id = (select id from kategori where slug = 'gamis-dewasa');

insert into lokasi (kategori_id, nama, jenis, urutan)
select id, 'Toko 2', 'toko', 2 from kategori where slug = 'gamis-dewasa';

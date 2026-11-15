-- Nama sebenarnya dua toko gamis dewasa: Cideng dan Metro.
--
-- "Toko 1" dan "Toko 2" cuma label sementara saat strukturnya dibangun. Nama
-- yang dipakai sehari-hari di tokonya adalah nama tempatnya, dan itu yang
-- harus muncul di layar — nomor urut menuntut orang mengingat mana yang satu
-- dan mana yang dua.
--
-- Hanya nama yang berubah. Id lokasinya tetap, jadi seluruh stok, nota, dan
-- riwayat mutasi yang sudah menunjuk ke toko ini tidak tersentuh sama sekali.

update lokasi set nama = 'Cideng'
 where jenis = 'toko' and nama = 'Toko 1'
   and kategori_id = (select id from kategori where slug = 'gamis-dewasa');

update lokasi set nama = 'Metro'
 where jenis = 'toko' and nama = 'Toko 2'
   and kategori_id = (select id from kategori where slug = 'gamis-dewasa');

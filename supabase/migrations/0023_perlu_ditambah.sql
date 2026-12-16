-- Daftar barang yang perlu ditambah, dihitung dari catatan yang sudah ada.
--
-- Selama ini aplikasinya tahu dua hal secara terpisah: berapa yang keluar
-- (transaksi_item) dan berapa yang tersisa (stok). Yang belum pernah dilakukan
-- adalah membagi yang kedua dengan yang pertama. Padahal pembagian itulah yang
-- menjawab satu-satunya pertanyaan yang benar-benar perlu dijawab tiap minggu:
-- mana yang akan habis duluan.
--
-- Tidak ada tabel baru dan tidak ada kolom baru. Fungsi ini hanya membaca.
--
-- Dua angka "cukup berapa hari", bukan satu, karena tindakannya dua:
--
--   cukup_toko  — sisa di rak toko dibagi laju jualnya. Menjawab "kapan rak
--                 ini kosong", dan itu menentukan barang mana yang muncul.
--   cukup_total — rak ditambah gudang. Menjawab "apakah gudang masih bisa
--                 menutupi", dan itu menentukan apakah cukup diambil dari
--                 gudang atau memang harus dipesan lagi.
--
-- Barang yang tidak laku sama sekali dalam jendela waktunya tidak ikut, walau
-- stoknya nol. Stok nol pada barang yang tidak dicari siapa pun bukan masalah
-- yang perlu diselesaikan hari ini, dan memasukkannya akan menenggelamkan yang
-- benar-benar mendesak.
--
-- SECURITY INVOKER: isinya cuma tabel yang memang sudah boleh dibaca oleh
-- siapa pun yang login, jadi tidak ada alasan menjalankannya dengan wewenang
-- pemilik.

create or replace function public.perlu_ditambah(
  p_lokasi_id uuid,              -- toko yang sedang dibuka
  p_hari      int default 30,    -- jendela penghitungan laju jual
  p_horizon   int default 14     -- dianggap mendesak kalau tidak cukup sekian hari
)
returns table (
  varian_id   uuid,
  kode        text,
  nama        text,
  ukuran      text,
  terjual     int,      -- pcs selama p_hari terakhir, di toko ini saja
  sisa_toko   int,
  sisa_gudang int,
  cukup_toko  numeric,  -- hari; 0 berarti raknya sudah kosong
  cukup_total numeric   -- hari, kalau isi gudang ikut dihitung
)
language sql
stable
security invoker
set search_path = ''
as $$
  with par as (
    select p_lokasi_id                                    as toko,
           greatest(1, least(coalesce(p_hari, 30), 365))  as hari,
           greatest(1, least(coalesce(p_horizon, 14), 365)) as horizon
  ),
  -- Gudang tidak diminta sebagai parameter: satu kategori hanya punya satu,
  -- dan menebaknya di sini lebih aman daripada mengandalkan pemanggil
  -- mengirim gudang yang benar. Untuk gamis dewasa, dua tokonya memang
  -- berbagi gudang yang sama ini.
  gudang as (
    select g.id
      from public.lokasi t
      join public.lokasi g
        on g.kategori_id = t.kategori_id and g.jenis = 'gudang'
     where t.id = (select toko from par)
     limit 1
  ),
  -- Penjualan toko INI saja. Kalau dua toko berbagi gudang, laju jual masing-
  -- masing berbeda, dan menjumlahkannya akan menyuruh toko yang sepi memesan
  -- sebanyak toko yang ramai.
  jual as (
    select ti.varian_id, sum(ti.jumlah)::int as terjual
      from public.transaksi_item ti
      join public.transaksi t on t.id = ti.transaksi_id
     where t.dibatalkan_at is null
       and t.lokasi_id = (select toko from par)
       and t.tanggal > (now() at time zone 'Asia/Jakarta')::date - (select hari from par)
     group by ti.varian_id
    having sum(ti.jumlah) > 0
  ),
  hitung as (
    select v.id,
           p.kode,
           p.nama,
           v.ukuran,
           v.urutan,
           j.terjual,
           st.jumlah                        as sisa_toko,
           coalesce(sg.jumlah, 0)           as sisa_gudang,
           j.terjual::numeric / (select hari from par) as per_hari
      from jual j
      join public.varian v on v.id = j.varian_id
      join public.produk p on p.id = v.produk_id
      -- JOIN, bukan LEFT JOIN: tidak adanya baris stok di toko ini berarti
      -- barangnya memang tidak dijual di sini, dan barang yang tidak dijual di
      -- sini tidak perlu ditambah di sini.
      join public.stok st on st.varian_id = v.id and st.lokasi_id = (select toko from par)
      left join public.stok sg on sg.varian_id = v.id and sg.lokasi_id = (select id from gudang)
  )
  select h.id,
         h.kode,
         h.nama,
         h.ukuran,
         h.terjual,
         h.sisa_toko,
         h.sisa_gudang,
         round(h.sisa_toko / h.per_hari, 1),
         round((h.sisa_toko + h.sisa_gudang) / h.per_hari, 1)
    from hitung h
   where h.sisa_toko / h.per_hari < (select horizon from par)
   -- Yang paling cepat habis di atas. Di antara yang sama-sama kosong, yang
   -- paling laku duluan — itu yang paling mahal dibiarkan kosong.
   order by h.sisa_toko / h.per_hari, h.terjual desc, h.kode, h.urutan;
$$;

revoke all on function public.perlu_ditambah(uuid, int, int) from public, anon;
grant execute on function public.perlu_ditambah(uuid, int, int) to authenticated;

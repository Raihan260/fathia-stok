-- Riwayat pengambilan barang dari gudang, disusun dari catatan yang sudah ada.
--
-- Penjualan punya nota: satu baris `transaksi` yang menyatukan beberapa baris
-- barang jadi satu kejadian. Pengambilan dari gudang tidak punya padanannya —
-- yang tersimpan cuma baris-baris mutasi lepas, jadi "tadi pagi ambil apa saja"
-- tidak bisa dijawab tanpa menebak baris mana yang satu rombongan.
--
-- Ternyata tidak perlu tabel baru. Seluruh baris dari satu kali simpan ditulis
-- dalam satu transaksi database, dan `created_at` berisi waktu MULAI transaksi
-- — nilainya sama persis untuk semua baris dalam satu transaksi, dan berbeda
-- antar transaksi. Jadi waktu itu sendiri sudah merupakan penanda rombongan
-- yang tepat, berlaku surut untuk seluruh riwayat yang sudah terlanjur
-- tercatat.
--
-- Dibuat SECURITY INVOKER: fungsinya hanya membaca tabel yang memang sudah
-- boleh dibaca oleh siapa pun yang login, jadi tidak ada alasan menjalankannya
-- dengan wewenang pemilik.

create or replace function public.riwayat_pengambilan(
  p_kategori_id uuid,
  p_lokasi_id   uuid default null,   -- null = semua toko kategori ini
  p_batas       int  default 40      -- dihitung per PENGAMBILAN, bukan per baris
)
returns table (
  waktu       timestamptz,
  ke_toko     text,
  kode        text,
  nama        text,
  ukuran      text,
  jumlah      int,
  sisa_gudang int,
  sisa_toko   int
)
language sql
stable
security invoker
set search_path = ''
as $$
  -- Dibatasi per pengambilan, bukan per baris: batas baris akan memotong satu
  -- rombongan di tengah, dan pengambilan yang tampil separuh lebih menyesatkan
  -- daripada yang tidak tampil sama sekali.
  with rombongan as (
    select distinct m.created_at as w
      from public.mutasi m
      join public.varian v on v.id = m.varian_id
      join public.produk p on p.id = v.produk_id
     where m.jenis = 'pindah_ke_toko'
       and p.kategori_id = p_kategori_id
       and (p_lokasi_id is null or m.ke_lokasi_id = p_lokasi_id)
     order by m.created_at desc
     limit greatest(1, least(coalesce(p_batas, 40), 200))
  )
  select m.created_at,
         l.nama,
         p.kode,
         p.nama,
         v.ukuran,
         m.jumlah,
         m.dari_setelah,
         m.ke_setelah
    from public.mutasi m
    join rombongan r on r.w = m.created_at
    join public.varian v on v.id = m.varian_id
    join public.produk p on p.id = v.produk_id
    left join public.lokasi l on l.id = m.ke_lokasi_id
   where m.jenis = 'pindah_ke_toko'
     and p.kategori_id = p_kategori_id
     and (p_lokasi_id is null or m.ke_lokasi_id = p_lokasi_id)
   order by m.created_at desc, p.kode, v.urutan;
$$;

revoke all on function public.riwayat_pengambilan(uuid, uuid, int) from public, anon;
grant execute on function public.riwayat_pengambilan(uuid, uuid, int) to authenticated;

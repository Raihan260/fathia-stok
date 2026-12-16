-- Rekap penjualan satu periode, berikut pembandingnya dan rincian barangnya.
--
-- Satu panggilan mengembalikan tiga hal sekaligus karena ketiganya selalu
-- dibaca bersama: angka totalnya tidak berarti apa-apa tanpa pembanding, dan
-- pertanyaan berikutnya setelah melihat totalnya selalu "dari barang apa".
-- Tiga panggilan terpisah berarti tiga kali tunggu untuk satu layar.
--
-- SOAL PEMBANDING YANG ADIL
--
-- Tanggal akhir periode pembanding TIDAK diterima dari pemanggil, melainkan
-- dihitung di sini: panjangnya dipaksa sama persis dengan periode yang sedang
-- dilihat. Alasannya praktis. Hari Senin siang, "minggu ini" baru berumur satu
-- hari; dibandingkan dengan minggu lalu yang tujuh hari penuh, laporannya akan
-- selalu terbaca seperti kemerosotan besar. Tiap Senin. Angka yang tiap minggu
-- berbohong dengan cara yang sama akan berhenti dibaca orang.
--
-- Jadi pemanggil cukup menyebut kapan periode pembanding MULAI — awal minggu
-- lalu, awal bulan lalu — dan berapa panjangnya diputuskan di sini.
--
-- Tanggal yang dipakai adalah `transaksi.tanggal` (kapan barangnya keluar),
-- bukan `created_at` (kapan notanya diketik). Keduanya sengaja dipisah sejak
-- nota susulan bisa dicatat pada tanggal penjualannya; rekap yang memakai
-- created_at akan menaruh nota kemarin di hari ini dan membuat dua hari
-- sama-sama salah.
--
-- Nota yang dibatalkan tidak ikut, di periode mana pun.
--
-- Kode, nama, dan ukuran diambil dari baris notanya sendiri, bukan dari tabel
-- produk. Baris nota menyimpan salinan saat transaksi terjadi, dan itu memang
-- yang benar untuk laporan masa lalu: produk yang namanya diganti bulan ini
-- tidak boleh mengubah laporan bulan lalu.
--
-- SECURITY INVOKER: hanya membaca tabel yang sudah boleh dibaca siapa pun yang
-- login. Pembatasan "admin saja" ada di aplikasi, bukan di sini.

create or replace function public.rekap_penjualan(
  p_kategori_id  uuid,
  p_lokasi_id    uuid,   -- null = semua toko kategori ini
  p_dari         date,
  p_sampai       date,
  p_dari_banding date    -- null = tidak usah dibandingkan
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with par as (
    select p_kategori_id as kat,
           p_lokasi_id   as lok,
           p_dari        as dari,
           p_sampai      as sampai,
           p_dari_banding as dari_b,
           -- Panjang periode dipaksa sama. Inilah seluruh isi janji "adil".
           p_dari_banding + (p_sampai - p_dari) as sampai_b
  ),
  -- Satu lewatan atas transaksi, ditandai masuk periode mana. Dipisah jadi dua
  -- query berarti membaca tabel yang sama dua kali untuk jawaban yang sama.
  nota as (
    select t.id,
           t.total,
           (t.tanggal between (select dari from par) and (select sampai from par))     as kini,
           (select dari_b from par) is not null
             and t.tanggal between (select dari_b from par) and (select sampai_b from par) as lalu
      from public.transaksi t, par
     where t.dibatalkan_at is null
       and t.kategori_id = par.kat
       and (par.lok is null or t.lokasi_id = par.lok)
       and t.tanggal between least(par.dari, coalesce(par.dari_b, par.dari))
                         and greatest(par.sampai, coalesce(par.sampai_b, par.sampai))
  ),
  isi as (
    select n.kini, n.lalu, ti.kode, ti.nama, ti.ukuran, ti.jumlah, ti.subtotal
      from nota n
      join public.transaksi_item ti on ti.transaksi_id = n.id
  ),
  ringkas as (
    select coalesce(sum(n.total) filter (where n.kini), 0)::bigint as omzet,
           count(*) filter (where n.kini)                          as nota,
           coalesce(sum(n.total) filter (where n.lalu), 0)::bigint as omzet_b,
           count(*) filter (where n.lalu)                          as nota_b
      from nota n
  ),
  pcs as (
    select coalesce(sum(i.jumlah) filter (where i.kini), 0)::bigint as pcs,
           coalesce(sum(i.jumlah) filter (where i.lalu), 0)::bigint as pcs_b
      from isi i
  ),
  -- Rincian hanya untuk periode yang sedang dilihat. Rincian periode pembanding
  -- tidak pernah ditampilkan, dan mengirimnya berarti menggandakan muatan demi
  -- data yang tidak dibaca siapa pun.
  barang as (
    select i.kode, i.nama, i.ukuran,
           sum(i.jumlah)::int   as pcs,
           sum(i.subtotal)::bigint as nilai
      from isi i
     where i.kini
     group by i.kode, i.nama, i.ukuran
  )
  select jsonb_build_object(
    'omzet', r.omzet,
    'nota',  r.nota,
    'pcs',   p.pcs,
    'banding', case when (select dari_b from par) is null then null else jsonb_build_object(
      'omzet',  r.omzet_b,
      'nota',   r.nota_b,
      'pcs',    p.pcs_b,
      'dari',   (select dari_b from par),
      'sampai', (select sampai_b from par)
    ) end,
    -- Tanggal transaksi paling awal yang tercatat. Dipakai halaman laporan
    -- untuk menolak membandingkan dengan periode yang datanya memang belum
    -- ada: aplikasinya baru dipakai sejak pertengahan Oktober, dan periode
    -- sebelum itu akan terbaca seperti penjualan yang anjlok padahal cuma
    -- catatannya yang belum dimulai.
    'mulai_data', (select min(t.tanggal) from public.transaksi t, par
                    where t.dibatalkan_at is null and t.kategori_id = par.kat
                      and (par.lok is null or t.lokasi_id = par.lok)),
    'barang', coalesce((
      select jsonb_agg(jsonb_build_object(
               'kode', b.kode, 'nama', b.nama, 'ukuran', b.ukuran,
               'pcs', b.pcs, 'nilai', b.nilai
             ) order by b.nilai desc, b.kode, b.ukuran)
        from barang b
    ), '[]'::jsonb)
  )
  from ringkas r, pcs p;
$$;

revoke all on function public.rekap_penjualan(uuid, uuid, date, date, date) from public, anon;
grant execute on function public.rekap_penjualan(uuid, uuid, date, date, date) to authenticated;

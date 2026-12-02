-- Memindahkan nota ke tanggal penjualan yang benar, setelah tersimpan.
--
-- Untuk kekeliruan yang cuma soal tanggal, jalan yang sudah ada — batalkan
-- lalu masukkan ulang — terlalu mahal: menghasilkan satu nota batal, satu
-- nota baru, dan enam baris riwayat stok untuk satu penjualan (turun, naik
-- lagi, turun lagi). Padahal barangnya tidak pernah bergerak. Riwayat stoknya
-- jadi ramai oleh kejadian yang tidak pernah terjadi.
--
-- Memindahkan tanggal menyentuh satu baris saja, dan stok tidak diapa-apakan.
-- Itu memang benar: yang salah catatan harinya, bukan barangnya.
--
-- Kenapa ini aman padahal mengubah catatan yang sudah tersimpan: memindahkan
-- tanggal TIDAK menghilangkan apa pun. Notanya, barangnya, dan uangnya tetap
-- ada dan tetap terhitung — cuma di hari yang lain. Beda sifatnya dengan
-- menghapus. Yang tetap tidak boleh adalah mengubah isi atau harganya; untuk
-- itu batalkan-lalu-masukkan-ulang memang jalan yang tepat, karena stoknya
-- harus ikut bergerak.

alter table transaksi
  add column tanggal_asal        date,
  add column tanggal_diubah_at   timestamptz,
  add column tanggal_diubah_oleh uuid references auth.users(id);

create or replace function public.pindah_tanggal_nota(
  p_transaksi_id uuid,
  p_tanggal      date
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid      uuid := (select auth.uid());
  hari_ini date := (now() at time zone 'Asia/Jakarta')::date;
  trx      public.transaksi;
  -- Diberi awalan v_ karena `urut` dan `nomor` juga nama kolom di tabel ini.
  -- Tanpa itu, UPDATE di bawah jadi ambigu dan Postgres menolaknya.
  v_urut   int;
  v_nomor  text;
begin
  if uid is null then
    raise exception 'Harus login dulu' using errcode = '42501';
  end if;

  select * into trx from public.transaksi where id = p_transaksi_id for update;
  if not found then
    raise exception 'Nota tidak ditemukan' using errcode = 'P0002';
  end if;

  -- Nota yang sudah dibatalkan tidak dihitung sebagai penjualan hari mana
  -- pun, jadi memindahkannya tidak menjawab apa-apa dan hanya menambah satu
  -- keadaan yang perlu dipikirkan belakangan.
  if trx.dibatalkan_at is not null then
    raise exception 'Nota % sudah dibatalkan, tanggalnya tidak perlu dipindah', trx.nomor
      using errcode = '22023';
  end if;

  if p_tanggal is null then
    raise exception 'Tanggalnya belum diisi' using errcode = '22023';
  end if;
  if p_tanggal = trx.tanggal then
    return jsonb_build_object('nomor', trx.nomor, 'tanggal', trx.tanggal, 'berubah', false);
  end if;
  if p_tanggal > hari_ini then
    raise exception 'Tanggal penjualan tidak boleh di masa depan' using errcode = '22023';
  end if;
  if p_tanggal < hari_ini - 7 then
    raise exception 'Paling jauh 7 hari ke belakang' using errcode = '22023';
  end if;

  -- Nomornya WAJIB ikut pindah ke deret hari yang baru. Nomor yang masih
  -- menyebut tanggal lama berbohong tentang tanggalnya sendiri — dan nomor
  -- yang berbohong lebih berbahaya daripada tanggal yang salah, karena tidak
  -- ada yang curiga pada nomor. Deret hari lama otomatis berlubang, dan itu
  -- justru bagus: lubangnya kelihatan.
  perform pg_advisory_xact_lock(hashtext(trx.kategori_id::text || p_tanggal::text));

  select coalesce(max(t.urut), 0) + 1 into v_urut
    from public.transaksi t
   where t.kategori_id = trx.kategori_id and t.tanggal = p_tanggal;

  v_nomor := to_char(p_tanggal, 'DDMMYY') || '-' || lpad(v_urut::text, 3, '0');

  update public.transaksi
     set tanggal             = p_tanggal,
         urut                = v_urut,
         nomor               = v_nomor,
         -- Hanya diisi sekali: yang ingin diketahui adalah tanggal ASLI nota
         -- itu, bukan tanggal sebelum pemindahan yang terakhir.
         tanggal_asal        = coalesce(trx.tanggal_asal, trx.tanggal),
         tanggal_diubah_at   = now(),
         tanggal_diubah_oleh = uid
   where id = p_transaksi_id;

  return jsonb_build_object(
    'nomor', v_nomor, 'tanggal', p_tanggal, 'dari', trx.tanggal, 'berubah', true
  );
end;
$$;

revoke all on function public.pindah_tanggal_nota(uuid, date) from public, anon;
grant execute on function public.pindah_tanggal_nota(uuid, date) to authenticated;

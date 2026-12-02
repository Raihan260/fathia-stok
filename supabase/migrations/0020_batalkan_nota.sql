-- Membatalkan nota yang salah, dan mengembalikan stoknya.
--
-- Salah input terjadi: barangnya kurang satu, atau yang dicatat bukan yang
-- diambil. Sampai sekarang satu-satunya jalan keluarnya adalah menambah stok
-- lewat Opname, yang membuat dua kekeliruan menumpuk — notanya tetap salah,
-- dan riwayat stoknya berisi penambahan tanpa sebab yang bisa dibaca.
--
-- Notanya DIBATALKAN, bukan dihapus. Yang membedakan: baris notanya tetap
-- tersimpan beserta seluruh isinya, cuma tidak lagi muncul di daftar biasa dan
-- tidak dihitung sebagai penjualan. Ada dua alasan, dan yang kedua yang
-- menentukan:
--
--   1. Nomor notanya tidak pernah dipakai ulang, jadi tidak akan ada dua
--      penjualan berbeda yang bernomor sama.
--   2. Staf boleh membatalkan sendiri. Kalau nota benar-benar terhapus, barang
--      yang dijual tanpa disetor bisa dihilangkan jejaknya tanpa sisa — dan
--      tidak akan ada yang bisa menunjukkan bahwa nota itu pernah ada.
--      Dibatalkan, jejaknya tetap: siapa yang membatalkan, kapan, dan apa
--      isinya.

alter table transaksi
  add column dibatalkan_at    timestamptz,
  add column dibatalkan_oleh  uuid references auth.users(id),
  add column alasan_batal     text;

-- Dipakai tiap kali daftar nota dibuka, untuk menyingkirkan yang dibatalkan.
create index transaksi_aktif on transaksi (kategori_id, created_at desc)
  where dibatalkan_at is null;

-- Pengembalian stok dicatat dengan jenisnya sendiri, bukan sebagai 'koreksi'.
-- Koreksi berarti catatannya yang meleset; ini kebalikannya — catatannya yang
-- dibetulkan, barangnya memang tidak pernah keluar. Membedakannya membuat
-- halaman Riwayat perubahan stok bisa menjawab "berapa sering salah input",
-- pertanyaan yang tidak bisa dijawab kalau keduanya dicampur.
alter table mutasi drop constraint mutasi_jenis_check;
alter table mutasi add constraint mutasi_jenis_check
  check (jenis in ('jual', 'barang_masuk', 'pindah_ke_toko', 'hitung_ulang', 'koreksi', 'batal_jual'));

create or replace function public.batalkan_nota(
  p_transaksi_id uuid,
  p_alasan       text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid   uuid := (select auth.uid());
  trx   public.transaksi;
  it    public.transaksi_item;
  sisa  int;
  jml   int := 0;
  pcs   int := 0;
begin
  if uid is null then
    raise exception 'Harus login dulu' using errcode = '42501';
  end if;

  -- Dikunci sampai selesai: dua orang yang menekan batal bersamaan pada nota
  -- yang sama akan mengembalikan stoknya dua kali kalau tidak dikunci.
  select * into trx from public.transaksi where id = p_transaksi_id for update;
  if not found then
    raise exception 'Nota tidak ditemukan' using errcode = 'P0002';
  end if;
  if trx.dibatalkan_at is not null then
    raise exception 'Nota % sudah dibatalkan sebelumnya', trx.nomor using errcode = '23505';
  end if;
  if trx.lokasi_id is null then
    raise exception 'Nota % tidak menyebut toko asalnya, stoknya tidak bisa dikembalikan otomatis',
      trx.nomor using errcode = '22023';
  end if;

  for it in
    select * from public.transaksi_item where transaksi_id = p_transaksi_id
  loop
    -- Isi nota menyimpan SALINAN nama dan harga, tapi stoknya hanya bisa
    -- dikembalikan lewat varian_id. Kalau ukurannya sudah dihapus, tidak ada
    -- tempat untuk mengembalikannya — lebih baik berhenti dan bilang,
    -- daripada membatalkan notanya tapi diam-diam melewatkan satu baris.
    if it.varian_id is null then
      raise exception 'Ukuran % % sudah dihapus, stoknya tidak bisa dikembalikan',
        it.kode, it.ukuran using errcode = 'P0002';
    end if;

    -- Baris stoknya dibuat kalau sudah tidak ada: produknya bisa saja sudah
    -- dilepas dari toko ini setelah stoknya habis, dan barang yang kembali
    -- memang kembali ke rak toko itu.
    insert into public.stok (varian_id, lokasi_id, jumlah)
    values (it.varian_id, trx.lokasi_id, it.jumlah)
    on conflict (varian_id, lokasi_id) do update
      set jumlah = public.stok.jumlah + excluded.jumlah
    returning jumlah into sisa;

    insert into public.mutasi
      (varian_id, jenis, dari_lokasi_id, ke_lokasi_id, jumlah,
       dari_setelah, ke_setelah, catatan, oleh, transaksi_id)
    values
      (it.varian_id, 'batal_jual', null, trx.lokasi_id, it.jumlah,
       null, sisa,
       'Nota ' || trx.nomor || ' dibatalkan'
         || coalesce(' — ' || nullif(btrim(p_alasan), ''), ''),
       uid, trx.id);

    jml := jml + 1;
    pcs := pcs + it.jumlah;
  end loop;

  update public.transaksi
     set dibatalkan_at   = now(),
         dibatalkan_oleh = uid,
         alasan_batal    = nullif(btrim(coalesce(p_alasan, '')), '')
   where id = p_transaksi_id;

  return jsonb_build_object('nomor', trx.nomor, 'baris', jml, 'pcs', pcs);
end;
$$;

revoke all on function public.batalkan_nota(uuid, text) from public, anon;
grant execute on function public.batalkan_nota(uuid, text) to authenticated;

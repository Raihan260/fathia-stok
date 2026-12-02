-- Nota susulan bisa dicatat pada tanggal penjualannya yang sebenarnya.
--
-- Satu dua nota kadang terlewat dan baru dimasukkan keesokan harinya. Sampai
-- sekarang nota itu tercatat sebagai penjualan hari ini, jadi hitungan harian
-- dua hari berturut-turut sama-sama salah: yang kemarin kurang, yang hari ini
-- lebih.
--
-- Yang dipisahkan di sini adalah dua tanggal yang selama ini selalu kebetulan
-- sama, sehingga bedanya tidak pernah terlihat:
--
--   tanggal    — kapan barangnya benar-benar keluar. Ini yang menentukan nota
--                masuk hitungan hari mana, dan ini yang jadi nomornya.
--   created_at — kapan notanya diketik ke aplikasi.
--
-- Hanya yang pertama yang boleh diatur. `created_at` tetap mencatat waktu
-- sebenarnya tombol simpan ditekan dan tidak bisa disetel dari mana pun.
-- Begitu dua-duanya bisa dikarang, tidak tersisa satu pun catatan yang bisa
-- dipakai memeriksa apa pun.

-- -------------------------------------------------------- kenapa dua fungsi
--
-- Menambah parameter lewat `create or replace` TIDAK menimpa fungsi lama — ia
-- membuat fungsi kembar bernama sama dengan daftar parameter berbeda, dan
-- PostgREST lalu menolak memanggilnya karena tidak bisa dipastikan yang mana.
-- Itu sudah pernah terjadi di project ini.
--
-- Jadi versi lima parameternya dibuat TANPA nilai bawaan untuk p_tanggal.
-- Dengan begitu permintaan berisi empat parameter hanya cocok ke yang lama,
-- dan yang berisi lima hanya cocok ke yang baru — tidak ada yang ambigu.
--
-- Yang lama tetap hidup sebagai pembungkus tipis. Alasannya praktis: di sela
-- antara migrasi ini dijalankan dan aplikasi barunya tayang, HP yang masih
-- membuka versi lama tetap memanggil yang empat parameter. Menghapusnya
-- sekarang berarti penjualan gagal disimpan selama sela itu.

create or replace function public.catat_penjualan_toko(
  p_lokasi_id uuid,
  p_baris     jsonb,
  p_pembeli   text,
  p_catatan   text,
  p_tanggal   date            -- sengaja tanpa default, lihat catatan di atas
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid          uuid := (select auth.uid());
  hari_ini     date := (now() at time zone 'Asia/Jakarta')::date;
  tgl          date := coalesce(p_tanggal, hari_ini);
  kat          uuid;
  jenis_lok    text;
  urut         int;
  trx          public.transaksi;
  b            jsonb;
  vid          uuid;
  n            int;
  sisa         int;
  pr           public.produk;
  v            public.varian;
  jml          int := 0;
  jumlah_total int := 0;
begin
  if uid is null then
    raise exception 'Harus login dulu' using errcode = '42501';
  end if;
  if jsonb_typeof(p_baris) <> 'array' or jsonb_array_length(p_baris) = 0 then
    raise exception 'Daftarnya kosong' using errcode = '22023';
  end if;

  -- Batasnya bukan soal percaya atau tidak: salah ketik tanggal bisa melempar
  -- nota ke tahun lalu, dan di sana ia tidak akan pernah terlihat lagi.
  if tgl > hari_ini then
    raise exception 'Tanggal penjualan tidak boleh di masa depan' using errcode = '22023';
  end if;
  if tgl < hari_ini - 7 then
    raise exception 'Paling jauh 7 hari ke belakang' using errcode = '22023';
  end if;

  select kategori_id, jenis into kat, jenis_lok
    from public.lokasi where id = p_lokasi_id;
  if kat is null then
    raise exception 'Toko tidak ditemukan' using errcode = 'P0002';
  end if;
  if jenis_lok <> 'toko' then
    raise exception 'Penjualan hanya bisa dari toko, bukan gudang' using errcode = '22023';
  end if;

  -- Dikunci per kategori per TANGGAL PENJUALAN, bukan per hari ini: nota
  -- susulan ikut antre pada deret nomor hari yang disusulkan.
  perform pg_advisory_xact_lock(hashtext(kat::text || tgl::text));

  select coalesce(max(t.urut), 0) + 1 into urut
    from public.transaksi t
   where t.kategori_id = kat and t.tanggal = tgl;

  insert into public.transaksi
    (kategori_id, lokasi_id, nomor, tanggal, urut, pembeli, catatan, oleh)
  values (
    kat,
    p_lokasi_id,
    to_char(tgl, 'DDMMYY') || '-' || lpad(urut::text, 3, '0'),
    tgl,
    urut,
    nullif(btrim(coalesce(p_pembeli, '')), ''),
    nullif(btrim(coalesce(p_catatan, '')), ''),
    uid
  )
  returning * into trx;

  for b in select * from jsonb_array_elements(p_baris)
  loop
    vid := (b ->> 'varian_id')::uuid;
    n   := (b ->> 'jumlah')::int;

    if n is null or n <= 0 then
      raise exception 'Jumlah harus lebih dari nol' using errcode = '23514';
    end if;

    select * into v from public.varian where id = vid;
    if not found then
      raise exception 'Ukuran tidak ditemukan' using errcode = 'P0002';
    end if;
    select * into pr from public.produk where id = v.produk_id;
    if pr.kategori_id <> kat then
      raise exception 'Produk % bukan milik toko ini', pr.kode using errcode = '22023';
    end if;

    select jumlah into sisa from public.stok
     where varian_id = vid and lokasi_id = p_lokasi_id for update;
    if sisa is null then
      raise exception 'Produk % ukuran % tidak dijual di toko ini', pr.kode, v.ukuran
        using errcode = 'P0002';
    end if;
    if sisa - n < 0 then
      raise exception 'Stok % ukuran % tercatat % pcs, kurang dari % pcs. Hitung ulang dulu.',
        pr.kode, v.ukuran, sisa, n using errcode = '23514';
    end if;

    -- Stok berkurang SEKARANG, tidak ikut dimundurkan — dan itu memang benar.
    -- Barangnya sudah tidak ada di rak sejak kemarin; yang baru berubah hari
    -- ini adalah catatannya.
    update public.stok set jumlah = jumlah - n
     where varian_id = vid and lokasi_id = p_lokasi_id
    returning jumlah into sisa;

    insert into public.mutasi
      (varian_id, jenis, dari_lokasi_id, ke_lokasi_id, jumlah,
       dari_setelah, ke_setelah, catatan, oleh, transaksi_id)
    values
      (vid, 'jual', p_lokasi_id, null, n, sisa, null, trx.catatan, uid, trx.id);

    insert into public.transaksi_item
      (transaksi_id, varian_id, kode, nama, ukuran, harga, jumlah, subtotal)
    values
      (trx.id, vid, pr.kode, pr.nama, v.ukuran, v.harga_grosir, n, v.harga_grosir * n);

    jumlah_total := jumlah_total + v.harga_grosir * n;
    jml := jml + 1;
  end loop;

  update public.transaksi set total = jumlah_total where id = trx.id;

  return jsonb_build_object(
    'id', trx.id, 'nomor', trx.nomor, 'tanggal', trx.tanggal,
    'total', jumlah_total, 'baris', jml
  );
end;
$$;

revoke all on function public.catat_penjualan_toko(uuid, jsonb, text, text, date) from public, anon;
grant execute on function public.catat_penjualan_toko(uuid, jsonb, text, text, date) to authenticated;

-- Versi empat parameter jadi pembungkus: selalu hari ini, persis seperti
-- perilakunya selama ini. Dipakai aplikasi versi lama yang masih terbuka.
create or replace function public.catat_penjualan_toko(
  p_lokasi_id uuid,
  p_baris     jsonb,
  p_pembeli   text default null,
  p_catatan   text default null
)
returns jsonb
language sql
security invoker
set search_path = ''
as $$
  select public.catat_penjualan_toko(p_lokasi_id, p_baris, p_pembeli, p_catatan, null::date);
$$;

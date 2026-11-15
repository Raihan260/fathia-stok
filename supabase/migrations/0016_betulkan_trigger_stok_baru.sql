-- Membetulkan dua trigger pembuat baris stok: tiga kolom, dua nilai.
--
-- `insert into stok (varian_id, lokasi_id, jumlah) select v.id, new.id` —
-- tiga kolom disebut, dua nilai diberikan. Postgres menolaknya saat trigger
-- itu pertama kali benar-benar terpicu, yaitu waktu toko kedua ditambahkan.
--
-- Yang tersingkap dari situ lebih penting daripada kegagalannya sendiri:
-- trigger kembarannya untuk UKURAN baru mengandung kekeliruan yang sama dan
-- belum pernah terpicu, jadi menambah ukuran baru pun akan gagal. Keduanya
-- dibetulkan sekaligus di sini.
--
-- Catatan untuk yang membaca urutan migrasi: berkas 0012 dan 0013 sudah ikut
-- diperbaiki di tempatnya, jadi pada pemasangan dari nol kedua fungsi di bawah
-- sudah lahir benar dan migrasi ini tidak mengubah apa-apa. Ia tetap disimpan
-- supaya berkas di repo cocok dengan daftar migrasi yang tercatat di database.

create or replace function public.stok_untuk_lokasi_baru()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.stok (varian_id, lokasi_id)
  select v.id, new.id
    from public.varian v
    join public.produk p on p.id = v.produk_id
   where p.kategori_id = new.kategori_id
  on conflict (varian_id, lokasi_id) do nothing;
  return new;
end;
$$;

create or replace function public.stok_untuk_varian_baru()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.stok (varian_id, lokasi_id)
  select new.id, l.id
    from public.lokasi l
    join public.produk p on p.kategori_id = l.kategori_id
   where p.id = new.produk_id
  on conflict (varian_id, lokasi_id) do nothing;
  return new;
end;
$$;

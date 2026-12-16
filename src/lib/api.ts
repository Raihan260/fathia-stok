import { supabase } from './supabase'
import type {
  BarisPengambilan,
  BarisPerluTambah,
  BarisRiwayat,
  JenisMutasi,
  Kategori,
  Mutasi,
  Periode,
  Produk,
  Rekap,
  Role,
  Tempat,
  Transaksi,
  Varian,
} from './types'
import {
  bandingkanUkuran,
  HARI_LAJU_JUAL,
  HORIZON_PERLU_TAMBAH,
  stokDi,
  urutanUkuran,
} from './types'

// Stok ikut terbawa sebagai baris per tempat. Semua tempat milik kategorinya
// ikut, bukan cuma toko yang sedang dibuka: halaman Cari menampilkan stok toko
// dan gudang berdampingan, dan gudangnya dipakai bersama antar toko.
const PILIH_PRODUK =
  '*, kategori:kategori_id(*), varian(*, stok(lokasi_id, jumlah, dihitung_at))'

/**
 * Role user yang sedang login. Kalau gagal dibaca, anggap 'staf' — izin paling
 * sempit, supaya kegagalan jaringan tidak pernah membuka akses admin.
 */
export async function ambilRole(userId: string): Promise<Role> {
  const { data } = await supabase
    .from('profil')
    .select('role')
    .eq('id', userId)
    .maybeSingle()
  return data?.role === 'admin' ? 'admin' : 'staf'
}

/** Terjemahkan galat database jadi kalimat yang berguna buat orang di toko. */
export function pesanGalat(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e)
  if (/hanya admin/i.test(m)) return 'Hanya admin yang boleh mengubah harga atau ukuran.'
  if (/row-level security/i.test(m)) return 'Akun ini tidak punya izin untuk perubahan itu.'
  // Kode unik berlaku juga untuk produk yang diarsipkan, dan produk arsip
  // tidak kelihatan di daftar — tanpa petunjuk ini orang akan bingung.
  if (/duplicate key|already exists/i.test(m))
    return 'Kode itu sudah dipakai produk lain. Cek juga arsip — kode produk yang diarsipkan tetap terpakai.'
  if (/failed to fetch|networkerror/i.test(m)) return 'Tidak tersambung. Cek koneksi, lalu coba lagi.'
  return m
}

/** Karakter yang merusak sintaks filter `.or()` PostgREST. */
const bersihkan = (q: string) => q.replace(/[,()%\\]/g, ' ').trim()

export async function ambilKategori(): Promise<Kategori[]> {
  const { data, error } = await supabase.from('kategori').select('*').order('urutan')
  if (error) throw error
  return data ?? []
}

/**
 * Semua tempat: toko-toko dan gudang tiap kategori.
 *
 * Dipakai layar pemilihan toko saat login, dan halaman Opname untuk memilih
 * tempat mana yang sedang dihitung. Perlu login untuk membacanya, jadi
 * pemilihan toko memang jadi langkah kedua sesudah masuk, bukan sebelum.
 */
export async function ambilTempat(): Promise<Tempat[]> {
  const { data, error } = await supabase
    .from('lokasi')
    .select('*, kategori:kategori_id(*)')
    .eq('aktif', true)
    .order('urutan')
    .order('nama')
  if (error) throw error
  return (data ?? []) as unknown as Tempat[]
}

/**
 * Pencarian utama: ketik kode hangtag atau sebagian nama.
 *
 * `kategoriId` wajib. Tiap toko fisik hanya menjual satu kategori, jadi
 * pencarian yang menjangkau kategori lain cuma membuka peluang salah input
 * barang toko sebelah tanpa si pemakai merasa berpindah ke mana-mana.
 */
/**
 * Mengurutkan ukuran di sisi aplikasi, bukan mengandalkan kolom `urutan`.
 *
 * Kolom `urutan` diisi sekali saat varian disimpan, jadi memperbaiki rumus
 * urutannya tidak membetulkan baris yang sudah lama ada — nilainya tetap yang
 * lama. Dihitung di sini, perbaikan rumus langsung berlaku untuk semua produk
 * yang sudah pernah dimasukkan, tanpa perlu menyentuh satu baris pun di
 * database.
 */
function urutkanVarian(produk: Produk[]): Produk[] {
  for (const p of produk) {
    p.varian?.sort((a, b) => bandingkanUkuran(a.ukuran, b.ukuran))
  }
  return produk
}

/**
 * Menyaring ke produk yang memang dijual di toko ini.
 *
 * Sebagian model cuma ada di salah satu toko. Yang menyatakannya bukan kolom
 * tersendiri melainkan ada-tidaknya baris stok di toko itu — "tidak dijual di
 * sini" dan "dijual di sini tapi kosong" dua hal berbeda, dan perbedaan itu
 * persis tergambar oleh ada atau tidaknya barisnya.
 *
 * Tanpa `tokoId` tidak ada yang disaring: halaman Kelola memang perlu melihat
 * seluruh produk kategorinya, termasuk yang belum dijual di mana-mana.
 */
function hanyaDijualDi(produk: Produk[], tokoId?: string | null): Produk[] {
  if (!tokoId) return produk
  return produk.filter((p) => p.varian?.some((v) => stokDi(v, tokoId)))
}

export async function cariProduk(
  q: string,
  kategoriId: string,
  tokoId?: string | null,
): Promise<Produk[]> {
  const kueri = bersihkan(q)
  if (kueri.length < 1) return []

  /*
   * Tidak dibatasi jumlahnya, sengaja.
   *
   * Dulu dibatasi 30, dan akibatnya terbalik dari maksudnya: membuka halaman
   * Cari tanpa mengetik menampilkan SELURUH produk kategori itu, tapi begitu
   * diketik "80" — dan hampir semua kode produknya diawali 80 — yang tampil
   * tinggal 30 dari 58. Mengetik justru menyembunyikan barang, di halaman
   * yang gunanya persis untuk menemukannya.
   *
   * Batasnya juga tidak membeli apa-apa: hasil pencarian selalu bagian dari
   * yang sudah diunduh halaman ini saat dibuka (41 kB untuk 59 produk lengkap
   * dengan ukuran dan stok tiap tempatnya), jadi mencari tidak mungkin lebih
   * berat daripada membuka halamannya sendiri.
   */
  const { data, error } = await supabase
    .from('produk')
    .select(PILIH_PRODUK)
    .eq('aktif', true)
    .eq('kategori_id', kategoriId)
    .or(`kode.ilike.%${kueri}%,nama.ilike.%${kueri}%`)
    .order('kode')

  if (error) throw error
  return hanyaDijualDi(urutkanVarian((data ?? []) as unknown as Produk[]), tokoId)
}

/**
 * `aktif` memilih mana yang diambil: true = produk berjalan (dipakai semua
 * halaman kerja), false = isi arsip (hanya halaman Kelola).
 */
export async function produkPerKategori(
  kategoriId: string,
  aktif = true,
  tokoId?: string | null,
): Promise<Produk[]> {
  const { data, error } = await supabase
    .from('produk')
    .select(PILIH_PRODUK)
    .eq('kategori_id', kategoriId)
    .eq('aktif', aktif)
    .order('kode')

  if (error) throw error
  return hanyaDijualDi(urutkanVarian((data ?? []) as unknown as Produk[]), tokoId)
}

/**
 * Semua pergerakan stok lewat sini, bukan update langsung ke tabel: fungsinya
 * mengunci baris, menolak hasil minus, dan menulis catatan mutasi dalam satu
 * transaksi — jadi angka dan riwayatnya tidak pernah berbeda.
 *
 * Bentuknya satu untuk semua, karena semua pergerakan memang satu bentuk:
 * sejumlah barang berpindah dari suatu tempat ke suatu tempat, dan salah satu
 * sisinya boleh kosong. Terjual berarti keluar dari toko tanpa tujuan; barang
 * masuk berarti tiba di gudang tanpa asal.
 *
 * Seluruh daftar tersimpan sekaligus atau tidak sama sekali: pesanan yang
 * masuk separuh lebih berbahaya daripada yang gagal, karena yang separuh tidak
 * kelihatan.
 */
export async function catatPergerakan(
  jenis: Exclude<JenisMutasi, 'hitung_ulang'>,
  baris: { varian_id: string; jumlah: number }[],
  arah: { dari?: string | null; ke?: string | null },
  catatan?: string | null,
): Promise<number> {
  const { data, error } = await supabase.rpc('catat_pergerakan', {
    p_jenis: jenis,
    p_baris: baris,
    p_dari: arah.dari ?? null,
    p_ke: arah.ke ?? null,
    p_catatan: catatan ?? null,
  })
  if (error) throw error
  return data as number
}

/** Set angka pasti hasil hitung fisik; menandai kapan terakhir dihitung. */
export async function hitungFisik(
  varianId: string,
  lokasiId: string,
  jumlah: number,
  catatan?: string | null,
): Promise<number> {
  const { data, error } = await supabase.rpc('hitung_fisik', {
    p_varian_id: varianId,
    p_lokasi_id: lokasiId,
    p_jumlah: jumlah,
    p_catatan: catatan ?? null,
  })
  if (error) throw error
  return data as number
}

/**
 * Mencatat satu penjualan beserta notanya dalam satu transaksi: stok turun,
 * mutasi tercatat, nota dan baris-barisnya terbentuk — semua atau tidak sama
 * sekali. Harga disalin ke notanya di sisi database, bukan dikirim dari sini,
 * supaya nota tidak bisa berisi harga yang dikarang.
 *
 * Yang dikirim adalah toko, bukan kategori: dengan dua toko dalam satu
 * kategori, kategori tidak lagi cukup untuk tahu stok mana yang berkurang.
 */
export async function catatPenjualanToko(
  tokoId: string,
  baris: { varian_id: string; jumlah: number }[],
  pembeli?: string | null,
  catatan?: string | null,
  /**
   * Tanggal PENJUALAN — kapan barangnya keluar, bukan kapan diketik.
   * Selalu dikirim, supaya permintaan ini hanya cocok ke fungsi lima
   * parameter dan tidak pernah ambigu dengan pembungkus lamanya.
   */
  tanggal?: string | null,
): Promise<{ id: string; nomor: string; tanggal: string; total: number; baris: number }> {
  const { data, error } = await supabase.rpc('catat_penjualan_toko', {
    p_lokasi_id: tokoId,
    p_baris: baris,
    p_pembeli: pembeli ?? null,
    p_catatan: catatan ?? null,
    p_tanggal: tanggal ?? null,
  })
  if (error) throw error
  return data as { id: string; nomor: string; tanggal: string; total: number; baris: number }
}

/**
 * Menentukan toko mana saja yang menjual sebuah produk. Menambah toko akan
 * membuat baris stoknya (mulai dari nol); melepas toko ditolak kalau stoknya
 * di situ masih ada, karena melepasnya sama saja menghilangkan barang yang
 * betul-betul ada di rak.
 */
export async function aturTokoProduk(produkId: string, tokoIds: string[]): Promise<number> {
  const { data, error } = await supabase.rpc('atur_toko_produk', {
    p_produk_id: produkId,
    p_toko_ids: tokoIds,
  })
  if (error) throw error
  return data as number
}

/**
 * Nota satu kategori, atau satu toko saja kalau `tokoId` diisi.
 *
 * Penyaringannya di database, bukan sesudah data sampai: kalau 100 nota
 * terakhir kategori diambil lalu disaring di sini, toko yang lebih sepi bisa
 * tampil nyaris kosong hanya karena notanya kalah banyak — bukan karena
 * memang tidak ada.
 */
/** Berapa nota yang diambil sekali muat. Sisanya lewat "Muat lebih banyak". */
export const NOTA_PER_HALAMAN = 50

export async function ambilTransaksi(
  kategoriId: string,
  tokoId?: string | null,
  opsi?: {
    /** true = justru HANYA yang dibatalkan. Dipakai saringan khusus admin. */
    hanyaBatal?: boolean
    /** Dicari di NOMOR dan NAMA PEMBELI, di database — bukan di hasil yang
     *  sudah terambil. Lihat alasannya di bawah. */
    cari?: string
    batas?: number
    lewati?: number
  },
): Promise<Transaksi[]> {
  let kueri = supabase
    .from('transaksi')
    .select('*, lokasi:lokasi_id(nama)')
    .eq('kategori_id', kategoriId)
  if (tokoId) kueri = kueri.eq('lokasi_id', tokoId)

  // Nota yang dibatalkan disingkirkan dari daftar biasa. Ia tidak dihapus,
  // cuma tidak lagi dihitung sebagai penjualan — dan membiarkannya tetap
  // tampil akan membuat daftar hariannya menipu.
  kueri = opsi?.hanyaBatal
    ? kueri.not('dibatalkan_at', 'is', null)
    : kueri.is('dibatalkan_at', null)

  /*
   * Pencarian dijalankan di database, bukan atas daftar yang sudah terambil.
   *
   * Sebelumnya hanya menyaring yang sudah dimuat, dan begitu notanya lebih
   * banyak daripada satu kali muat, mencari nama pembeli dari bulan lalu
   * menjawab "tidak ada" — padahal notanya ada. Itu kekeliruan yang paling
   * berbahaya bentuknya: bukan error yang kelihatan, melainkan jawaban salah
   * yang terdengar pasti.
   */
  const kueriCari = (opsi?.cari ?? '').trim().replace(/[%,()]/g, ' ')
  if (kueriCari) {
    kueri = kueri.or(`nomor.ilike.%${kueriCari}%,pembeli.ilike.%${kueriCari}%`)
  }

  const batas = opsi?.batas ?? NOTA_PER_HALAMAN
  const lewati = opsi?.lewati ?? 0

  const { data, error } = await kueri
    .order('created_at', { ascending: false })
    .range(lewati, lewati + batas - 1)
  if (error) throw error
  return (data ?? []) as unknown as Transaksi[]
}

/** Berapa nota yang dibatalkan — angka pengawasan, hanya ditampilkan ke admin. */
export async function hitungNotaBatal(
  kategoriId: string,
  tokoId?: string | null,
): Promise<number> {
  let kueri = supabase
    .from('transaksi')
    .select('id', { count: 'exact', head: true })
    .eq('kategori_id', kategoriId)
    .not('dibatalkan_at', 'is', null)
  if (tokoId) kueri = kueri.eq('lokasi_id', tokoId)
  const { count, error } = await kueri
  if (error) throw error
  return count ?? 0
}

/**
 * Memindahkan nota ke tanggal penjualan yang benar.
 *
 * Stok tidak diapa-apakan — yang salah catatan harinya, bukan barangnya.
 * Nomornya ikut pindah ke deret hari yang baru, karena nomor yang masih
 * menyebut tanggal lama berbohong tentang tanggalnya sendiri.
 */
export async function pindahTanggalNota(
  transaksiId: string,
  tanggal: string,
): Promise<{ nomor: string; tanggal: string; berubah: boolean }> {
  const { data, error } = await supabase.rpc('pindah_tanggal_nota', {
    p_transaksi_id: transaksiId,
    p_tanggal: tanggal,
  })
  if (error) throw error
  return data as { nomor: string; tanggal: string; berubah: boolean }
}

/**
 * Membatalkan nota dan mengembalikan stoknya ke toko asalnya.
 *
 * Notanya tidak dihapus: isinya tetap tersimpan, dan pengembalian stoknya
 * tercatat sebagai pergerakan tersendiri lengkap dengan pelakunya. Stok yang
 * naik tanpa sebab yang bisa dibaca persis yang membuat angka jadi tidak bisa
 * dipercaya.
 */
export async function batalkanNota(
  transaksiId: string,
  alasan?: string | null,
): Promise<{ nomor: string; baris: number; pcs: number }> {
  const { data, error } = await supabase.rpc('batalkan_nota', {
    p_transaksi_id: transaksiId,
    p_alasan: alasan ?? null,
  })
  if (error) throw error
  return data as { nomor: string; baris: number; pcs: number }
}

export async function ambilTransaksiSatu(id: string): Promise<Transaksi | null> {
  const { data, error } = await supabase
    .from('transaksi')
    .select('*, lokasi:lokasi_id(nama), transaksi_item(*)')
    .eq('id', id)
    .maybeSingle()
  if (error) throw error
  return (data as unknown as Transaksi | null) ?? null
}

/**
 * Nama pembeli yang pernah dipakai, untuk saran saat mengetik. Gunanya bukan
 * kerapian: tanpa ini "Bu Ani", "bu ani", dan "Ani" jadi tiga orang berbeda,
 * dan data pembelinya tidak berguna sejak awal.
 */
export async function ambilNamaPembeli(kategoriId: string): Promise<string[]> {
  const { data, error } = await supabase
    .from('transaksi')
    .select('pembeli')
    .eq('kategori_id', kategoriId)
    .not('pembeli', 'is', null)
    .order('created_at', { ascending: false })
    .limit(300)
  if (error) throw error
  const unik = new Set<string>()
  for (const r of data ?? []) if (r.pembeli) unik.add(r.pembeli as string)
  return [...unik]
}

/**
 * Riwayat perubahan stok untuk admin. Lewat RPC, bukan query biasa, karena
 * barisnya perlu menyebut email pelakunya dan `auth.users` tidak terbaca dari
 * sisi aplikasi. Fungsinya menolak pemanggil yang bukan admin.
 */
/**
 * Riwayat pengambilan barang dari gudang, sudah berkelompok per kejadian.
 *
 * Batasnya dihitung per PENGAMBILAN, bukan per baris: satu kali ambil bisa 16
 * baris, dan batas per baris akan memotong rombongan di tengah — pengambilan
 * yang tampil separuh lebih menyesatkan daripada yang tidak tampil.
 *
 * `tokoId` null berarti semua toko kategori ini; dipakai saat gudangnya
 * dibagi dua toko dan yang ingin dilihat adalah seluruh keluar-masuknya.
 */
export async function riwayatPengambilan(
  kategoriId: string,
  tokoId?: string | null,
  batas = 40,
): Promise<BarisPengambilan[]> {
  const { data, error } = await supabase.rpc('riwayat_pengambilan', {
    p_kategori_id: kategoriId,
    p_lokasi_id: tokoId ?? null,
    p_batas: batas,
  })
  if (error) throw error
  return (data ?? []) as BarisPengambilan[]
}

/**
 * Rekap penjualan satu periode: totalnya, pembandingnya, dan rincian barangnya.
 *
 * Satu panggilan untuk ketiganya. Totalnya tidak berarti tanpa pembanding, dan
 * pertanyaan sesudah melihat total selalu "dari barang apa" — tiga panggilan
 * terpisah berarti tiga kali tunggu untuk satu layar.
 *
 * `tokoId` null berarti seluruh toko kategori ini.
 */
export async function rekapPenjualan(
  kategoriId: string,
  tokoId: string | null,
  p: Periode,
): Promise<Rekap> {
  const { data, error } = await supabase.rpc('rekap_penjualan', {
    p_kategori_id: kategoriId,
    p_lokasi_id: tokoId,
    p_dari: p.dari,
    p_sampai: p.sampai,
    p_dari_banding: p.dariBanding,
  })
  if (error) throw error
  return data as Rekap
}

/**
 * Barang yang perlu ditambah di toko yang sedang dibuka.
 *
 * Seluruh hitungannya dikerjakan database: menariknya mentah-mentah ke sini
 * berarti mengangkut seluruh baris nota sebulan hanya untuk menjumlahkannya di
 * HP. Yang pulang cuma barisnya sendiri, sudah terurut dari yang paling
 * mendesak.
 *
 * Gudang tidak perlu disebut — fungsinya mencarinya sendiri dari kategori toko
 * ini, jadi tidak ada kemungkinan terkirim gudang yang keliru.
 */
export async function perluDitambah(
  tokoId: string,
  hari = HARI_LAJU_JUAL,
  horizon = HORIZON_PERLU_TAMBAH,
): Promise<BarisPerluTambah[]> {
  const { data, error } = await supabase.rpc('perlu_ditambah', {
    p_lokasi_id: tokoId,
    p_hari: hari,
    p_horizon: horizon,
  })
  if (error) throw error
  return (data ?? []) as BarisPerluTambah[]
}

export async function riwayatPerubahan(
  kategoriId: string,
  jenis: JenisMutasi[] | null,
  lokasiId?: string | null,
  batas = 100,
): Promise<BarisRiwayat[]> {
  const { data, error } = await supabase.rpc('riwayat_perubahan', {
    p_kategori_id: kategoriId,
    p_jenis: jenis,
    p_lokasi_id: lokasiId ?? null,
    p_batas: batas,
    p_lewati: 0,
  })
  if (error) throw error
  return (data ?? []) as BarisRiwayat[]
}

export async function ambilMutasi(varianId: string, batas = 5): Promise<Mutasi[]> {
  const { data, error } = await supabase
    .from('mutasi')
    .select('*, dari:dari_lokasi_id(nama), ke:ke_lokasi_id(nama)')
    .eq('varian_id', varianId)
    .order('created_at', { ascending: false })
    .limit(batas)
  if (error) throw error
  return (data ?? []) as unknown as Mutasi[]
}

export async function simpanProduk(p: {
  id?: string
  kode: string
  nama: string
  kategori_id: string
  catatan: string | null
}): Promise<string> {
  const isi = { ...p, kode: p.kode.trim().toUpperCase(), nama: p.nama.trim() }
  const { data, error } = await supabase.from('produk').upsert(isi).select('id').single()
  if (error) throw error
  return data.id as string
}

/**
 * Mengarsipkan, bukan menghapus. Tabel mutasi terhubung ke varian dengan
 * `on delete cascade`, jadi hapus betulan ikut menghapus seluruh riwayat
 * penjualan produk itu. Diarsipkan: hilang dari halaman kerja, datanya utuh.
 */
export async function arsipkanProduk(id: string, arsip = true): Promise<void> {
  const { error } = await supabase.from('produk').update({ aktif: !arsip }).eq('id', id)
  if (error) throw error
}

export async function simpanVarian(v: {
  id?: string
  produk_id: string
  ukuran: string
  harga_grosir: number
}): Promise<Varian> {
  const ukuran = v.ukuran.trim()
  const { data, error } = await supabase
    .from('varian')
    .upsert({ ...v, ukuran, urutan: urutanUkuran(ukuran) }, { onConflict: 'produk_id,ukuran' })
    .select('*')
    .single()
  if (error) throw error
  return data as Varian
}

export async function hapusVarian(id: string): Promise<void> {
  const { error } = await supabase.from('varian').delete().eq('id', id)
  if (error) throw error
}

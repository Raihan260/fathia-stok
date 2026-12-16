export type StatusStok = 'ada' | 'menipis' | 'habis'

/** admin: semua, termasuk harga. staf: stok saja, tidak boleh menyentuh harga. */
export type Role = 'admin' | 'staf'

export interface Kategori {
  id: string
  slug: string
  nama: string
  preset_ukuran: string[]
  batas_menipis: number
  urutan: number
}

export type JenisTempat = 'toko' | 'gudang'

/**
 * Satu tempat fisik: sebuah toko, atau gudang milik kategorinya.
 *
 * Dulu "toko" dan "gudang" cuma dua kolom angka di tiap ukuran. Bentuk itu
 * muat tepat dua tempat dan tidak bisa lebih — padahal gamis dewasa punya dua
 * toko yang berbagi satu gudang. Sekarang tempat jadi barisnya sendiri, jadi
 * satu kategori boleh punya berapa pun toko.
 */
export interface Tempat {
  id: string
  kategori_id: string
  nama: string
  jenis: JenisTempat
  urutan: number
  aktif: boolean
  kategori?: Kategori | null
}

/** Stok satu ukuran di satu tempat. */
export interface StokBaris {
  lokasi_id: string
  jumlah: number
  dihitung_at: string | null
}

export interface Varian {
  id: string
  produk_id: string
  ukuran: string
  urutan: number
  harga_grosir: number
  updated_at: string
  /** Satu baris per tempat milik kategorinya. */
  stok: StokBaris[]
}

/**
 * Stok sebuah ukuran di sebuah tempat.
 *
 * Mengembalikan `undefined`, bukan nol, kalau barisnya tidak ada — karena
 * "tidak dijual di sini" dan "dijual di sini tapi habis" adalah dua hal
 * berbeda, dan menyamakannya akan membuat barang yang tidak pernah dijual di
 * sebuah toko ikut muncul sebagai barang kosong di sana.
 */
export function stokDi(v: Varian, lokasiId: string | null | undefined): StokBaris | undefined {
  if (!lokasiId) return undefined
  return v.stok?.find((s) => s.lokasi_id === lokasiId)
}

/** Nol kalau tidak dijual di tempat itu — untuk hitung-hitungan ringkas. */
export const jumlahDi = (v: Varian, lokasiId: string | null | undefined) =>
  stokDi(v, lokasiId)?.jumlah ?? 0

/**
 * Nama toko sebagaimana ditulis di layar.
 *
 * Kategori yang cuma punya satu toko tidak perlu embel-embel: "Gamis Anak
 * Perempuan" sudah menunjuk ke satu tempat. Yang punya dua baru butuh
 * pembeda, dan di situ nama tokonya ikut disebut.
 */
/** Tanggal hari ini di zona Jakarta, bentuk YYYY-MM-DD — sama dengan yang
 *  dipakai database untuk menentukan sebuah penjualan masuk hari mana. */
export function hariIni(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' })
}

/**
 * Hitung-hitungan tanggal untuk laporan.
 *
 * Semuanya memakai teks 'YYYY-MM-DD' dan jam 00:00 UTC, bukan Date lokal.
 * Date lokal menggeser tanggal setiap kali zona waktu peramban berbeda dari
 * Jakarta, dan laporan yang tanggalnya bergeser sehari adalah laporan yang
 * salah tanpa kelihatan salah.
 */
const hariUTC = (iso: string) => new Date(iso + 'T00:00:00Z')
const keIso = (d: Date) => d.toISOString().slice(0, 10)

export function tambahHari(iso: string, n: number): string {
  const d = hariUTC(iso)
  d.setUTCDate(d.getUTCDate() + n)
  return keIso(d)
}

/** Senin sebagai awal minggu — itu awal minggu dagang, bukan Minggu. */
export function awalMinggu(iso: string): string {
  const d = hariUTC(iso)
  const geser = (d.getUTCDay() + 6) % 7 // Senin = 0
  return tambahHari(iso, -geser)
}

export function awalBulan(iso: string): string {
  return iso.slice(0, 8) + '01'
}

export function tambahBulan(iso: string, n: number): string {
  const d = hariUTC(awalBulan(iso))
  d.setUTCMonth(d.getUTCMonth() + n)
  return keIso(d)
}

export function akhirBulan(iso: string): string {
  return tambahHari(tambahBulan(iso, 1), -1)
}

/** Yang lebih awal dari dua tanggal. */
export const tanggalTerkecil = (a: string, b: string) => (a < b ? a : b)

/** "16 Des 2026" — dipakai di judul periode, jadi tahunnya ikut. */
export const tanggalSedang = (iso: string) =>
  hariUTC(iso).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })

/** "2 Des" — cukup sebagai penanda tanggal yang bukan hari ini. */
export function tanggalRingkas(iso: string): string {
  return new Date(iso + 'T00:00:00').toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
  })
}

export function labelTempat(t: Tempat, tokoSekategori: number): string {
  const kat = t.kategori?.nama ?? ''
  if (t.jenis === 'gudang') return kat ? `Gudang ${kat}` : 'Gudang'
  // Kurung, bukan tanda pisah: nama tokonya adalah keterangan tempat
  // ("Gamis Dewasa (Cideng)"), bukan bagian kedua dari sebuah nama majemuk.
  return tokoSekategori > 1 && t.nama ? `${kat} (${t.nama})` : kat || t.nama
}

/** Tempat kerja satu sesi: toko yang dipilih, plus gudang kategorinya. */
export interface Sesi {
  toko: Tempat
  gudang: Tempat | null
  kategori: Kategori
  /** Berapa toko yang dimiliki kategori ini — menentukan cara menamainya. */
  tokoSekategori: number
}

export type JenisMutasi =
  | 'jual'
  | 'barang_masuk'
  | 'pindah_ke_toko'
  | 'hitung_ulang'
  | 'koreksi'
  /**
   * Stok kembali karena notanya dibatalkan.
   *
   * Sengaja dibedakan dari 'koreksi': koreksi berarti catatannya yang meleset
   * dari kenyataan, ini kebalikannya — barangnya memang tidak pernah keluar,
   * catatannya yang dibetulkan. Dicampur jadi satu, "berapa sering salah
   * input nota" jadi pertanyaan yang tidak bisa dijawab.
   */
  | 'batal_jual'

export interface Mutasi {
  id: string
  varian_id: string
  jenis: JenisMutasi
  jumlah: number | null
  dari_lokasi_id: string | null
  ke_lokasi_id: string | null
  dari_setelah: number | null
  ke_setelah: number | null
  catatan: string | null
  oleh: string | null
  created_at: string
  /** Nama tempatnya, ikut terbawa supaya riwayat terbaca tanpa menebak id. */
  dari?: { nama: string } | null
  ke?: { nama: string } | null
}

/**
 * Baris nota menyimpan SALINAN kode, nama, ukuran, dan harga saat transaksi
 * terjadi — bukan menunjuk ke produk. Harga yang naik bulan depan tidak boleh
 * mengubah nota bulan lalu.
 */
export interface TransaksiItem {
  id: string
  kode: string
  nama: string
  ukuran: string
  harga: number
  jumlah: number
  subtotal: number
}

export interface Transaksi {
  id: string
  nomor: string
  tanggal: string
  pembeli: string | null
  catatan: string | null
  total: number
  created_at: string
  lokasi_id: string | null
  /** Nama toko asal nota; ikut tersimpan sejak satu kategori bisa punya dua. */
  lokasi?: { nama: string } | null
  /**
   * Terisi kalau notanya dibatalkan. Notanya tidak dihapus — isinya tetap
   * tersimpan utuh, cuma tidak muncul di daftar biasa dan tidak dihitung
   * sebagai penjualan.
   */
  dibatalkan_at: string | null
  alasan_batal: string | null
  /**
   * Terisi kalau tanggal penjualannya pernah dipindah. `tanggal_asal` adalah
   * tanggal PERTAMA nota ini, bukan tanggal sebelum pemindahan terakhir —
   * yang ingin diketahui adalah dari mana ia berasal.
   */
  tanggal_asal: string | null
  tanggal_diubah_at: string | null
  transaksi_item?: TransaksiItem[]
}

/**
 * Satu baris barang dalam sebuah pengambilan dari gudang.
 *
 * `waktu` sekaligus jadi penanda rombongan: seluruh baris yang disimpan dalam
 * satu kali tekan punya waktu yang sama persis, karena ditulis dalam satu
 * transaksi database. Jadi tidak ada nomor pengambilan yang perlu disimpan —
 * waktunya sendiri sudah menyatukannya.
 */
export interface BarisPengambilan {
  waktu: string
  ke_toko: string | null
  kode: string
  nama: string
  ukuran: string
  jumlah: number
  sisa_gudang: number | null
  sisa_toko: number | null
}

/**
 * Satu ukuran yang perlu ditambah di toko yang sedang dibuka.
 *
 * `cukup_toko` dan `cukup_total` sama-sama dalam satuan hari, dan dipakai untuk
 * dua keputusan yang berbeda: yang pertama menentukan seberapa mendesak, yang
 * kedua menentukan apakah gudang masih bisa menutupi atau memang harus dipesan.
 */
export interface BarisPerluTambah {
  varian_id: string
  kode: string
  nama: string
  ukuran: string
  /** Pcs yang keluar selama jendela penghitungan, di toko ini saja. */
  terjual: number
  sisa_toko: number
  sisa_gudang: number
  cukup_toko: number
  cukup_total: number
}

/** Satu baris rincian barang terjual dalam sebuah periode laporan. */
export interface BarisTerjual {
  kode: string
  nama: string
  ukuran: string
  pcs: number
  nilai: number
}

export interface RekapAngka {
  omzet: number
  nota: number
  pcs: number
}

export interface Rekap extends RekapAngka {
  /**
   * Periode sebelumnya dengan panjang hari yang SAMA — bukan periode penuh.
   * Rabu siang, "minggu ini" baru tiga hari; dibandingkan dengan tujuh hari
   * penuh minggu lalu, tiap awal minggu akan terbaca seperti kemerosotan.
   */
  banding: (RekapAngka & { dari: string; sampai: string }) | null
  /** Transaksi paling awal yang pernah tercatat; null kalau belum ada apa-apa. */
  mulai_data: string | null
  barang: BarisTerjual[]
}

export type ModePeriode = 'hari' | 'minggu' | 'bulan'

export interface Periode {
  dari: string
  sampai: string
  dariBanding: string
  /** Tanggal terakhir periode ini seandainya sudah berjalan penuh. */
  akhirPenuh: string
  judul: string
}

/**
 * Periode yang sedang dilihat, dari mode dan berapa langkah mundur.
 *
 * `sampai` tidak pernah melewati hari ini: periode berjalan dihitung sampai
 * sekarang saja, dan `akhirPenuh` menyimpan kapan ia sebenarnya berakhir
 * supaya layar bisa menyebut periodenya belum selesai.
 */
export function hitungPeriode(mode: ModePeriode, geser: number, kini = hariIni()): Periode {
  if (mode === 'hari') {
    const d = tambahHari(kini, geser)
    return { dari: d, sampai: d, dariBanding: tambahHari(d, -1), akhirPenuh: d, judul: tanggalSedang(d) }
  }
  if (mode === 'minggu') {
    const awal = tambahHari(awalMinggu(kini), geser * 7)
    const akhir = tambahHari(awal, 6)
    return {
      dari: awal,
      sampai: tanggalTerkecil(akhir, kini),
      dariBanding: tambahHari(awal, -7),
      akhirPenuh: akhir,
      judul: `${tanggalSedang(awal)} – ${tanggalSedang(akhir)}`,
    }
  }
  const awal = tambahBulan(kini, geser)
  const akhir = akhirBulan(awal)
  return {
    dari: awal,
    sampai: tanggalTerkecil(akhir, kini),
    dariBanding: tambahBulan(awal, -1),
    akhirPenuh: akhir,
    judul: hariUTC(awal).toLocaleDateString('id-ID', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }),
  }
}

/** Jendela penghitungan laju jual, dalam hari. Juga dipakai di teks layar. */
export const HARI_LAJU_JUAL = 30

/** Barang masuk daftar kalau stok tokonya tidak cukup sekian hari lagi. */
export const HORIZON_PERLU_TAMBAH = 14

/**
 * "habis", "±3 hari lagi" — seberapa lama lagi sisanya bertahan.
 *
 * Dibulatkan ke bawah dan diberi tanda kira-kira, karena angkanya memang
 * perkiraan: ia menganggap laju jual minggu depan sama dengan laju jual bulan
 * lalu. "4,3 hari" akan terbaca seolah-olah hasil pengukuran.
 */
export function sisaHari(hari: number): string {
  if (hari <= 0) return 'habis'
  const bulat = Math.floor(hari)
  return bulat < 1 ? 'kurang dari sehari' : `±${bulat} hari lagi`
}

/** Satu baris riwayat perubahan stok, sudah digabung dengan produk dan pelakunya. */
export interface BarisRiwayat {
  id: string
  created_at: string
  jenis: JenisMutasi
  kode: string
  nama: string
  ukuran: string
  jumlah: number | null
  dari: string | null
  ke: string | null
  dari_setelah: number | null
  ke_setelah: number | null
  catatan: string | null
  oleh: string
  nota: string | null
}

export const tanggalPanjang = (iso: string) =>
  new Date(iso).toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })

export const jamSingkat = (iso: string) =>
  new Date(iso).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })

export const LABEL_MUTASI: Record<JenisMutasi, string> = {
  jual: 'Terjual',
  barang_masuk: 'Barang masuk',
  pindah_ke_toko: 'Gudang → toko',
  hitung_ulang: 'Hitung ulang',
  koreksi: 'Koreksi',
  batal_jual: 'Nota dibatalkan',
}

/** Status bukan lagi data tersimpan — diturunkan dari jumlah. */
export function statusDari(jumlah: number, batasMenipis: number): StatusStok {
  if (jumlah <= 0) return 'habis'
  if (jumlah <= batasMenipis) return 'menipis'
  return 'ada'
}

/** Setelah sekian hari tanpa hitung fisik, angkanya tidak lagi dipercaya. */
export const HARI_SEBELUM_BASI = 14

export interface UmurHitung {
  teks: string
  basi: boolean
}

export function umurHitung(iso: string | null): UmurHitung {
  if (!iso) return { teks: 'belum pernah dihitung', basi: true }
  const hari = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000)
  const teks =
    hari <= 0 ? 'dihitung hari ini' : hari === 1 ? 'dihitung kemarin' : `dihitung ${hari} hari lalu`
  return { teks, basi: hari >= HARI_SEBELUM_BASI }
}

export const pcs = (n: number) => `${new Intl.NumberFormat('id-ID').format(n)} pcs`

export interface Produk {
  id: string
  kode: string
  nama: string
  kategori_id: string
  catatan: string | null
  aktif: boolean
  kategori?: Kategori | null
  varian: Varian[]
}

export const rupiah = (n: number) => 'Rp' + new Intl.NumberFormat('id-ID').format(n)

/**
 * Urutan ukuran.
 *
 * Label ukuran di sini sering berupa *rentang*, bukan satu ukuran: satu produk
 * dijual sebagai "456", "SML", dan "XLXXL" — masing-masing satu kelompok yang
 * dijual bersama. Urutan yang benar menurut yang pakai: 456, lalu SML, lalu
 * XLXXL.
 *
 * Versi pertama fungsi ini hanya mengenal ukuran tunggal (S, M, L, XL), jadi
 * semua gabungan jatuh ke satu angka yang sama — 900. Nilai kembar berarti
 * database bebas memilih mana yang lebih dulu, dan urutannya bisa berubah
 * sendiri antar pembukaan halaman tanpa ada yang mengubah apa pun. Itu keluhan
 * yang membuat fungsi ini ditulis ulang.
 *
 * Sekarang labelnya dipecah dulu jadi ukuran-ukuran penyusunnya, lalu diurutkan
 * berdasarkan ukuran TERKECIL di dalamnya — karena itulah yang menentukan
 * rentang mana yang datang lebih dulu. Ukuran terbesar jadi pemisah kalau yang
 * terkecil sama: "SML" sebelum "SMLXL", keduanya mulai dari S.
 */
const URUTAN_HURUF = ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL']

// Dicoba dari yang paling panjang supaya "XXL" tidak terbaca sebagai "XL" + "L",
// dan "XLXXL" terbaca "XL" + "XXL" bukan "XL" + "X" + "XL".
const HURUF_TERPANJANG_DULU = [...URUTAN_HURUF].sort((a, b) => b.length - a.length)

/** Memecah "XLXXL" jadi [4, 5] (indeks di URUTAN_HURUF). [] kalau tidak dikenali. */
function pecahHuruf(teks: string): number[] {
  const hasil: number[] = []
  let sisa = teks
  while (sisa.length > 0) {
    const cocok = HURUF_TERPANJANG_DULU.find((h) => sisa.startsWith(h))
    if (!cocok) return []
    hasil.push(URUTAN_HURUF.indexOf(cocok))
    sisa = sisa.slice(cocok.length)
  }
  return hasil
}

export function urutanUkuran(ukuran: string): number {
  const bersih = ukuran.trim().toUpperCase()
  if (bersih === '') return 1_999

  // Angka tetap diurutkan sebagai angka — itu sudah benar sejak awal, dan
  // mencegah "10" muncul sebelum "2". Angka selalu di atas huruf.
  const angka = Number(bersih.replace(/[^\d.]/g, ''))
  if (/^\d/.test(bersih) && !Number.isNaN(angka)) return angka

  if (bersih === 'ALL SIZE' || bersih === 'ALLSIZE') return 1_900

  const bagian = pecahHuruf(bersih.replace(/[\s-]/g, ''))
  if (bagian.length === 0) return 1_950 // tidak dikenali: ditaruh paling bawah

  const terkecil = Math.min(...bagian)
  const terbesar = Math.max(...bagian)
  return 1_000 + terkecil * 10 + terbesar
}

/**
 * Pembanding yang dipakai saat menampilkan.
 *
 * Ada pemisah kedua berupa teks labelnya sendiri. Gunanya bukan keindahan:
 * selama pemisahnya cuma satu angka, dua label yang tidak dikenali fungsi di
 * atas akan kembali bernilai sama dan kembali bisa bertukar tempat sendiri.
 * Dengan pembanding ini, urutan yang tampil selalu sama setiap kali dibuka,
 * apa pun label yang diketik.
 */
export function bandingkanUkuran(a: string, b: string): number {
  const beda = urutanUkuran(a) - urutanUkuran(b)
  return beda !== 0 ? beda : a.localeCompare(b, 'id')
}

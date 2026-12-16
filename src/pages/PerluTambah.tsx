import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { perluDitambah, pesanGalat } from '../lib/api'
import { useToko } from '../store/toko'
import type { BarisPerluTambah } from '../lib/types'
import {
  bandingkanUkuran,
  HARI_LAJU_JUAL,
  HORIZON_PERLU_TAMBAH,
  pcs,
  sisaHari,
} from '../lib/types'
import { Galat, Kosong, Spinner } from '../components/ui'

/**
 * Barang yang perlu ditambah, disusun dari penjualan yang sudah tercatat.
 *
 * Aplikasinya sejak awal tahu berapa yang keluar dan berapa yang tersisa, tapi
 * tidak pernah membandingkan keduanya. Akibatnya kekosongan baru ketahuan saat
 * ada yang menanyakan barangnya — yaitu saat penjualannya sudah lewat.
 *
 * Dibagi dua bagian karena tindakannya dua, dan keduanya dikerjakan di tempat
 * yang berbeda: yang satu tinggal jalan ke gudang, yang satu lagi harus
 * dipesan dan baru ada berhari-hari kemudian. Satu daftar campur akan membuat
 * barang yang sebetulnya cuma perlu diangkut ikut masuk daftar pesanan.
 *
 * Tidak ada tombol apa pun di halaman ini. Ia cuma memberi tahu; yang
 * memindahkan barang tetap halaman Ambil, supaya tidak ada stok yang berubah
 * dari layar yang orang buka untuk sekadar melihat.
 */
export default function PerluTambah() {
  const sesi = useToko((s) => s.sesi)
  const [baris, setBaris] = useState<BarisPerluTambah[]>([])
  const [sibuk, setSibuk] = useState(true)
  const [galat, setGalat] = useState<string | null>(null)

  useEffect(() => {
    if (!sesi) return
    setSibuk(true)
    perluDitambah(sesi.toko.id)
      .then((d) => {
        setBaris(d)
        setGalat(null)
      })
      .catch((e) => setGalat(pesanGalat(e)))
      .finally(() => setSibuk(false))
  }, [sesi?.toko.id])

  const { pesan, ambil } = useMemo(() => {
    // Pemisahnya bukan "gudangnya kosong" melainkan "gudangnya cukup sampai
    // dua minggu ke depan". Gudang yang tinggal 1 pcs untuk barang yang laku
    // 188 sebulan sama saja dengan kosong, dan menaruhnya di daftar "tinggal
    // ambil" akan membuat pesanannya terlewat.
    const cukupDariGudang = (b: BarisPerluTambah) => b.cukup_total >= HORIZON_PERLU_TAMBAH
    return {
      pesan: baris.filter((b) => !cukupDariGudang(b)),
      ambil: baris.filter(cukupDariGudang),
    }
  }, [baris])

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-lg font-semibold">Perlu ditambah</h1>
        <Link to="/ambil" className="text-sm font-medium text-pink-700 hover:underline">
          ← Ambil
        </Link>
      </div>

      {galat && <Galat pesan={galat} />}

      {sibuk ? (
        <Spinner teks="Menghitung…" />
      ) : baris.length === 0 ? (
        <Kosong
          teks={`Tidak ada yang mendesak. Semua barang yang laku ${HARI_LAJU_JUAL} hari terakhir stoknya masih cukup untuk dua minggu ke depan.`}
        />
      ) : (
        <>
          <Bagian
            judul="Perlu dipesan"
            keterangan="Gudang tidak bisa menutupi. Ini daftar yang dibawa waktu pesan."
            nada="rose"
            isi={pesan}
          />
          <Bagian
            judul="Tinggal ambil dari gudang"
            keterangan="Barangnya sudah ada, cuma belum pindah ke rak toko."
            nada="sky"
            isi={ambil}
          />

          <p className="px-1 pb-2 text-xs leading-relaxed text-stone-400">
            Perkiraan "berapa hari lagi" dihitung dari penjualan {HARI_LAJU_JUAL} hari
            terakhir di toko ini, dan menganggap lajunya tetap. Barang yang sama sekali
            tidak laku {HARI_LAJU_JUAL} hari terakhir tidak ikut, walau stoknya kosong.
          </p>
        </>
      )}
    </div>
  )
}

function Bagian({
  judul,
  keterangan,
  nada,
  isi,
}: {
  judul: string
  keterangan: string
  nada: 'rose' | 'sky'
  isi: BarisPerluTambah[]
}) {
  if (isi.length === 0) return null

  // Dikelompokkan per model, bukan satu baris per ukuran. Yang dipesan dan yang
  // diangkut adalah modelnya; ukuran-ukurannya ikut dalam satu kali urusan, dan
  // memecahnya jadi baris lepas membuat satu model yang tiga ukurannya habis
  // terbaca seperti tiga masalah yang berbeda.
  const model = new Map<string, BarisPerluTambah[]>()
  for (const b of isi) {
    const k = `${b.kode}\u0000${b.nama}`
    const m = model.get(k)
    if (m) m.push(b)
    else model.set(k, [b])
  }

  const warnaJudul = nada === 'rose' ? 'text-rose-700' : 'text-sky-800'

  return (
    <section className="space-y-2">
      <div>
        <h2 className={`flex items-baseline gap-2 text-sm font-bold ${warnaJudul}`}>
          {judul}
          <span className="text-xs font-semibold text-stone-400">{model.size} model</span>
        </h2>
        <p className="text-xs text-stone-500">{keterangan}</p>
      </div>

      <ul className="space-y-2">
        {[...model.entries()].map(([kunci, ukuran]) => (
          <li key={kunci}>
            <Kartu
              kode={ukuran[0].kode}
              nama={ukuran[0].nama}
              nada={nada}
              ukuran={[...ukuran].sort((a, b) => bandingkanUkuran(a.ukuran, b.ukuran))}
            />
          </li>
        ))}
      </ul>
    </section>
  )
}

function Kartu({
  kode,
  nama,
  nada,
  ukuran,
}: {
  kode: string
  nama: string
  nada: 'rose' | 'sky'
  ukuran: BarisPerluTambah[]
}) {
  const garis = nada === 'rose' ? 'border-l-rose-400' : 'border-l-sky-400'
  const totalTerjual = ukuran.reduce((n, b) => n + b.terjual, 0)

  return (
    <article
      className={`overflow-hidden rounded-xl border-l-4 bg-white shadow-sm ring-1 ring-stone-200 ${garis}`}
    >
      <header className="px-4 pt-3">
        {/* Kode tidak boleh dipotong: itu yang disebut waktu memesan, dan
            "8005/8015/8038/8008-WAR…" bukan kode apa pun. Kalau kepanjangan ia
            turun baris; yang boleh dipotong hanya namanya. */}
        <div className="flex items-baseline gap-2">
          <span className="rounded bg-stone-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold leading-relaxed">
            {kode}
          </span>
          <span className="min-w-0 flex-1 truncate text-sm font-semibold">{nama}</span>
        </div>
        <p className="mt-0.5 text-[11px] text-stone-400">
          {pcs(totalTerjual)} keluar dalam {HARI_LAJU_JUAL} hari
        </p>
      </header>

      <ul className="mt-2 divide-y divide-stone-100 border-t border-stone-100">
        {ukuran.map((b) => (
          <li key={b.varian_id} className="flex items-center gap-3 px-4 py-2">
            <span className="w-16 shrink-0 text-xs font-semibold text-stone-700">{b.ukuran}</span>

            <span className="min-w-0 flex-1">
              <span
                className={`block text-sm font-semibold ${
                  b.sisa_toko === 0 ? 'text-rose-700' : 'text-amber-700'
                }`}
              >
                {sisaHari(b.cukup_toko)}
              </span>
              {/* Angka mentahnya tetap ditulis. Perkiraan hari gampang dipercaya
                  bulat-bulat, dan satu-satunya cara memeriksanya adalah melihat
                  dari mana ia datang. */}
              <span className="block text-[11px] tabular-nums text-stone-400">
                toko {b.sisa_toko} · gudang {b.sisa_gudang} · laku {b.terjual}
                {/* Rak kosong padahal gudangnya masih ada isi — kekeliruan yang
                    paling mudah dibetulkan dan paling mudah terlewat, karena
                    barangnya sudah dibeli dan sudah dibayar. Disebut walau
                    modelnya tetap perlu dipesan: memesan butuh berhari-hari,
                    memindahkannya tidak. Sisa gudang yang tidak sampai sehari
                    jualan tidak disebut — menyuruh orang jalan ke gudang demi
                    1 pcs bukan pertolongan. */}
                {b.sisa_toko === 0 && b.cukup_total >= 1 && (
                  <span className="font-semibold text-sky-700"> · bisa diambil sekarang</span>
                )}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </article>
  )
}

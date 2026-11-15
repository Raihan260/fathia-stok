import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { pesanGalat, riwayatPengambilan } from '../lib/api'
import { useToko } from '../store/toko'
import type { BarisPengambilan } from '../lib/types'
import { jamSingkat, pcs, tanggalPanjang } from '../lib/types'
import { Galat, Kosong, Spinner } from '../components/ui'

/**
 * Riwayat pengambilan barang dari gudang — padanan Riwayat nota untuk
 * halaman Ambil.
 *
 * Penjualan punya nota yang menyatukan beberapa baris jadi satu kejadian;
 * pengambilan tidak. Yang menyatukannya di sini adalah waktunya: seluruh baris
 * yang disimpan dalam satu kali tekan ditulis dalam satu transaksi database,
 * jadi waktunya sama persis. Tidak ada nomor yang perlu disimpan, dan riwayat
 * yang sudah terlanjur tercatat pun ikut terkelompok dengan benar.
 *
 * Isinya dibuka di tempat, tidak pindah halaman. Satu pengambilan isinya cuma
 * beberapa baris, dan membuka halaman baru untuk itu berarti kehilangan posisi
 * gulungan tiap kali ingin mengintip satu.
 */
export default function RiwayatAmbil() {
  const sesi = useToko((s) => s.sesi)
  const [baris, setBaris] = useState<BarisPengambilan[]>([])
  const [sibuk, setSibuk] = useState(true)
  const [galat, setGalat] = useState<string | null>(null)
  const [buka, setBuka] = useState<string | null>(null)

  // Cakupan disimpan di alamat halaman, sama seperti Riwayat nota, supaya
  // bertahan saat halaman ini ditinggalkan lalu dibuka lagi.
  const banyakToko = (sesi?.tokoSekategori ?? 1) > 1
  const [param, setParam] = useSearchParams()
  const semuaToko = param.get('semua') === '1'

  useEffect(() => {
    if (!sesi) return
    setSibuk(true)
    riwayatPengambilan(sesi.kategori.id, semuaToko ? null : sesi.toko.id)
      .then((d) => {
        setBaris(d)
        setGalat(null)
      })
      .catch((e) => setGalat(pesanGalat(e)))
      .finally(() => setSibuk(false))
  }, [sesi?.kategori.id, sesi?.toko.id, semuaToko])

  /** Baris-baris disusun jadi kejadian, lalu kejadian dikelompokkan per tanggal. */
  const perTanggal = useMemo(() => {
    const kejadian = new Map<string, BarisPengambilan[]>()
    for (const b of baris) {
      const k = kejadian.get(b.waktu)
      if (k) k.push(b)
      else kejadian.set(b.waktu, [b])
    }
    const hasil = new Map<string, { waktu: string; isi: BarisPengambilan[] }[]>()
    for (const [waktu, isi] of kejadian) {
      const tanggal = waktu.slice(0, 10)
      const h = hasil.get(tanggal)
      if (h) h.push({ waktu, isi })
      else hasil.set(tanggal, [{ waktu, isi }])
    }
    return hasil
  }, [baris])

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-lg font-semibold">Riwayat ambil</h1>
        <Link to="/ambil" className="text-sm font-medium text-pink-700 hover:underline">
          ← Ambil
        </Link>
      </div>

      {banyakToko && sesi && (
        <div className="flex overflow-hidden rounded-lg ring-1 ring-stone-300">
          {(
            [
              [false, sesi.toko.nama],
              [true, 'Semua toko'],
            ] as const
          ).map(([nilai, label]) => (
            <button
              key={String(nilai)}
              onClick={() => {
                const p = new URLSearchParams(param)
                if (nilai) p.set('semua', '1')
                else p.delete('semua')
                setParam(p, { replace: true })
              }}
              className={`flex-1 truncate py-2 text-sm font-semibold ${
                semuaToko === nilai ? 'bg-stone-900 text-white' : 'bg-white text-stone-500'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {galat && <Galat pesan={galat} />}

      {sibuk ? (
        <Spinner />
      ) : perTanggal.size === 0 ? (
        <Kosong
          teks={
            banyakToko && !semuaToko && sesi
              ? `Belum ada pengambilan ke ${sesi.toko.nama}.`
              : 'Belum ada pengambilan dari gudang.'
          }
        />
      ) : (
        <div className="space-y-5">
          {[...perTanggal.entries()].map(([tanggal, kejadian]) => (
            <section key={tanggal} className="space-y-2">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-stone-400">
                {tanggalPanjang(tanggal)}
              </h2>
              <ul className="space-y-2">
                {kejadian.map(({ waktu, isi }) => (
                  <li key={waktu}>
                    <Kejadian
                      waktu={waktu}
                      isi={isi}
                      terbuka={buka === waktu}
                      tampilkanToko={semuaToko}
                      onKetuk={() => setBuka(buka === waktu ? null : waktu)}
                    />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  )
}

function Kejadian({
  waktu,
  isi,
  terbuka,
  tampilkanToko,
  onKetuk,
}: {
  waktu: string
  isi: BarisPengambilan[]
  terbuka: boolean
  tampilkanToko: boolean
  onKetuk: () => void
}) {
  const totalPcs = isi.reduce((n, b) => n + b.jumlah, 0)
  const model = new Set(isi.map((b) => b.kode)).size

  return (
    <article className="overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-stone-200">
      <button
        onClick={onKetuk}
        className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-stone-50"
      >
        <span className="shrink-0 rounded bg-stone-900 px-2 py-0.5 font-mono text-xs font-bold text-white">
          {jamSingkat(waktu)}
        </span>
        <span className="min-w-0 flex-1 text-sm">
          {/* Dua angka yang berbeda gunanya: berapa macam barang yang diangkut,
              dan berapa banyak totalnya. */}
          {model} model · {isi.length} ukuran
          {tampilkanToko && isi[0]?.ke_toko && (
            <span className="block text-[11px] text-stone-400">ke {isi[0].ke_toko}</span>
          )}
        </span>
        <span className="shrink-0 text-sm font-bold tabular-nums">{pcs(totalPcs)}</span>
        <span className={`shrink-0 text-stone-300 transition ${terbuka ? 'rotate-90' : ''}`}>
          ›
        </span>
      </button>

      {terbuka && (
        <ul className="divide-y divide-stone-100 border-t border-stone-100 bg-stone-50">
          {isi.map((b, i) => (
            <li key={`${b.kode}-${b.ukuran}-${i}`} className="flex items-center gap-2 px-4 py-2">
              <span className="shrink-0 font-mono text-[11px] font-semibold">{b.kode}</span>
              <span className="min-w-0 flex-1 truncate text-xs text-stone-500">{b.nama}</span>
              <span className="w-14 shrink-0 text-xs font-semibold text-stone-700">
                {b.ukuran}
              </span>
              <span className="shrink-0 text-right">
                <span className="block text-sm font-bold tabular-nums">{b.jumlah}</span>
                {/* Sisa gudang sesudah baris ini — yang menjawab "waktu itu
                    gudangnya tinggal berapa", pertanyaan yang baru muncul
                    belakangan saat angkanya ternyata tidak cocok. */}
                {b.sisa_gudang != null && (
                  <span className="block text-[10px] tabular-nums text-stone-400">
                    gudang {b.sisa_gudang}
                  </span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </article>
  )
}

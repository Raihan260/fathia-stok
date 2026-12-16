import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { pesanGalat, rekapPenjualan } from '../lib/api'
import { useToko } from '../store/toko'
import type { BarisTerjual, ModePeriode, Rekap, RekapAngka } from '../lib/types'
import {
  bandingkanUkuran,
  hariIni,
  hitungPeriode,
  pcs,
  rupiah,
  tanggalSedang,
} from '../lib/types'
import { Galat, Kosong, Spinner } from '../components/ui'

const MODE: { nilai: ModePeriode; label: string }[] = [
  { nilai: 'hari', label: 'Hari' },
  { nilai: 'minggu', label: 'Minggu' },
  { nilai: 'bulan', label: 'Bulan' },
]

/**
 * Laporan penjualan per hari, minggu, dan bulan.
 *
 * Satu halaman untuk ketiganya: harian, mingguan, dan bulanan adalah
 * pertanyaan yang sama dengan rentang berbeda, dan memisahnya jadi tiga
 * halaman berarti tiga tempat yang harus diubah setiap kali tampilannya
 * dibetulkan.
 *
 * Periodenya kalender — "minggu ini" berarti Senin sampai sekarang, bukan tujuh
 * hari terakhir. Cuma periode kalender yang bisa dibandingkan dengan periode
 * sebelumnya, dan perbandingan itulah yang membuat angkanya berarti.
 *
 * Pilihan periode disimpan di alamat halaman supaya bertahan saat halaman ini
 * ditinggal lalu dibuka lagi, sama seperti riwayat nota.
 */
export default function Laporan() {
  const sesi = useToko((s) => s.sesi)
  const [param, setParam] = useSearchParams()

  const mode = (MODE.find((m) => m.nilai === param.get('mode'))?.nilai ?? 'bulan') as ModePeriode
  const geser = Math.min(0, Number(param.get('geser') ?? 0) || 0)
  const semuaToko = param.get('semua') === '1'
  const banyakToko = (sesi?.tokoSekategori ?? 1) > 1

  const [rekap, setRekap] = useState<Rekap | null>(null)
  const [sibuk, setSibuk] = useState(true)
  const [galat, setGalat] = useState<string | null>(null)

  const kini = hariIni()
  const periode = useMemo(() => hitungPeriode(mode, geser, kini), [mode, geser, kini])

  function ubah(isi: Record<string, string | null>) {
    const p = new URLSearchParams(param)
    for (const [k, v] of Object.entries(isi)) {
      if (v === null) p.delete(k)
      else p.set(k, v)
    }
    setParam(p, { replace: true })
  }

  useEffect(() => {
    if (!sesi) return
    setSibuk(true)
    rekapPenjualan(sesi.kategori.id, semuaToko ? null : sesi.toko.id, periode)
      .then((d) => {
        setRekap(d)
        setGalat(null)
      })
      .catch((e) => setGalat(pesanGalat(e)))
      .finally(() => setSibuk(false))
  }, [sesi?.kategori.id, sesi?.toko.id, semuaToko, periode.dari, periode.sampai])

  // Periode yang sebagian harinya jatuh sebelum aplikasi ini mulai dipakai.
  // Angkanya bukan penjualan yang kecil, melainkan catatan yang belum ada —
  // dan tanpa keterangan, keduanya terlihat persis sama.
  const belumLengkapDatanya =
    rekap?.banding != null && rekap.mulai_data != null && rekap.banding.dari < rekap.mulai_data

  // Periode yang SENDIRI mulai sebelum pencatatan dimulai. Oktober misalnya
  // terbaca sebagai sebulan penuh padahal isinya cuma dua minggu terakhir;
  // tanpa keterangan, bulan itu akan selamanya terlihat sebagai bulan terburuk.
  const mulaiDiTengah = rekap?.mulai_data != null && periode.dari < rekap.mulai_data

  // Periode yang belum selesai. Untuk minggu dan bulan kelihatan dari tanggal
  // akhirnya; untuk hari tidak, karena "sampai" dan "akhir penuh" sama-sama
  // hari ini — padahal jam 10 pagi angkanya jelas belum lengkap, dan tanpa
  // keterangan "90% lebih rendah dari kemarin" akan terbaca seperti bencana.
  const berjalan = periode.sampai < periode.akhirPenuh || periode.dari === kini

  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">Laporan penjualan</h1>

      <div className="flex overflow-hidden rounded-lg ring-1 ring-stone-300">
        {MODE.map((m) => (
          <button
            key={m.nilai}
            // Pindah mode selalu kembali ke periode terkini. Mempertahankan
            // "3 langkah mundur" lintas mode berarti menekan Bulan dari
            // minggu lalu melemparkan orang ke September tanpa diminta.
            onClick={() => ubah({ mode: m.nilai, geser: null })}
            className={`flex-1 py-2 text-sm font-semibold ${
              mode === m.nilai ? 'bg-stone-900 text-white' : 'bg-white text-stone-500'
            }`}
          >
            {m.label}
          </button>
        ))}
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
              onClick={() => ubah({ semua: nilai ? '1' : null })}
              className={`flex-1 truncate py-2 text-sm font-semibold ${
                semuaToko === nilai ? 'bg-stone-900 text-white' : 'bg-white text-stone-500'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      <div className="flex items-center gap-2">
        <button
          onClick={() => ubah({ geser: String(geser - 1) })}
          aria-label="Periode sebelumnya"
          className="rounded-lg px-3 py-2 text-lg leading-none text-stone-500 ring-1 ring-stone-300 hover:bg-white"
        >
          ‹
        </button>
        <div className="min-w-0 flex-1 text-center">
          <p className="truncate text-sm font-semibold">{periode.judul}</p>
          {berjalan && (
            <p className="text-[11px] text-stone-400">
              {periode.dari === periode.akhirPenuh
                ? 'hari ini belum selesai'
                : `baru sampai ${tanggalSedang(periode.sampai)}`}
            </p>
          )}
        </div>
        <button
          onClick={() => ubah({ geser: String(geser + 1) })}
          disabled={geser >= 0}
          aria-label="Periode berikutnya"
          className="rounded-lg px-3 py-2 text-lg leading-none text-stone-500 ring-1 ring-stone-300 hover:bg-white disabled:opacity-30"
        >
          ›
        </button>
      </div>

      {galat && <Galat pesan={galat} />}

      {sibuk ? (
        <Spinner teks="Menghitung…" />
      ) : !rekap ? null : (
        <>
          <Ringkasan
            rekap={rekap}
            berjalan={berjalan}
            belumLengkapDatanya={belumLengkapDatanya}
            mulaiDiTengah={mulaiDiTengah}
          />
          <Barang isi={rekap.barang} />
        </>
      )}
    </div>
  )
}

function Ringkasan({
  rekap,
  berjalan,
  belumLengkapDatanya,
  mulaiDiTengah,
}: {
  rekap: Rekap
  berjalan: boolean
  belumLengkapDatanya: boolean
  mulaiDiTengah: boolean
}) {
  const b = rekap.banding

  return (
    <section className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-stone-200">
      <p className="text-2xl font-bold tabular-nums">{rupiah(rekap.omzet)}</p>
      <p className="mt-0.5 text-sm text-stone-500">
        {rekap.nota} nota · {pcs(rekap.pcs)}
      </p>

      {mulaiDiTengah && rekap.mulai_data && (
        <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-800">
          Periode ini belum penuh datanya — penjualan baru mulai dicatat di aplikasi pada{' '}
          {tanggalSedang(rekap.mulai_data)}. Yang sebelum itu ada, tapi tidak di sini.
        </p>
      )}

      {b && !belumLengkapDatanya && (
        <div className="mt-3 border-t border-stone-100 pt-3">
          <Selisih kini={rekap} lalu={b} />
          <p className="mt-1 text-[11px] text-stone-400">
            dibanding {tanggalSedang(b.dari)}
            {b.dari !== b.sampai && ` – ${tanggalSedang(b.sampai)}`}
            {/* Disebut terang-terangan kalau pembandingnya dipotong, supaya
                tidak ada yang mengira ini dibandingkan dengan periode penuh.
                Untuk mode Hari tidak perlu: satu hari lawan satu hari sudah
                jelas dari tanggalnya sendiri. */}
            {berjalan && b.dari !== b.sampai && ' — sama-sama ' + jumlahHari(b.dari, b.sampai) + ' hari'}
            {': '}
            {rupiah(b.omzet)} · {b.nota} nota
          </p>
        </div>
      )}

      {b && belumLengkapDatanya && (
        <p className="mt-3 border-t border-stone-100 pt-3 text-[11px] leading-relaxed text-stone-500">
          {/* Kalau kotak kuning di atas sudah menyebut kapan pencatatan
              dimulai, keterangannya tidak perlu diulang panjang lebar di sini.
              Dua paragraf yang mengatakan hal yang sama membuat keduanya
              berhenti dibaca. */}
          {mulaiDiTengah ? (
            <>Tidak dibandingkan dengan periode sebelumnya — datanya belum ada.</>
          ) : (
            <>
              Tidak dibandingkan: sebagian periode sebelumnya jatuh sebelum{' '}
              {rekap.mulai_data && tanggalSedang(rekap.mulai_data)}, waktu penjualan mulai
              dicatat di aplikasi ini. Angkanya akan terlihat naik tajam padahal cuma
              catatannya yang belum ada.
            </>
          )}
        </p>
      )}
    </section>
  )
}

/** Selisih omzet terhadap periode pembanding, dalam persen. */
function Selisih({ kini, lalu }: { kini: RekapAngka; lalu: RekapAngka }) {
  if (lalu.omzet === 0) {
    return (
      <p className="text-sm text-stone-500">
        {kini.omzet > 0 ? 'Periode pembanding tidak ada penjualan.' : 'Belum ada penjualan.'}
      </p>
    )
  }

  const beda = ((kini.omzet - lalu.omzet) / lalu.omzet) * 100
  const naik = beda >= 0
  // Di bawah satu persen disebut "hampir sama". "+0%" terbaca seperti tidak
  // ada perubahan sama sekali, dan "+0,3%" terbaca seperti ketelitian yang
  // tidak dimiliki angka ini.
  const datar = Math.abs(beda) < 1

  return (
    <p className={`text-sm font-semibold ${datar ? 'text-stone-500' : naik ? 'text-emerald-700' : 'text-rose-700'}`}>
      {datar
        ? 'Hampir sama dengan periode sebelumnya'
        : `${naik ? '▲' : '▼'} ${Math.abs(Math.round(beda))}% ${naik ? 'lebih tinggi' : 'lebih rendah'}`}
    </p>
  )
}

function jumlahHari(dari: string, sampai: string): number {
  const ms = new Date(sampai + 'T00:00:00Z').getTime() - new Date(dari + 'T00:00:00Z').getTime()
  return Math.round(ms / 86_400_000) + 1
}

/**
 * Rincian barang yang terjual, dikelompokkan per model.
 *
 * Diurutkan dari rupiah terbesar, bukan pcs. Barang murah yang laku banyak
 * akan selalu menang kalau diurutkan per pcs, dan yang ingin diketahui dari
 * laporan penjualan adalah dari mana uangnya datang.
 */
function Barang({ isi }: { isi: BarisTerjual[] }) {
  const model = useMemo(() => {
    const kumpul = new Map<string, BarisTerjual[]>()
    for (const b of isi) {
      const k = `${b.kode}\u0000${b.nama}`
      const m = kumpul.get(k)
      if (m) m.push(b)
      else kumpul.set(k, [b])
    }
    return [...kumpul.values()]
      .map((ukuran) => ({
        kode: ukuran[0].kode,
        nama: ukuran[0].nama,
        pcs: ukuran.reduce((n, x) => n + x.pcs, 0),
        nilai: ukuran.reduce((n, x) => n + x.nilai, 0),
        ukuran: [...ukuran].sort((a, b) => bandingkanUkuran(a.ukuran, b.ukuran)),
      }))
      .sort((a, b) => b.nilai - a.nilai)
  }, [isi])

  if (model.length === 0) {
    return <Kosong teks="Belum ada penjualan di periode ini." />
  }

  return (
    <section className="space-y-2">
      <h2 className="flex items-baseline gap-2 text-sm font-bold">
        Barang terjual
        <span className="text-xs font-semibold text-stone-400">{model.length} model</span>
      </h2>

      <ul className="space-y-2">
        {model.map((m) => (
          <li key={m.kode + m.nama} className="overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-stone-200">
            <div className="px-4 pt-3">
              <div className="flex items-baseline gap-2">
                <span className="rounded bg-stone-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold leading-relaxed">
                  {m.kode}
                </span>
                <span className="min-w-0 flex-1 truncate text-sm font-semibold">{m.nama}</span>
              </div>
              <p className="mt-0.5 flex items-baseline gap-2 text-sm">
                <span className="font-bold tabular-nums">{rupiah(m.nilai)}</span>
                <span className="text-[11px] text-stone-400">{pcs(m.pcs)}</span>
              </p>
            </div>

            {/* Rincian per ukuran hanya ditampilkan kalau memang lebih dari
                satu. Satu ukuran berarti barisnya cuma mengulang angka yang
                sudah tertulis di atasnya. */}
            {m.ukuran.length > 1 && (
              <ul className="mt-2 divide-y divide-stone-100 border-t border-stone-100 bg-stone-50/60">
                {m.ukuran.map((u) => (
                  <li key={u.ukuran} className="flex items-center gap-3 px-4 py-1.5 text-xs">
                    <span className="w-16 shrink-0 font-semibold text-stone-700">{u.ukuran}</span>
                    <span className="flex-1 tabular-nums text-stone-500">{pcs(u.pcs)}</span>
                    <span className="shrink-0 tabular-nums text-stone-600">{rupiah(u.nilai)}</span>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

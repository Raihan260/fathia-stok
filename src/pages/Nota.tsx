import { useEffect, useState } from 'react'
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom'
import {
  NOTA_PER_HALAMAN,
  ambilTransaksi,
  ambilTransaksiSatu,
  batalkanNota,
  hitungNotaBatal,
  pindahTanggalNota,
  pesanGalat,
} from '../lib/api'
import { useToko } from '../store/toko'
import type { Transaksi } from '../lib/types'
import { hariIni, jamSingkat, pcs, rupiah, tanggalPanjang, tanggalRingkas } from '../lib/types'
import { Galat, Kosong, Spinner } from '../components/ui'

/** Daftar nota toko ini, terbaru dulu, dikelompokkan per tanggal. */
export default function Nota({ admin = false }: { admin?: boolean }) {
  const sesi = useToko((s) => s.sesi)
  const lokasi = useLocation()
  const [daftar, setDaftar] = useState<Transaksi[]>([])
  const [sibuk, setSibuk] = useState(true)
  const [galat, setGalat] = useState<string | null>(null)

  /*
   * Cakupan: toko yang sedang dibuka saja, atau semua toko kategorinya.
   *
   * Bawaannya toko ini, karena pertanyaan yang muncul di lantai toko hampir
   * selalu tentang nota yang baru saja dibuat di sini — "tadi Bu Ani ambil
   * apa saja". Nota toko sebelah di tengah daftar cuma jadi gangguan saat
   * mencari yang itu.
   *
   * Pilihannya hanya muncul kalau kategorinya memang punya lebih dari satu
   * toko. Menawarkan "semua toko" pada kategori bertoko tunggal adalah
   * saringan yang tidak menyaring apa pun.
   */
  const banyakToko = (sesi?.tokoSekategori ?? 1) > 1

  /*
   * Cakupan dan kata pencarian disimpan di ALAMAT halaman, bukan di dalam
   * komponennya.
   *
   * Sebagai state biasa keduanya ikut hilang begitu halaman ini dilepas —
   * yaitu tepat saat sebuah nota dibuka. Kembali dari nota lalu mendapati
   * daftarnya sudah balik ke toko ini sendiri adalah kehilangan tempat yang
   * harus dicari ulang, tiap kali. Alamat halaman justru benda yang memang
   * dipulihkan oleh tombol kembali.
   *
   * `replace` dipakai supaya menekan tab atau mengetik tidak menumpuk riwayat
   * langkah; kalau menumpuk, tombol kembali dari nota akan memundurkan satu
   * per satu setiap ketukan yang pernah dilakukan.
   */
  const [param, setParam] = useSearchParams()
  const semuaToko = param.get('semua') === '1'
  const q = param.get('cari') ?? ''

  /*
   * Saringan nota dibatalkan — hanya untuk admin.
   *
   * Nota yang dibatalkan sengaja hilang dari daftar harian supaya angkanya
   * tidak menipu. Tapi hilang sama sekali berarti tidak ada yang bisa
   * memeriksa: staf boleh membatalkan sendiri, dan pembatalan yang tak
   * terlihat siapa pun adalah tempat paling nyaman untuk menyembunyikan
   * barang yang keluar tanpa setoran. Jadi notanya tetap ada, satu ketukan
   * jauhnya, dan jumlahnya ditampilkan tanpa perlu dicari.
   */
  const lihatBatal = admin && param.get('batal') === '1'
  const [jumlahBatal, setJumlahBatal] = useState(0)

  function ubahParam(baru: { semua?: boolean; cari?: string; batal?: boolean }) {
    const p = new URLSearchParams(param)
    if (baru.semua !== undefined) baru.semua ? p.set('semua', '1') : p.delete('semua')
    if (baru.cari !== undefined) baru.cari ? p.set('cari', baru.cari) : p.delete('cari')
    if (baru.batal !== undefined) baru.batal ? p.set('batal', '1') : p.delete('batal')
    setParam(p, { replace: true })
  }

  /*
   * Dimuat sepotong demi sepotong, bukan sekaligus.
   *
   * Sebelumnya halaman ini mengambil 100 nota terakhir dan berhenti di situ.
   * Begitu notanya lewat 100 — Gamis Anak sudah 181 — yang lebih lama tidak
   * pernah terambil, dan dari layar tampak seperti hilang. `adaLagi` dipakai
   * untuk tahu apakah masih ada sisanya: kalau satu muatan datang penuh,
   * kemungkinan besar masih ada lanjutannya.
   */
  const [adaLagi, setAdaLagi] = useState(false)
  const [muatLagi, setMuatLagi] = useState(false)

  const tokoKueri = semuaToko ? null : (sesi?.toko.id ?? null)

  // Mengetik tidak langsung menembak database tiap huruf.
  const [cariTunda, setCariTunda] = useState(q)
  useEffect(() => {
    const t = setTimeout(() => setCariTunda(q), 250)
    return () => clearTimeout(t)
  }, [q])

  useEffect(() => {
    if (!sesi) return
    setSibuk(true)
    ambilTransaksi(sesi.kategori.id, tokoKueri, {
      hanyaBatal: lihatBatal,
      cari: cariTunda,
    })
      .then((d) => {
        setDaftar(d)
        setAdaLagi(d.length === NOTA_PER_HALAMAN)
        setGalat(null)
      })
      .catch((e) => setGalat(pesanGalat(e)))
      .finally(() => setSibuk(false))
    if (admin) {
      hitungNotaBatal(sesi.kategori.id, tokoKueri)
        .then(setJumlahBatal)
        .catch(() => setJumlahBatal(0)) // angka pengawasan, bukan hal yang boleh menggagalkan halaman
    }
  }, [sesi?.kategori.id, tokoKueri, semuaToko, lihatBatal, admin, cariTunda])

  async function ambilLanjutannya() {
    if (!sesi) return
    setMuatLagi(true)
    try {
      const d = await ambilTransaksi(sesi.kategori.id, tokoKueri, {
        hanyaBatal: lihatBatal,
        cari: cariTunda,
        lewati: daftar.length,
      })
      setDaftar([...daftar, ...d])
      setAdaLagi(d.length === NOTA_PER_HALAMAN)
    } catch (e) {
      setGalat(pesanGalat(e))
    } finally {
      setMuatLagi(false)
    }
  }

  const kueri = q.trim().toLowerCase()
  const tampil = daftar

  // Dikelompokkan per tanggal supaya terbaca sebagai catatan harian, bukan
  // satu daftar panjang tanpa jeda.
  const perTanggal = new Map<string, Transaksi[]>()
  for (const t of tampil) {
    const k = t.tanggal
    perTanggal.set(k, [...(perTanggal.get(k) ?? []), t])
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-lg font-semibold">
          {lihatBatal ? 'Nota dibatalkan' : 'Riwayat nota'}
        </h1>
        <Link to="/jual" className="text-sm font-medium text-pink-700 hover:underline">
          ← Jual
        </Link>
      </div>

      {admin && (jumlahBatal > 0 || lihatBatal) && (
        <button
          onClick={() => ubahParam({ batal: !lihatBatal })}
          className="w-full rounded-lg bg-stone-100 px-3 py-2 text-left text-xs text-stone-600 hover:bg-stone-200"
        >
          {lihatBatal ? (
            <>← Kembali ke nota yang berlaku</>
          ) : (
            <>
              <span className="font-semibold">{jumlahBatal} nota dibatalkan</span> · lihat
            </>
          )}
        </button>
      )}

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
              onClick={() => ubahParam({ semua: nilai })}
              className={`flex-1 truncate py-2 text-sm font-semibold ${
                semuaToko === nilai ? 'bg-stone-900 text-white' : 'bg-white text-stone-500'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      <input
        value={q}
        onChange={(e) => ubahParam({ cari: e.target.value })}
        type="search"
        placeholder="Cari nomor nota atau nama pembeli…"
        className="w-full rounded-lg border border-stone-300 px-4 py-2.5 outline-none focus:border-pink-600"
      />

      {galat && <Galat pesan={galat} />}
      {sibuk ? (
        <Spinner />
      ) : tampil.length === 0 ? (
        <Kosong
          teks={
            kueri
              ? `Tidak ada nota yang cocok dengan "${q}".`
              : lihatBatal
                ? 'Tidak ada nota yang dibatalkan.'
                : banyakToko && !semuaToko && sesi
                  ? `Belum ada nota dari ${sesi.toko.nama}.`
                  : 'Belum ada nota.'
          }
        />
      ) : (
        <div className="space-y-5">
          {[...perTanggal.entries()].map(([tanggal, isi]) => (
            <section key={tanggal} className="space-y-2">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-stone-400">
                {tanggalPanjang(tanggal)}
              </h2>
              <ul className="space-y-2">
                {isi.map((t) => (
                  <li key={t.id}>
                    <Link
                      to={`/nota/${t.id}`}
                      // Dibawa serta supaya tombol "← Riwayat nota" di dalam
                      // nota kembali ke daftar yang sama persis, bukan ke
                      // daftar bawaan.
                      state={{ dari: lokasi.search }}
                      className="flex items-center gap-3 rounded-xl bg-white px-4 py-3 shadow-sm ring-1 ring-stone-200 hover:bg-stone-50"
                    >
                      <span
                        className={`shrink-0 rounded px-2 py-0.5 font-mono text-xs font-bold text-white ${
                          t.dibatalkan_at ? 'bg-rose-700' : 'bg-stone-900'
                        }`}
                      >
                        {t.nomor}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-sm">
                        {t.pembeli ?? <span className="text-stone-400">tanpa nama</span>}
                        {/* Asal notanya disebut hanya saat daftarnya memuat
                            dua toko sekaligus. Saat disaring ke satu toko,
                            mengulang namanya di tiap baris tidak menambah
                            keterangan apa pun. */}
                        {semuaToko && t.lokasi?.nama && (
                          <span className="block text-[11px] text-stone-400">
                            {t.lokasi.nama}
                          </span>
                        )}
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block text-sm font-bold tabular-nums">
                          {rupiah(t.total)}
                        </span>
                        <span className="block text-[11px] text-stone-400">
                          {jamSingkat(t.created_at)}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}

          {adaLagi && (
            <button
              onClick={() => void ambilLanjutannya()}
              disabled={muatLagi}
              className="w-full rounded-xl border border-stone-300 py-3 text-sm font-medium text-stone-600 hover:bg-stone-50 disabled:opacity-60"
            >
              {muatLagi ? 'Memuat…' : 'Muat nota yang lebih lama'}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/** Satu nota, lengkap dengan barisnya. */
export function NotaDetail() {
  const { id } = useParams<{ id: string }>()
  const lokasi = useLocation()
  const kembaliKe = '/nota' + ((lokasi.state as { dari?: string } | null)?.dari ?? '')
  const [nota, setNota] = useState<Transaksi | null>(null)
  const [sibuk, setSibuk] = useState(true)
  const [galat, setGalat] = useState<string | null>(null)

  // Pembatalan dikonfirmasi lewat panel di halaman ini, bukan confirm() bawaan
  // peramban: tindakannya mengembalikan stok, dan itu perlu dijelaskan dengan
  // kalimat utuh — bukan satu baris di kotak sistem yang tidak bisa diatur.
  const [mintaBatal, setMintaBatal] = useState(false)
  const [alasan, setAlasan] = useState('')
  const [membatalkan, setMembatalkan] = useState(false)

  // Memindahkan tanggal tidak menyentuh stok sama sekali, jadi tidak perlu
  // peringatan sekeras pembatalan — cukup satu kolom tanggal dan satu tombol.
  const [mintaPindah, setMintaPindah] = useState(false)
  const [tanggalBaru, setTanggalBaru] = useState('')
  const [memindah, setMemindah] = useState(false)

  async function pindahTanggal() {
    if (!nota) return
    setMemindah(true)
    try {
      await pindahTanggalNota(nota.id, tanggalBaru)
      setNota(await ambilTransaksiSatu(nota.id))
      setMintaPindah(false)
      setGalat(null)
    } catch (e) {
      setGalat(pesanGalat(e))
    } finally {
      setMemindah(false)
    }
  }

  async function batalkan() {
    if (!nota) return
    setMembatalkan(true)
    try {
      await batalkanNota(nota.id, alasan)
      setNota(await ambilTransaksiSatu(nota.id))
      setMintaBatal(false)
      setGalat(null)
    } catch (e) {
      setGalat(pesanGalat(e))
    } finally {
      setMembatalkan(false)
    }
  }

  useEffect(() => {
    if (!id) return
    setSibuk(true)
    ambilTransaksiSatu(id)
      .then(setNota)
      .catch((e) => setGalat(pesanGalat(e)))
      .finally(() => setSibuk(false))
  }, [id])

  if (sibuk) return <Spinner />
  if (galat) return <Galat pesan={galat} />
  if (!nota) return <Kosong teks="Nota tidak ditemukan." />

  const item = nota.transaksi_item ?? []
  const totalPcs = item.reduce((t, b) => t + b.jumlah, 0)

  return (
    <div className="space-y-4">
      <Link to={kembaliKe} className="text-sm font-medium text-pink-700 hover:underline">
        ← Riwayat nota
      </Link>

      <article className="overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-stone-200">
        <header className="border-b border-dashed border-stone-300 px-4 py-4 text-center">
          <p className="font-mono text-lg font-bold">{nota.nomor}</p>
          <p className="mt-1 text-xs text-stone-500">
            {tanggalPanjang(nota.tanggal)} · {jamSingkat(nota.created_at)}
          </p>
          {/* Disebut hanya kalau memang berbeda. Nota susulan harus mengaku
              dirinya susulan — kalau tidak, nomor dan tanggalnya terbaca
              seperti nota yang dibuat hari itu juga. */}
          {nota.created_at.slice(0, 10) !== nota.tanggal &&
            // Kalau tanggal asalnya sama dengan hari pencatatan, kedua baris
            // menunjuk hari yang sama persis. Satu baris cukup; dua baris yang
            // mengatakan hal yang sama bikin orang mengira ada dua kejadian.
            nota.tanggal_asal !== nota.created_at.slice(0, 10) && (
              <p className="mt-0.5 text-[11px] text-amber-700">
                dicatat menyusul pada {tanggalRingkas(nota.created_at.slice(0, 10))}
              </p>
            )}
          {nota.tanggal_asal && nota.tanggal_asal !== nota.tanggal && (
            <p className="mt-0.5 text-[11px] text-amber-700">
              tanggalnya dipindah dari {tanggalRingkas(nota.tanggal_asal)}
            </p>
          )}
          <p className="mt-2 text-sm">
            {nota.pembeli ?? <span className="text-stone-400">Tanpa nama pembeli</span>}
          </p>
          {nota.lokasi?.nama && (
            <p className="mt-0.5 text-xs text-stone-500">{nota.lokasi.nama}</p>
          )}
        </header>

        <ul className="divide-y divide-stone-100">
          {item.map((b) => (
            <li key={b.id} className="px-4 py-3">
              <div className="flex items-baseline gap-2">
                <span className="rounded bg-stone-100 px-1.5 py-0.5 font-mono text-[11px] font-bold text-stone-700">
                  {b.kode}
                </span>
                <span className="flex-1 truncate text-sm font-medium">{b.nama}</span>
              </div>
              <div className="mt-1 flex items-baseline gap-2 text-sm text-stone-600">
                <span>Ukuran {b.ukuran}</span>
                <span className="tabular-nums">
                  {b.jumlah} × {rupiah(b.harga)}
                </span>
                <span className="ml-auto font-semibold tabular-nums text-stone-900">
                  {rupiah(b.subtotal)}
                </span>
              </div>
            </li>
          ))}
        </ul>

        <footer className="border-t border-dashed border-stone-300 px-4 py-4">
          <div className="flex items-baseline gap-2">
            <span className="flex-1 text-sm text-stone-500">
              {item.length} baris · {pcs(totalPcs)}
            </span>
            <span
              className={`text-xl font-bold tabular-nums ${
                nota.dibatalkan_at ? 'text-stone-400 line-through' : ''
              }`}
            >
              {rupiah(nota.total)}
            </span>
          </div>
          {nota.catatan && (
            <p className="mt-2 text-xs text-stone-500">Catatan: {nota.catatan}</p>
          )}
        </footer>
      </article>

      {nota.dibatalkan_at ? (
        <div className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-900 ring-1 ring-rose-200">
          <p className="font-semibold">Nota ini dibatalkan</p>
          <p className="mt-1 text-xs leading-relaxed">
            {tanggalPanjang(nota.dibatalkan_at.slice(0, 10))} ·{' '}
            {jamSingkat(nota.dibatalkan_at)}. Stoknya sudah dikembalikan ke toko.
            {nota.alasan_batal && <> Alasan: {nota.alasan_batal}</>}
          </p>
        </div>
      ) : mintaBatal ? (
        <div className="space-y-3 rounded-xl bg-rose-50 px-4 py-3 ring-1 ring-rose-200">
          <p className="text-sm font-semibold text-rose-900">Batalkan nota {nota.nomor}?</p>
          <p className="text-xs leading-relaxed text-rose-900">
            {pcs(totalPcs)} akan dikembalikan ke stok{' '}
            {nota.lokasi?.nama ?? 'toko asalnya'}. Notanya tidak dihapus — ia
            tetap tersimpan dan bisa dilihat admin, tapi tidak lagi dihitung
            sebagai penjualan.
          </p>
          <input
            value={alasan}
            onChange={(e) => setAlasan(e.target.value)}
            placeholder="Alasan (boleh kosong)"
            className="w-full rounded-lg border border-rose-200 bg-white px-3 py-2 text-sm outline-none focus:border-rose-500"
          />
          <div className="flex gap-2">
            <button
              onClick={() => setMintaBatal(false)}
              disabled={membatalkan}
              className="flex-1 rounded-lg border border-stone-300 bg-white py-2.5 text-sm font-medium text-stone-600 disabled:opacity-60"
            >
              Jangan
            </button>
            <button
              onClick={() => void batalkan()}
              disabled={membatalkan}
              className="flex-1 rounded-lg bg-rose-700 py-2.5 text-sm font-semibold text-white hover:bg-rose-800 disabled:opacity-60"
            >
              {membatalkan ? 'Membatalkan…' : 'Ya, batalkan'}
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          {mintaPindah ? (
            <div className="space-y-3 rounded-xl bg-amber-50 px-4 py-3 ring-1 ring-amber-200">
              <p className="text-sm font-semibold text-amber-900">
                Pindahkan nota {nota.nomor} ke tanggal lain?
              </p>
              <p className="text-xs leading-relaxed text-amber-900">
                Stok tidak berubah — yang dibetulkan cuma hari penjualannya.
                Nomornya ikut menyesuaikan deret hari yang baru, jadi bukan
                lagi {nota.nomor}.
              </p>
              <input
                type="date"
                value={tanggalBaru}
                max={hariIni()}
                onChange={(e) => setTanggalBaru(e.target.value)}
                className="w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm outline-none focus:border-amber-600"
              />
              <div className="flex gap-2">
                <button
                  onClick={() => setMintaPindah(false)}
                  disabled={memindah}
                  className="flex-1 rounded-lg border border-stone-300 bg-white py-2.5 text-sm font-medium text-stone-600 disabled:opacity-60"
                >
                  Jangan
                </button>
                <button
                  onClick={() => void pindahTanggal()}
                  disabled={memindah || !tanggalBaru}
                  className="flex-1 rounded-lg bg-amber-700 py-2.5 text-sm font-semibold text-white hover:bg-amber-800 disabled:opacity-60"
                >
                  {memindah ? 'Memindahkan…' : 'Pindahkan'}
                </button>
              </div>
            </div>
          ) : (
            <button
              onClick={() => {
                setTanggalBaru(nota.tanggal)
                setMintaPindah(true)
              }}
              className="w-full rounded-xl border border-stone-300 py-3 text-sm font-medium text-stone-600 hover:border-amber-400 hover:bg-amber-50 hover:text-amber-800"
            >
              Ubah tanggal penjualan
            </button>
          )}

          <button
            onClick={() => setMintaBatal(true)}
            className="w-full rounded-xl border border-stone-300 py-3 text-sm font-medium text-stone-600 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700"
          >
            Batalkan nota
          </button>
        </div>
      )}

      <p className="text-xs text-stone-400">
        Harga di nota ini adalah harga saat transaksi terjadi. Perubahan harga
        setelahnya tidak mengubah isi nota.
      </p>
    </div>
  )
}

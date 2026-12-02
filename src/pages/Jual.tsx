import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import Keranjang from '../components/Keranjang'
import { ambilNamaPembeli, catatPenjualanToko } from '../lib/api'
import { useToko } from '../store/toko'
import { hariIni, rupiah, tanggalRingkas } from '../lib/types'

/**
 * Mencatat penjualan. Satu pembeli reseller biasanya mengambil beberapa model
 * sekaligus, jadi bentuknya daftar belanja, bukan satu-satu.
 *
 * Penyimpanannya lewat catat_penjualan(): selain menurunkan stok, ia membuat
 * nota dengan salinan harga saat itu. Lima baris penjualan yang tidak saling
 * terhubung tidak bisa menjawab "tadi Bu Ani ambil apa saja".
 */
export default function Jual() {
  const sesi = useToko((s) => s.sesi)
  const [saran, setSaran] = useState<string[]>([])

  /*
   * Tanggal penjualan, bawaannya hari ini.
   *
   * Satu dua nota kadang terlewat dan baru dimasukkan keesokan harinya. Tanpa
   * ini, nota itu tercatat sebagai penjualan hari ini — hitungan dua hari
   * berturut-turut sama-sama salah, yang kemarin kurang dan yang hari ini
   * lebih.
   *
   * Dikembalikan ke hari ini tiap kali selesai menyimpan: lupa mengembalikan
   * sendiri berarti seluruh penjualan berikutnya ikut tercatat di tanggal
   * kemarin, dan itu kekeliruan yang jauh lebih besar daripada yang sedang
   * dibetulkan.
   */
  const [tanggal, setTanggal] = useState(hariIni())

  useEffect(() => {
    if (!sesi) return
    ambilNamaPembeli(sesi.kategori.id)
      .then(setSaran)
      .catch(() => setSaran([])) // saran nama bukan hal penting; diamkan saja
  }, [sesi?.kategori.id])

  return (
    <Keranjang
      judul="Jual"
      sumberId={sesi?.toko.id ?? null}
      tampilkanHarga
      pakaiPembeli
      saranPembeli={saran}
      tanggal={tanggal}
      onTanggal={setTanggal}
      labelSimpan="Simpan penjualan"
      petunjuk="Pilih produk, isi jumlah per ukuran, lalu tambahkan ke daftar. Ulangi untuk model lain, baru simpan sekali di akhir."
      atas={
        <Link to="/nota" className="text-sm font-medium text-pink-700 hover:underline">
          Riwayat nota →
        </Link>
      }
      onSimpan={async (baris, pembeli) => {
        if (!sesi) throw new Error('Toko belum dipilih')
        // Penjualan keluar dari TOKO yang sedang dibuka, bukan dari kategori:
        // gamis dewasa punya dua toko, dan hanya satu di antaranya yang
        // stoknya boleh berkurang.
        const nota = await catatPenjualanToko(sesi.toko.id, baris, pembeli, null, tanggal)
        // Nama baru langsung masuk saran, tanpa menunggu halaman dimuat ulang.
        if (pembeli && !saran.includes(pembeli)) setSaran([pembeli, ...saran])
        const susulan = tanggal !== hariIni() ? ` untuk ${tanggalRingkas(tanggal)}` : ''
        setTanggal(hariIni())
        return `Nota ${nota.nomor}${susulan} tersimpan · ${rupiah(nota.total)}`
      }}
    />
  )
}

// Logika GPS murni agar bisa diuji tanpa browser.
export type SampelGps = {
  lat: number;
  lng: number;
  acc: number;
  timestamp?: number;
};

export type HasilKalibrasiGps = {
  lat: number;
  lng: number;
  jumlahSampel: number;
  jumlahDipakai: number;
  akurasiTerbaik: number;
  akurasiRataRata: number;
  akurasiEstimasi: number;
  sebaranMeter: number;
  jarakDariTitikLama: number;
};

export function jarakMeter(a: number, b: number, c: number, d: number): number {
  const R = 6371000;
  const t = (x: number) => (x * Math.PI) / 180;
  const h =
    Math.sin(t(c - a) / 2) ** 2 +
    Math.cos(t(a)) * Math.cos(t(c)) * Math.sin(t(d - b) / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.min(1, Math.sqrt(h))));
}

const sampelValid = (s: SampelGps) =>
  Number.isFinite(s?.lat) &&
  Number.isFinite(s?.lng) &&
  Number.isFinite(s?.acc) &&
  s.lat >= -90 &&
  s.lat <= 90 &&
  s.lng >= -180 &&
  s.lng <= 180 &&
  s.acc > 0;

function rataTertimbang(samples: SampelGps[]) {
  let bobotTotal = 0;
  let lat = 0;
  let lng = 0;
  for (const s of samples) {
    // Sampel yang akurasinya dua kali lebih baik mendapat bobot empat kali.
    const bobot = 1 / Math.max(1, s.acc) ** 2;
    bobotTotal += bobot;
    lat += s.lat * bobot;
    lng += s.lng * bobot;
  }
  return {
    lat: lat / bobotTotal,
    lng: lng / bobotTotal,
    akurasiEstimasi: Math.sqrt(1 / bobotTotal),
  };
}

/**
 * Memilih sampel yang memenuhi batas akurasi, membuang outlier yang jauh dari
 * pusat awal, lalu menghitung rata-rata tertimbang akurasi. Mengembalikan null
 * bila tidak ada sampel yang cukup akurat; pemanggil harus meminta pengguna
 * berpindah ke area terbuka dan mencoba lagi, bukan menyimpan titik kasar.
 */
export function ringkasSampelKalibrasi(
  samples: SampelGps[],
  titikLama: { lat: number; lng: number },
  batasAkurasi = 50,
): HasilKalibrasiGps | null {
  const valid = (samples || []).filter(sampelValid);
  const batas = Math.min(50, Math.max(5, Number(batasAkurasi) || 50));
  const akurat = valid.filter((s) => s.acc <= batas).sort((a, b) => a.acc - b.acc);
  if (!akurat.length) return null;

  let dipakai = akurat;
  if (akurat.length >= 3) {
    // Pusat awal memakai median koordinat (robust): satu outlier jauh tidak
    // menarik pusat seperti rata-rata, jadi outlier benar-benar terbuang.
    const median = (nilai: number[]) => {
      const urut = [...nilai].sort((a, b) => a - b);
      const tengah = Math.floor(urut.length / 2);
      return urut.length % 2 ? urut[tengah] : (urut[tengah - 1] + urut[tengah]) / 2;
    };
    const pusatAwal = {
      lat: median(akurat.map((s) => s.lat)),
      lng: median(akurat.map((s) => s.lng)),
    };
    const tanpaOutlier = akurat.filter((s) => {
      const jarak = jarakMeter(pusatAwal.lat, pusatAwal.lng, s.lat, s.lng);
      return jarak <= Math.max(40, s.acc * 3);
    });
    // Jangan sampai pembuangan outlier menyisakan terlalu sedikit sampel.
    if (tanpaOutlier.length >= 2) dipakai = tanpaOutlier;
  }

  const hasil = rataTertimbang(dipakai);
  const sebaran = dipakai.length
    ? Math.max(...dipakai.map((s) => jarakMeter(hasil.lat, hasil.lng, s.lat, s.lng)))
    : 0;
  const lat = Number(hasil.lat.toFixed(7));
  const lng = Number(hasil.lng.toFixed(7));

  return {
    lat,
    lng,
    jumlahSampel: valid.length,
    jumlahDipakai: dipakai.length,
    akurasiTerbaik: Math.round(Math.min(...dipakai.map((s) => s.acc))),
    akurasiRataRata: Math.round(
      dipakai.reduce((total, s) => total + s.acc, 0) / dipakai.length,
    ),
    // Estimasi tidak dibuat terlalu optimistis: sebaran sampel ikut dihitung.
    akurasiEstimasi: Math.max(1, Math.round(Math.max(hasil.akurasiEstimasi, sebaran / 2))),
    sebaranMeter: sebaran,
    jarakDariTitikLama: jarakMeter(titikLama.lat, titikLama.lng, lat, lng),
  };
}

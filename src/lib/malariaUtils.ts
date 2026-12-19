import type {
  EndemicityLevel,
  MalariaRegion,
  NominatimResult,
  PriorityLevel,
  PublicSettings,
  ScreeningReport,
} from '../types/malaria';
import {
  LAB_RESULT_LABELS,
  PLASMODIUM_LABELS,
  REPORT_STATUS_LABELS,
  STRATA_META,
  TRAVEL_PURPOSE_LABELS,
} from '../types/malaria';

export function incidenceToLevel(api: number): Exclude<EndemicityLevel, 'tidak_diketahui'> {
  if (api > 5) return 'tinggi';
  if (api >= 1) return 'sedang';
  if (api > 0) return 'rendah';
  return 'bebas';
}

export function generateReferenceCode(): string {
  const now = new Date();
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let rand = '';
  const arr = new Uint8Array(4);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(arr);
    for (let i = 0; i < 4; i++) rand += chars[arr[i] % chars.length];
  } else {
    for (let i = 0; i < 4; i++) rand += chars[Math.floor(Math.random() * chars.length)];
  }
  return `SM-${yy}${mm}-${rand}`;
}

export function calculateScreeningPriority(
  level: EndemicityLevel,
  symptoms: string[],
  hasFever: boolean,
): PriorityLevel {
  const activeSymptoms = symptoms.filter((s) => s !== 'Tidak Ada Gejala');
  const hasAnySymptom = hasFever || activeSymptoms.length > 0;

  if (level === 'tinggi' && hasAnySymptom) return 'tinggi';
  if (hasFever && (level === 'sedang' || level === 'rendah' || level === 'tidak_diketahui')) return 'tinggi';
  if (level === 'tinggi') return 'sedang';
  if (level === 'sedang' && hasAnySymptom) return 'tinggi';
  if (level === 'sedang') return 'sedang';
  if (hasFever) return 'sedang';
  return 'rendah';
}

export function formatApiNumber(api: number | string | null | undefined): string {
  if (api === null || api === undefined || api === '') return 'Belum terdata';
  const num = typeof api === 'number' ? api : Number(api);
  if (!Number.isFinite(num)) return String(api);
  if (num === 0) return '0,00 / 1.000';
  if (num < 1) return `${num.toFixed(2).replace('.', ',')} / 1.000`;
  return `${num.toFixed(1).replace('.', ',')} / 1.000`;
}

export function normalizeWaPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('8')) return `62${digits}`;
  return digits;
}

export function buildCitizenToStaffWaUrl(
  settings: PublicSettings,
  report: {
    referenceCode: string;
    fullName: string;
    phone: string;
    currentAddress: string;
    originName: string;
    originCountry: string;
    endemicityLevel: EndemicityLevel;
    arrivalDate: string;
    symptoms: string[];
    priority: PriorityLevel;
  },
): string | null {
  const waNumber = normalizeWaPhone(settings.whatsappNumber);
  if (!waNumber) return null;

  const strata = STRATA_META[report.endemicityLevel];
  const prioText =
    report.priority === 'tinggi'
      ? 'PRIORITAS TINGGI (Segera Periksa)'
      : report.priority === 'sedang'
        ? 'PRIORITAS SEDANG (Dijadwalkan)'
        : 'Pemantauan Mandiri';

  const lines = [
    `Halo Petugas ${settings.puskesmasName},`,
    `Saya telah mengisi laporan skrining migrasi malaria melalui SiagaMalaria:`,
    ``,
    `Kode Laporan: ${report.referenceCode}`,
    `Nama: ${report.fullName}`,
    `No. HP: ${report.phone}`,
    `Domisili: ${report.currentAddress}`,
    `Daerah Asal: ${report.originName} (${report.originCountry})`,
    `Status Zona: ${strata.label} (${strata.zoneName})`,
    `Tanggal Tiba: ${report.arrivalDate}`,
    `Gejala: ${report.symptoms.length > 0 ? report.symptoms.join(', ') : 'Tidak ada gejala'}`,
    `Prioritas: ${prioText}`,
    ``,
    `Mohon arahan untuk tindak lanjut pemeriksaan di Puskesmas. Terima kasih.`,
  ];

  return `https://wa.me/${waNumber}?text=${encodeURIComponent(lines.join('\n'))}`;
}

export function buildStaffToCitizenWaUrl(
  settings: PublicSettings,
  report: ScreeningReport,
): string | null {
  const waNumber = normalizeWaPhone(report.phone);
  if (!waNumber) return null;

  const scheduleLine = report.scheduledDate
    ? `Jadwal pemeriksaan yang disarankan: *${report.scheduledDate}* di ${settings.puskesmasName} (${settings.serviceHours}).`
    : `Mohon kesediaan Bapak/Ibu hadir ke ${settings.puskesmasName} (${settings.serviceHours}) untuk skrining awal (RDT/mikroskopis malaria).`;

  const lines = [
    `Assalamu'alaikum / Salam sehat, Bapak/Ibu ${report.fullName}.`,
    `Kami dari petugas surveilans malaria *${settings.puskesmasName}* menindaklanjuti laporan skrining Anda (Kode: *${report.referenceCode}*).`,
    ``,
    scheduleLine,
    report.staffNotes ? `Catatan petugas: ${report.staffNotes}` : '',
    ``,
    `Bila mengalami demam tinggi, menggigil, atau sakit kepala berat, silakan segera datang ke layanan kesehatan.`,
    `Terima kasih atas kerja samanya.`,
  ].filter(Boolean);

  return `https://wa.me/${waNumber}?text=${encodeURIComponent(lines.join('\n'))}`;
}

export function formatIndonesianDate(isoDate: string): string {
  if (!isoDate) return '-';
  const parsed = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function formatTimestamp(ts: { toDate?: () => Date } | null | undefined): string {
  if (!ts || typeof ts.toDate !== 'function') return '-';
  return ts.toDate().toLocaleString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function matchNominatimToRegion(
  nom: NominatimResult,
  regions: MalariaRegion[],
): { matchedRegion: MalariaRegion | null; matchReason: string; displayPlace: string; countryName: string; isIndonesia: boolean } {
  const lat = Number(nom.lat);
  const lng = Number(nom.lon);
  const countryCode = (nom.address?.country_code || '').toLowerCase();
  const countryName = nom.address?.country || '';
  const isIndonesia = countryCode === 'id' || countryName.toLowerCase() === 'indonesia';
  const fullLower = nom.display_name.toLowerCase();

  const placeParts = [
    nom.address?.city,
    nom.address?.regency,
    nom.address?.county,
    nom.address?.town,
    nom.address?.municipality,
    nom.address?.state,
  ].filter(Boolean) as string[];
  const displayPlace = placeParts[0] || nom.display_name.split(',')[0].trim();

  if (isIndonesia) {
    const idRegions = regions.filter((r) => r.scope === 'indonesia');
    // 1. Direct name or alias match
    for (const reg of idRegions) {
      const cleanName = reg.name
        .toLowerCase()
        .replace(/^(kab\.|kota|kabupaten|kab\. & kota)\s*/g, '')
        .trim();
      if (cleanName.length >= 4 && fullLower.includes(cleanName)) {
        return {
          matchedRegion: reg,
          matchReason: `Cocok dengan wilayah acuan ${reg.name}`,
          displayPlace,
          countryName: 'Indonesia',
          isIndonesia: true,
        };
      }
      if (reg.aliases?.some((a) => a.length >= 3 && fullLower.includes(a.toLowerCase()))) {
        return {
          matchedRegion: reg,
          matchReason: `Cocok dengan wilayah acuan ${reg.name}`,
          displayPlace,
          countryName: 'Indonesia',
          isIndonesia: true,
        };
      }
    }

    // 2. Province match
    const stateLower = (nom.address?.state || '').toLowerCase();
    if (stateLower) {
      const sameProvince = idRegions.filter((r) => stateLower.includes(r.parentRegion.toLowerCase()));
      if (sameProvince.length > 0) {
        // Choose highest-risk reference or nearest within same province
        const sorted = [...sameProvince].sort(
          (a, b) => haversineKm(lat, lng, a.lat, a.lng) - haversineKm(lat, lng, b.lat, b.lng),
        );
        return {
          matchedRegion: sorted[0],
          matchReason: `Acuan terdekat di Provinsi ${sorted[0].parentRegion}`,
          displayPlace,
          countryName: 'Indonesia',
          isIndonesia: true,
        };
      }
    }

    // 3. Nearest coordinate fallback only if within 180 km
    const nearest = [...idRegions].sort(
      (a, b) => haversineKm(lat, lng, a.lat, a.lng) - haversineKm(lat, lng, b.lat, b.lng),
    )[0];
    if (nearest && haversineKm(lat, lng, nearest.lat, nearest.lng) <= 180) {
      return {
        matchedRegion: nearest,
        matchReason: `Titik terdekat: ${nearest.name} (sekitar ${Math.round(haversineKm(lat, lng, nearest.lat, nearest.lng))} km)`,
        displayPlace,
        countryName: 'Indonesia',
        isIndonesia: true,
      };
    }

    return {
      matchedRegion: null,
      matchReason: 'Wilayah Indonesia di luar daftar titik acuan lokal; perlu verifikasi manual petugas.',
      displayPlace,
      countryName: 'Indonesia',
      isIndonesia: true,
    };
  }

  // International matching by country ISO2, country name, or alias
  const globalRegions = regions.filter((r) => r.scope === 'luar_negeri');
  const match = globalRegions.find((r) => {
    if (r.iso2 && r.iso2.toLowerCase() === countryCode) return true;
    const cn = countryName.toLowerCase();
    if (cn && (r.country.toLowerCase() === cn || r.name.toLowerCase().includes(cn))) return true;
    if (r.aliases?.some((a) => fullLower.includes(a.toLowerCase()))) return true;
    return false;
  });

  if (match) {
    return {
      matchedRegion: match,
      matchReason: `Status negara ${match.name} (${match.source})`,
      displayPlace,
      countryName: countryName || match.country,
      isIndonesia: false,
    };
  }

  return {
    matchedRegion: null,
    matchReason: 'Negara belum tercantum pada basis data ringkas; verifikasi dengan peta WHO/CDC.',
    displayPlace,
    countryName: countryName || 'Luar Negeri',
    isIndonesia: false,
  };
}

/**
 * Fetches live malaria incidence rates per 1,000 from our cached Express proxy `/api/who-malaria`.
 * Falls back gracefully to direct public WHO GHO OData API when deployed statically (e.g. GitHub Pages).
 */
export async function fetchLiveWhoIncidence(): Promise<{
  byIso3: Record<string, { value: number; year: number }>;
  latestYear: number | null;
  sourceMode: 'proxy' | 'direct' | 'offline';
}> {
  try {
    const proxyRes = await fetch('/api/who-malaria');
    if (proxyRes.ok) {
      const json = (await proxyRes.json()) as {
        latestYear?: number | null;
        data?: Record<string, { value: number; year: number }>;
      };
      if (json.data && Object.keys(json.data).length > 0) {
        return {
          byIso3: json.data,
          latestYear: json.latestYear ?? null,
          sourceMode: 'proxy',
        };
      }
    }
  } catch {
    // Static host (e.g. GitHub Pages) or proxy unavailable -> try direct WHO public API
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const directUrl =
      'https://ghoapi.azureedge.net/api/MALARIA_EST_INCIDENCE?$select=SpatialDim,TimeDim,NumericValue&$filter=SpatialDimType%20eq%20%27COUNTRY%27%20and%20TimeDim%20ge%202021';
    const res = await fetch(directUrl, { signal: controller.signal });
    clearTimeout(timeout);
    if (res.ok) {
      const payload = (await res.json()) as {
        value?: Array<{ SpatialDim?: string; TimeDim?: number; NumericValue?: number }>;
      };
      const byIso3: Record<string, { value: number; year: number }> = {};
      let latestYear: number | null = null;
      for (const row of payload.value || []) {
        const iso3 = typeof row.SpatialDim === 'string' ? row.SpatialDim.toUpperCase() : '';
        const year = typeof row.TimeDim === 'number' ? row.TimeDim : 0;
        const val = typeof row.NumericValue === 'number' ? row.NumericValue : Number.NaN;
        if (!iso3 || iso3.length !== 3 || !Number.isFinite(val) || val < 0) continue;
        if (!byIso3[iso3] || year > byIso3[iso3].year) {
          byIso3[iso3] = { value: Math.round(val * 100) / 100, year };
        }
        if (latestYear === null || year > latestYear) latestYear = year;
      }
      if (Object.keys(byIso3).length > 0) {
        return { byIso3, latestYear, sourceMode: 'direct' };
      }
    }
  } catch {
    // CORS or offline -> fall back to bundled baseline WHO data
  }

  return { byIso3: {}, latestYear: null, sourceMode: 'offline' };
}

export async function searchNominatimLocations(query: string, signal?: AbortSignal): Promise<NominatimResult[]> {
  const trimmed = query.trim();
  if (trimmed.length < 3) return [];
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=5&accept-language=id,en&q=${encodeURIComponent(trimmed)}`;
  const res = await fetch(url, {
    signal,
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return [];
  const data = (await res.json()) as NominatimResult[];
  return Array.isArray(data) ? data : [];
}

function csvCell(val: unknown): string {
  const str = String(val ?? '');
  // Prevent CSV formula injection in Excel/Sheets
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function exportReportsCsv(reports: ScreeningReport[]): void {
  const headers = [
    'Kode Laporan',
    'Waktu Lapor',
    'Nama Lengkap',
    'Usia',
    'Jenis Kelamin',
    'No. WhatsApp',
    'Alamat Domisili',
    'Daerah Asal',
    'Negara Asal',
    'Strata Zona',
    'Nilai API',
    'Tanggal Tiba',
    'Lama Tinggal',
    'Tujuan Perjalanan',
    'Gejala',
    'Demam',
    'Riwayat Malaria',
    'Profilaksis',
    'Prioritas',
    'Status Tindak Lanjut',
    'Jadwal Periksa',
    'Hasil Lab',
    'Spesies Plasmodium',
    'Catatan Petugas',
    'Petugas Penangan',
  ];

  const rows = reports.map((r) => [
    r.referenceCode,
    formatTimestamp(r.createdAt),
    r.fullName,
    r.age,
    r.gender,
    r.phone,
    r.currentAddress,
    r.originName,
    r.originCountry,
    STRATA_META[r.endemicityLevel].label,
    r.apiValue,
    r.arrivalDate,
    r.stayDuration,
    TRAVEL_PURPOSE_LABELS[r.travelPurpose],
    r.symptoms.join('; '),
    r.hasFever ? 'Ya' : 'Tidak',
    r.previousMalaria ? 'Ya' : 'Tidak',
    r.tookProphylaxis ? 'Ya' : 'Tidak',
    r.priority.toUpperCase(),
    REPORT_STATUS_LABELS[r.status],
    r.scheduledDate,
    LAB_RESULT_LABELS[r.labResult],
    PLASMODIUM_LABELS[r.plasmodiumType],
    r.staffNotes,
    r.handledByEmail,
  ]);

  const csvContent =
    '\uFEFF' +
    [headers.map(csvCell).join(','), ...rows.map((row) => row.map(csvCell).join(','))].join('\r\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const today = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.download = `laporan-skrining-malaria-${today}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

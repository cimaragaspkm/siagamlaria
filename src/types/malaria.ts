import type { Timestamp } from 'firebase/firestore';

export type EndemicityLevel = 'tinggi' | 'sedang' | 'rendah' | 'bebas' | 'tidak_diketahui';
export type RegionScope = 'indonesia' | 'luar_negeri';
export type ReportStatus = 'menunggu' | 'terjadwal' | 'selesai';
export type LabResult = 'belum' | 'negatif' | 'positif_rdt' | 'positif_mikroskopis';
export type PlasmodiumType = 'tidak_ada' | 'falciparum' | 'vivax' | 'malariae' | 'ovale' | 'knowlesi' | 'mix';
export type TravelPurpose = 'pekerja' | 'pendatang' | 'mudik' | 'pelajar' | 'wisata' | 'dinas' | 'lainnya';
export type PriorityLevel = 'tinggi' | 'sedang' | 'rendah';
export type Gender = 'laki-laki' | 'perempuan';

export const SYMPTOM_OPTIONS = [
  'Demam',
  'Menggigil',
  'Berkeringat Dingin',
  'Sakit Kepala',
  'Nyeri Otot/Sendi',
  'Mual/Muntah',
  'Lemas / Tidak Nafsu Makan',
  'Tidak Ada Gejala',
] as const;

export type SymptomOption = (typeof SYMPTOM_OPTIONS)[number];

export interface MalariaRegion {
  id: string;
  name: string;
  parentRegion: string;
  country: string;
  iso3?: string;
  iso2?: string;
  scope: RegionScope;
  level: Exclude<EndemicityLevel, 'tidak_diketahui'>;
  api: number; // Annual Parasite Incidence or WHO incidence per 1,000 population
  lat: number;
  lng: number;
  notes: string;
  source: string;
  year?: number;
  isOverride?: boolean;
  aliases?: string[];
}

export interface ScreeningReport {
  id: string;
  referenceCode: string;
  fullName: string;
  age: number;
  gender: Gender;
  phone: string;
  currentAddress: string;
  originName: string;
  originCountry: string;
  originScope: RegionScope;
  endemicityLevel: EndemicityLevel;
  apiValue: string;
  arrivalDate: string;
  stayDuration: string;
  travelPurpose: TravelPurpose;
  symptoms: string[];
  hasFever: boolean;
  previousMalaria: boolean;
  tookProphylaxis: boolean;
  additionalNotes: string;
  priority: PriorityLevel;
  status: ReportStatus;
  scheduledDate: string;
  labResult: LabResult;
  plasmodiumType: PlasmodiumType;
  staffNotes: string;
  handledByEmail: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface RegionOverrideDoc {
  id: string;
  name: string;
  parentRegion: string;
  country: string;
  scope: RegionScope;
  level: Exclude<EndemicityLevel, 'tidak_diketahui'>;
  api: number;
  lat: number;
  lng: number;
  notes: string;
  source: string;
  updatedByEmail: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface PublicSettings {
  puskesmasName: string;
  address: string;
  serviceHours: string;
  whatsappNumber: string;
  hotlineNote: string;
  updatedByEmail: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface StaffMember {
  id: string;
  email: string;
  name: string;
  role: 'petugas';
  active: boolean;
  addedByEmail: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface NominatimResult {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
  type: string;
  address?: {
    country?: string;
    country_code?: string;
    state?: string;
    county?: string;
    city?: string;
    town?: string;
    village?: string;
    regency?: string;
    municipality?: string;
  };
}

export const STRATA_META: Record<
  EndemicityLevel,
  {
    label: string;
    shortLabel: string;
    zoneName: string;
    apiRange: string;
    color: string;
    fillColor: string;
    bgClass: string;
    textClass: string;
    borderClass: string;
    warningTitle: string;
    actionText: string;
  }
> = {
  tinggi: {
    label: 'Endemis Tinggi',
    shortLabel: 'Tinggi',
    zoneName: 'Zona Merah',
    apiRange: 'API > 5 / 1.000 penduduk',
    color: '#DC2626',
    fillColor: '#EF4444',
    bgClass: 'bg-red-50',
    textClass: 'text-red-800',
    borderClass: 'border-red-200',
    warningTitle: 'Peringatan: Daerah Endemis Tinggi Malaria (Zona Merah)',
    actionText:
      'Anda sangat dianjurkan mengisi formulir skrining surveilans migrasi agar petugas Puskesmas dapat menjadwalkan pemeriksaan darah (RDT/mikroskopis), terutama jika muncul demam atau menggigil.',
  },
  sedang: {
    label: 'Endemis Sedang',
    shortLabel: 'Sedang',
    zoneName: 'Zona Kuning',
    apiRange: 'API 1 – 5 / 1.000 penduduk',
    color: '#D97706',
    fillColor: '#F59E0B',
    bgClass: 'bg-amber-50',
    textClass: 'text-amber-800',
    borderClass: 'border-amber-200',
    warningTitle: 'Waspada: Daerah Endemis Sedang Malaria (Zona Kuning)',
    actionText:
      'Terdapat risiko penularan malaria tingkat sedang. Silakan isi formulir lapor mandiri untuk pemantauan dan skrining dini di Puskesmas bila diperlukan.',
  },
  rendah: {
    label: 'Endemis Rendah',
    shortLabel: 'Rendah',
    zoneName: 'Zona Hijau',
    apiRange: 'API < 1 / 1.000 penduduk',
    color: '#16A34A',
    fillColor: '#22C55E',
    bgClass: 'bg-emerald-50',
    textClass: 'text-emerald-800',
    borderClass: 'border-emerald-200',
    warningTitle: 'Risiko Rendah: Daerah Endemis Rendah (Zona Hijau)',
    actionText:
      'Angka penularan tergolong rendah. Tetap waspadai gejala demam hingga 30 hari setelah kepulangan. Bila ada keluhan atau ingin melapor, isi formulir skrining.',
  },
  bebas: {
    label: 'Bebas Malaria',
    shortLabel: 'Bebas',
    zoneName: 'Eliminasi',
    apiRange: 'API 0 · Tanpa kasus lokal ≥ 3 thn',
    color: '#0284C7',
    fillColor: '#38BDF8',
    bgClass: 'bg-sky-50',
    textClass: 'text-sky-800',
    borderClass: 'border-sky-200',
    warningTitle: 'Status Aman: Wilayah Bebas Malaria (Tahap Pemeliharaan)',
    actionText:
      'Tidak tercatat penularan lokal malaria dalam 3 tahun terakhir. Tetap lakukan pelaporan jika Anda sebelumnya sempat singgah di wilayah endemis atau mengalami demam.',
  },
  tidak_diketahui: {
    label: 'Perlu Verifikasi',
    shortLabel: 'Cek Manual',
    zoneName: 'Belum Terdata',
    apiRange: 'Data API belum tersedia',
    color: '#64748B',
    fillColor: '#94A3B8',
    bgClass: 'bg-slate-100',
    textClass: 'text-slate-700',
    borderClass: 'border-slate-300',
    warningTitle: 'Lokasi Ditemukan — Status Endemisitas Perlu Diverifikasi',
    actionText:
      'Data API spesifik wilayah ini belum tercatat di basis data lokal. Anda tetap dapat mengisi formulir lapor mandiri agar petugas Puskesmas membantu verifikasi.',
  },
};

export const TRAVEL_PURPOSE_LABELS: Record<TravelPurpose, string> = {
  pekerja: 'Pekerja / Proyek',
  pendatang: 'Pendatang Baru',
  mudik: 'Mudik / Pulang Kampung',
  pelajar: 'Pelajar / Mahasiswa / Santri',
  wisata: 'Wisata / Kunjungan Keluarga',
  dinas: 'Tugas Dinas / TNI-Polri',
  lainnya: 'Lainnya',
};

export const REPORT_STATUS_LABELS: Record<ReportStatus, string> = {
  menunggu: 'Menunggu Konfirmasi',
  terjadwal: 'Terjadwal Periksa',
  selesai: 'Selesai Ditangani',
};

export const LAB_RESULT_LABELS: Record<LabResult, string> = {
  belum: 'Belum Diperiksa',
  negatif: 'Negatif',
  positif_rdt: 'Positif (RDT)',
  positif_mikroskopis: 'Positif (Mikroskopis)',
};

export const PLASMODIUM_LABELS: Record<PlasmodiumType, string> = {
  tidak_ada: 'Tidak Ada / Belum Diketahui',
  falciparum: 'P. falciparum',
  vivax: 'P. vivax',
  malariae: 'P. malariae',
  ovale: 'P. ovale',
  knowlesi: 'P. knowlesi',
  mix: 'Infeksi Campuran (Mix)',
};

export const DEFAULT_SETTINGS: PublicSettings = {
  puskesmasName: 'UPTD Puskesmas Cimaragas',
  address: 'Kec. Cimaragas, Kab. Ciamis, Jawa Barat',
  serviceHours: 'Senin – Sabtu, 08.00 – 13.00 WIB (IGD/Darurat 24 Jam)',
  whatsappNumber: '',
  hotlineNote:
    'Skrining awal dan pemeriksaan RDT/mikroskopis malaria bagi warga bergejala atau riwayat perjalanan daerah endemis tersedia di layanan Puskesmas.',
  updatedByEmail: '',
};

import { useState } from 'react';
import { ArrowRight, CheckCircle2, ClipboardList, Microscope, ShieldAlert, Stethoscope } from 'lucide-react';
import type { PublicSettings } from '../types/malaria';
import { STRATA_META } from '../types/malaria';

interface GuidelinesViewProps {
  settings: PublicSettings;
  onStartReport: () => void;
  onOpenMap: () => void;
}

const CLINIC_IMAGE = '/src/assets/images/puskesmas_screening_clinic_1797675871618.jpg';
const LAB_IMAGE = '/src/assets/images/lab_microscopy_screening_1797675873461.jpg';

const STEPS = [
  {
    number: '01',
    title: 'Cek Asal Perjalanan',
    desc: 'Cari kabupaten/kota di Indonesia atau negara asal Anda pada Peta Risiko untuk mengetahui strata endemisitasnya.',
    icon: ShieldAlert,
  },
  {
    number: '02',
    title: 'Isi Form Lapor Mandiri',
    desc: 'Catat riwayat perjalanan, tanggal kepulangan, dan gejala yang dirasakan. Data terkirim langsung ke petugas Puskesmas.',
    icon: ClipboardList,
  },
  {
    number: '03',
    title: 'Skrining RDT atau Mikroskopis',
    desc: 'Petugas akan menghubungi Anda untuk jadwal pemeriksaan darah cepat (RDT) atau sediaan darah tebal/tipis di laboratorium.',
    icon: Microscope,
  },
  {
    number: '04',
    title: 'Tindak Lanjut & Edukasi',
    desc: 'Hasil positif segera ditatalaksana dengan obat standar ACT. Hasil negatif tetap diberi edukasi pemantauan gejala 30 hari.',
    icon: Stethoscope,
  },
];

export function GuidelinesView({ settings, onStartReport, onOpenMap }: GuidelinesViewProps) {
  const [clinicImgError, setClinicImgError] = useState(false);
  const [labImgError, setLabImgError] = useState(false);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-12">
      {/* Intro Hero Split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        <div className="lg:col-span-6 flex flex-col justify-center space-y-5">
          <p className="text-xs font-medium text-teal-800">
            Permenkes No. 22 Tahun 2022 · KMK No. HK.01.07/MENKES/1988/2024
          </p>
          <h1
            className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 leading-tight"
            style={{ textWrap: 'balance' }}
          >
            Panduan Surveilans Migrasi &amp; Strata Endemisitas Malaria
          </h1>
          <p className="text-base text-slate-600 leading-relaxed max-w-xl">
            Masyarakat yang baru pulang atau datang dari daerah endemis malaria berperan penting menjaga
            wilayah bebas malaria dari penularan kembali. Deteksi dini membantu pengobatan lebih cepat dan
            mencegah komplikasi.
          </p>
          <div className="flex flex-wrap gap-3 pt-1">
            <button
              type="button"
              onClick={onStartReport}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors cursor-pointer"
            >
              Isi Lapor Mandiri
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onOpenMap}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
            >
              Buka Peta Risiko
            </button>
          </div>
        </div>

        <div className="lg:col-span-6">
          <div className="h-64 sm:h-80 lg:h-full rounded-xl overflow-hidden border border-slate-200 bg-gradient-to-br from-teal-50 via-slate-100 to-sky-50">
            {!clinicImgError ? (
              <img
                src={CLINIC_IMAGE}
                alt="Ruang konsultasi skrining surveilans malaria di Puskesmas"
                referrerPolicy="no-referrer"
                onError={() => setClinicImgError(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center text-slate-600">
                <Stethoscope className="w-10 h-10 text-teal-700 mb-3" />
                <p className="font-semibold text-slate-800">{settings.puskesmasName}</p>
                <p className="text-sm text-slate-500 mt-1">{settings.serviceHours}</p>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Strata Table */}
      <section className="space-y-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900">
            Klasifikasi Warna &amp; Nilai API Resmi Kemenkes RI
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            Penentuan zona mengacu pada <em>Annual Parasite Incidence</em> (API), yaitu jumlah kasus positif
            malaria per 1.000 penduduk dalam satu tahun.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-sm text-left min-w-[640px]">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
              <tr>
                <th className="py-3 px-4">Strata Endemisitas</th>
                <th className="py-3 px-4">Kriteria API</th>
                <th className="py-3 px-4">Kode Warna</th>
                <th className="py-3 px-4">Tindakan yang Dianjurkan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {(['tinggi', 'sedang', 'rendah', 'bebas'] as const).map((key) => {
                const meta = STRATA_META[key];
                return (
                  <tr key={key} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3.5 px-4 font-semibold text-slate-900 whitespace-nowrap">
                      {meta.label}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                      {meta.apiRange}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span className="inline-flex items-center gap-2 text-xs font-medium text-slate-800">
                        <span
                          className="w-3 h-3 rounded-full shrink-0 border border-black/10"
                          style={{ backgroundColor: meta.color }}
                          aria-hidden="true"
                        />
                        {meta.zoneName}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-slate-600 leading-relaxed">{meta.actionText}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-slate-500">
          Untuk data luar negeri, SiagaMalaria menggunakan indikator insiden malaria per 1.000 penduduk dari{' '}
          <strong>WHO Global Health Observatory (GHO)</strong> dan <strong>WHO World Malaria Report</strong>.
          Beberapa negara besar hanya memiliki transmisi malaria di wilayah provinsi atau hutan tertentu.
        </p>
      </section>

      {/* Screening Workflow Steps */}
      <section className="space-y-5">
        <h2 className="text-xl sm:text-2xl font-bold text-slate-900">
          Alur Tindak Lanjut di Puskesmas
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {STEPS.map((step) => {
            const Icon = step.icon;
            return (
              <div
                key={step.number}
                className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between mb-4">
                    <span className="font-mono text-xs font-semibold text-teal-800 tabular-nums">
                      {step.number}
                    </span>
                    <Icon className="w-4 h-4 text-slate-400" />
                  </div>
                  <h3 className="text-base font-semibold text-slate-900 mb-2">{step.title}</h3>
                  <p className="text-sm text-slate-600 leading-relaxed">{step.desc}</p>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Symptoms & Lab Section */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="lg:col-span-5 h-56 lg:h-auto bg-slate-100">
          {!labImgError ? (
            <img
              src={LAB_IMAGE}
              alt="Pemeriksaan mikroskopis sediaan darah untuk skrining malaria di laboratorium"
              referrerPolicy="no-referrer"
              onError={() => setLabImgError(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center text-slate-600">
              <Microscope className="w-10 h-10 text-teal-700 mb-2" />
              <p className="text-sm font-medium">Pemeriksaan RDT &amp; Mikroskopis</p>
            </div>
          )}
        </div>
        <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-center space-y-4">
          <h2 className="text-xl font-bold text-slate-900">
            Gejala yang Harus Diwaspadai Hingga 30 Hari Setelah Pulang
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            Gejala malaria dapat muncul 7 hingga 30 hari (bahkan beberapa bulan pada jenis <em>P. vivax</em>)
            setelah kembali dari daerah endemis. Segera periksakan diri bila mengalami:
          </p>
          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-sm text-slate-700">
            {[
              'Demam (berkala atau terus-menerus)',
              'Menggigil disertai berkeringat dingin',
              'Sakit kepala berat & badan lemas',
              'Nyeri otot atau persendian',
              'Mual, muntah, atau nafsu makan turun',
              'Riwayat malaria sebelumnya yang kambuh',
            ].map((item) => (
              <li key={item} className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
          <div className="pt-3 border-t border-slate-100 text-xs text-slate-600 space-y-1">
            <p className="font-semibold text-slate-900">{settings.puskesmasName}</p>
            <p>{settings.address}</p>
            <p>{settings.serviceHours}</p>
          </div>
        </div>
      </section>
    </div>
  );
}

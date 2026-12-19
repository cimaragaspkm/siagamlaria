import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Copy,
  Loader2,
  MessageCircle,
  Send,
  ShieldCheck,
} from 'lucide-react';
import {
  SYMPTOM_OPTIONS,
  STRATA_META,
  TRAVEL_PURPOSE_LABELS,
  type EndemicityLevel,
  type Gender,
  type MalariaRegion,
  type PriorityLevel,
  type PublicSettings,
  type RegionScope,
  type TravelPurpose,
} from '../types/malaria';
import type { SelectedLocation } from './RiskMapExplorer';
import {
  buildCitizenToStaffWaUrl,
  calculateScreeningPriority,
  formatApiNumber,
  generateReferenceCode,
} from '../lib/malariaUtils';
import { submitScreeningReport } from '../lib/firestoreService';

interface ScreeningFormProps {
  regions: MalariaRegion[];
  settings: PublicSettings;
  preselectedLocation: SelectedLocation | null;
  onBackToMap: () => void;
}

interface SubmittedSummary {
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
  telegramSent: boolean;
}

export function ScreeningForm({
  regions,
  settings,
  preselectedLocation,
  onBackToMap,
}: ScreeningFormProps) {
  const [originName, setOriginName] = useState(preselectedLocation?.name || '');
  const [originCountry, setOriginCountry] = useState(preselectedLocation?.country || 'Indonesia');
  const [originScope, setOriginScope] = useState<RegionScope>(preselectedLocation?.scope || 'indonesia');
  const [endemicityLevel, setEndemicityLevel] = useState<EndemicityLevel>(
    preselectedLocation?.level || 'tidak_diketahui',
  );
  const [apiValue, setApiValue] = useState(preselectedLocation?.apiValue || 'Belum terdata');

  const [fullName, setFullName] = useState('');
  const [age, setAge] = useState('');
  const [gender, setGender] = useState<Gender>('laki-laki');
  const [phone, setPhone] = useState('');
  const [currentAddress, setCurrentAddress] = useState('');
  const [arrivalDate, setArrivalDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [stayDuration, setStayDuration] = useState('');
  const [travelPurpose, setTravelPurpose] = useState<TravelPurpose>('mudik');
  const [symptoms, setSymptoms] = useState<string[]>([]);
  const [previousMalaria, setPreviousMalaria] = useState(false);
  const [tookProphylaxis, setTookProphylaxis] = useState(false);
  const [additionalNotes, setAdditionalNotes] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [submitted, setSubmitted] = useState<SubmittedSummary | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  // Sync if user picks another location from map
  useEffect(() => {
    if (!preselectedLocation) return;
    setOriginName(preselectedLocation.name);
    setOriginCountry(preselectedLocation.country);
    setOriginScope(preselectedLocation.scope);
    setEndemicityLevel(preselectedLocation.level);
    setApiValue(preselectedLocation.apiValue);
  }, [preselectedLocation]);

  const suggestedMatches = useMemo(() => {
    const q = originName.trim().toLowerCase();
    if (q.length < 2) return [];
    return regions
      .filter(
        (r) =>
          r.name.toLowerCase().includes(q) ||
          r.country.toLowerCase().includes(q) ||
          r.aliases?.some((a) => a.toLowerCase().includes(q)),
      )
      .slice(0, 4);
  }, [originName, regions]);

  const hasFever = symptoms.includes('Demam');
  const livePriority = useMemo(
    () => calculateScreeningPriority(endemicityLevel, symptoms, hasFever),
    [endemicityLevel, symptoms, hasFever],
  );

  const toggleSymptom = (item: string) => {
    setSymptoms((prev) => {
      if (item === 'Tidak Ada Gejala') {
        return prev.includes(item) ? [] : ['Tidak Ada Gejala'];
      }
      const withoutNone = prev.filter((s) => s !== 'Tidak Ada Gejala');
      return withoutNone.includes(item)
        ? withoutNone.filter((s) => s !== item)
        : [...withoutNone, item];
    });
  };

  const applyRegionSuggestion = (reg: MalariaRegion) => {
    setOriginName(reg.name);
    setOriginCountry(reg.country);
    setOriginScope(reg.scope);
    setEndemicityLevel(reg.level);
    setApiValue(formatApiNumber(reg.api));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const trimmedName = fullName.trim();
    const numericAge = Number(age);
    const trimmedPhone = phone.trim();
    const trimmedAddress = currentAddress.trim();
    const trimmedOrigin = originName.trim();

    if (trimmedName.length < 2) {
      setErrorMsg('Mohon isi nama lengkap minimal 2 huruf.');
      return;
    }
    if (!Number.isFinite(numericAge) || numericAge < 0 || numericAge > 120 || age === '') {
      setErrorMsg('Mohon masukkan usia yang valid (0–120 tahun).');
      return;
    }
    if (!/^[0-9+\-\s()]{6,24}$/.test(trimmedPhone)) {
      setErrorMsg('Mohon masukkan nomor WhatsApp/telepon yang valid.');
      return;
    }
    if (trimmedAddress.length < 5) {
      setErrorMsg('Mohon lengkapi alamat domisili saat ini (desa/dusun/RT-RW).');
      return;
    }
    if (trimmedOrigin.length < 2) {
      setErrorMsg('Mohon isi daerah atau negara asal perjalanan.');
      return;
    }
    if (!arrivalDate) {
      setErrorMsg('Mohon pilih tanggal tiba atau kembali.');
      return;
    }

    const finalSymptoms = symptoms.length > 0 ? symptoms : ['Tidak Ada Gejala'];
    const referenceCode = generateReferenceCode();

    setSubmitting(true);
    try {
      await submitScreeningReport({
        referenceCode,
        fullName: trimmedName,
        age: numericAge,
        gender,
        phone: trimmedPhone,
        currentAddress: trimmedAddress,
        originName: trimmedOrigin,
        originCountry: originCountry.trim() || (originScope === 'indonesia' ? 'Indonesia' : 'Luar Negeri'),
        originScope,
        endemicityLevel,
        apiValue,
        arrivalDate,
        stayDuration: stayDuration.trim(),
        travelPurpose,
        symptoms: finalSymptoms,
        hasFever,
        previousMalaria,
        tookProphylaxis,
        additionalNotes: additionalNotes.trim(),
        priority: livePriority,
      });

      // Best-effort optional Telegram Bot alert via server endpoint (silently skipped on static hosts)
      let telegramSent = false;
      try {
        const tgRes = await fetch('/api/notify-telegram', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            referenceCode,
            fullName: trimmedName,
            originName: trimmedOrigin,
            originCountry: originCountry.trim(),
            endemicityLevel,
            priority: livePriority,
            arrivalDate,
            hasFever,
            symptoms: finalSymptoms,
          }),
        });
        if (tgRes.ok) {
          const json = (await tgRes.json()) as { sent?: boolean };
          telegramSent = json.sent === true;
        }
      } catch {
        // Static hosting or Telegram not configured — WhatsApp button & dashboard remain active
      }

      setSubmitted({
        referenceCode,
        fullName: trimmedName,
        phone: trimmedPhone,
        currentAddress: trimmedAddress,
        originName: trimmedOrigin,
        originCountry: originCountry.trim() || 'Indonesia',
        endemicityLevel,
        arrivalDate,
        symptoms: finalSymptoms,
        priority: livePriority,
        telegramSent,
      });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      console.error('Submit screening error:', err);
      setErrorMsg(
        'Gagal menyimpan laporan ke server. Periksa koneksi internet Anda lalu coba kirim kembali.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (submitted) {
    const strata = STRATA_META[submitted.endemicityLevel];
    const waUrl = buildCitizenToStaffWaUrl(settings, submitted);

    const handleCopy = async () => {
      try {
        await navigator.clipboard.writeText(submitted.referenceCode);
        setCopiedCode(true);
        window.setTimeout(() => setCopiedCode(false), 2000);
      } catch {
        // Ignore clipboard errors in restricted iframes
      }
    };

    return (
      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-10">
        <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
          <div className="flex items-start gap-4">
            <div className="w-11 h-11 rounded-full bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
                Laporan Skrining Berhasil Terkirim
              </h1>
              <p className="text-sm text-slate-600 mt-1">
                Data Anda telah masuk secara aman ke dashboard petugas {settings.puskesmasName}.
                {submitted.telegramSent && ' Notifikasi otomatis juga telah diteruskan ke grup petugas.'}
              </p>
            </div>
          </div>

          {/* Reference Code */}
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 flex items-center justify-between gap-4">
            <div>
              <p className="text-xs text-slate-500">Nomor Referensi Laporan</p>
              <p className="font-mono text-xl font-bold text-slate-900 tabular-nums mt-0.5">
                {submitted.referenceCode}
              </p>
            </div>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              {copiedCode ? 'Disalin' : 'Salin Kode'}
            </button>
          </div>

          {/* Summary Table */}
          <dl className="divide-y divide-slate-100 border-y border-slate-100 text-sm">
            <div className="py-2.5 flex justify-between gap-4">
              <dt className="text-slate-500">Nama Pelapor</dt>
              <dd className="font-medium text-slate-900 text-right">{submitted.fullName}</dd>
            </div>
            <div className="py-2.5 flex justify-between gap-4">
              <dt className="text-slate-500">Daerah Asal</dt>
              <dd className="font-medium text-slate-900 text-right">
                {submitted.originName} ({submitted.originCountry})
              </dd>
            </div>
            <div className="py-2.5 flex justify-between gap-4">
              <dt className="text-slate-500">Status Zona</dt>
              <dd className="font-semibold text-right" style={{ color: strata.color }}>
                {strata.label} ({strata.zoneName})
              </dd>
            </div>
            <div className="py-2.5 flex justify-between gap-4">
              <dt className="text-slate-500">Prioritas Skrining</dt>
              <dd
                className={`font-semibold text-right ${
                  submitted.priority === 'tinggi'
                    ? 'text-red-700'
                    : submitted.priority === 'sedang'
                      ? 'text-amber-700'
                      : 'text-emerald-700'
                }`}
              >
                {submitted.priority === 'tinggi'
                  ? 'Prioritas Tinggi — Segera Periksa'
                  : submitted.priority === 'sedang'
                    ? 'Prioritas Sedang — Dijadwalkan'
                    : 'Pemantauan Mandiri'}
              </dd>
            </div>
            <div className="py-2.5 flex justify-between gap-4">
              <dt className="text-slate-500">Lokasi Layanan</dt>
              <dd className="text-slate-700 text-right">{settings.serviceHours}</dd>
            </div>
          </dl>

          {/* Direct WhatsApp Button (100% Free) */}
          <div className="space-y-3">
            {waUrl ? (
              <a
                href={waUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors"
              >
                <MessageCircle className="w-4.5 h-4.5" />
                Kirim Ringkasan ke WhatsApp Petugas
              </a>
            ) : (
              <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-lg p-3">
                Nomor WhatsApp petugas belum diatur oleh Admin. Laporan Anda tetap sudah tersimpan di
                dashboard petugas {settings.puskesmasName}.
              </p>
            )}

            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={onBackToMap}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                Kembali ke Peta Risiko
              </button>
              <button
                type="button"
                onClick={() => {
                  setSubmitted(null);
                  setFullName('');
                  setAge('');
                  setPhone('');
                  setCurrentAddress('');
                  setStayDuration('');
                  setSymptoms([]);
                  setAdditionalNotes('');
                  setPreviousMalaria(false);
                  setTookProphylaxis(false);
                }}
                className="flex-1 inline-flex items-center justify-center px-4 py-2.5 text-sm font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-lg hover:bg-teal-100 cursor-pointer"
              >
                Buat Laporan Baru
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const strata = STRATA_META[endemicityLevel];

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-6">
      <div className="space-y-2">
        <button
          type="button"
          onClick={onBackToMap}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Kembali ke Peta Risiko
        </button>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
          Formulir Lapor Mandiri Skrining Malaria
        </h1>
        <p className="text-sm text-slate-600">
          Data Anda dijaga kerahasiaannya dan hanya dapat diakses oleh petugas berwenang{' '}
          {settings.puskesmasName} untuk keperluan tindak lanjut pemeriksaan.
        </p>
      </div>

      {/* Live risk status bar */}
      <div
        className={`rounded-xl border p-4 flex items-start gap-3 ${strata.bgClass} ${strata.borderClass}`}
      >
        {endemicityLevel === 'tinggi' || endemicityLevel === 'sedang' ? (
          <AlertTriangle className={`w-5 h-5 shrink-0 mt-0.5 ${strata.textClass}`} />
        ) : (
          <ShieldCheck className={`w-5 h-5 shrink-0 mt-0.5 ${strata.textClass}`} />
        )}
        <div className="text-xs leading-relaxed">
          <p className={`font-bold ${strata.textClass}`}>
            Status Asal Terpilih: {strata.label} ({strata.zoneName}) · Prioritas{' '}
            {livePriority === 'tinggi' ? 'Tinggi' : livePriority === 'sedang' ? 'Sedang' : 'Rendah'}
          </p>
          <p className={`mt-0.5 ${strata.textClass}`}>{strata.actionText}</p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-xl p-5 sm:p-8 space-y-8">
        {/* Section 1: Identitas */}
        <section className="space-y-4">
          <h2 className="text-base font-bold text-slate-900 pb-2 border-b border-slate-100">
            1. Identitas &amp; Kontak
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="fullName" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Nama Lengkap <span className="text-red-600">*</span>
              </label>
              <input
                id="fullName"
                type="text"
                required
                maxLength={120}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Sesuai KTP / identitas diri"
                className="w-full h-11 px-3.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/15"
              />
            </div>

            <div>
              <label htmlFor="age" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Usia (Tahun) <span className="text-red-600">*</span>
              </label>
              <input
                id="age"
                type="number"
                required
                min={0}
                max={120}
                value={age}
                onChange={(e) => setAge(e.target.value)}
                placeholder="Mis. 29"
                className="w-full h-11 px-3.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/15 tabular-nums"
              />
            </div>

            <div>
              <label htmlFor="gender" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Jenis Kelamin <span className="text-red-600">*</span>
              </label>
              <select
                id="gender"
                value={gender}
                onChange={(e) => setGender(e.target.value as Gender)}
                className="w-full h-11 px-3.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/15"
              >
                <option value="laki-laki">Laki-laki</option>
                <option value="perempuan">Perempuan</option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="phone" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Nomor WhatsApp / Telepon Aktif <span className="text-red-600">*</span>
              </label>
              <input
                id="phone"
                type="tel"
                required
                maxLength={24}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Mis. 081234567890"
                className="w-full h-11 px-3.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/15 tabular-nums"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="address" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Alamat Domisili Sekarang (Wilayah Kerja Puskesmas){' '}
                <span className="text-red-600">*</span>
              </label>
              <textarea
                id="address"
                required
                rows={2}
                maxLength={300}
                value={currentAddress}
                onChange={(e) => setCurrentAddress(e.target.value)}
                placeholder="Contoh: Dusun Sukamaju RT 02 / RW 01, Desa Cimaragas"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/15"
              />
            </div>
          </div>
        </section>

        {/* Section 2: Riwayat Perjalanan */}
        <section className="space-y-4">
          <h2 className="text-base font-bold text-slate-900 pb-2 border-b border-slate-100">
            2. Riwayat Daerah Asal &amp; Perjalanan
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2 space-y-1.5">
              <label htmlFor="originName" className="block text-xs font-semibold text-slate-700">
                Daerah / Kota / Negara Asal <span className="text-red-600">*</span>
              </label>
              <input
                id="originName"
                type="text"
                required
                maxLength={160}
                value={originName}
                onChange={(e) => setOriginName(e.target.value)}
                placeholder="Ketik kabupaten/kota atau negara asal..."
                className="w-full h-11 px-3.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/15"
              />
              {suggestedMatches.length > 0 && !suggestedMatches.some((m) => m.name === originName) && (
                <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                  <span className="text-slate-500">Pilih status otomatis:</span>
                  {suggestedMatches.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => applyRegionSuggestion(m)}
                      className="text-teal-800 hover:underline font-medium cursor-pointer"
                    >
                      {m.name} ({STRATA_META[m.level].shortLabel})
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div>
              <label htmlFor="originCountry" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Negara Asal
              </label>
              <input
                id="originCountry"
                type="text"
                maxLength={100}
                value={originCountry}
                onChange={(e) => {
                  const val = e.target.value;
                  setOriginCountry(val);
                  setOriginScope(val.trim().toLowerCase() === 'indonesia' ? 'indonesia' : 'luar_negeri');
                }}
                className="w-full h-11 px-3.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/15"
              />
            </div>

            <div>
              <label htmlFor="arrivalDate" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Tanggal Tiba / Kembali <span className="text-red-600">*</span>
              </label>
              <input
                id="arrivalDate"
                type="date"
                required
                value={arrivalDate}
                onChange={(e) => setArrivalDate(e.target.value)}
                className="w-full h-11 px-3.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/15 tabular-nums"
              />
            </div>

            <div>
              <label htmlFor="stayDuration" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Lama Tinggal di Daerah Asal
              </label>
              <input
                id="stayDuration"
                type="text"
                maxLength={60}
                value={stayDuration}
                onChange={(e) => setStayDuration(e.target.value)}
                placeholder="Mis. 3 bulan / 2 minggu"
                className="w-full h-11 px-3.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/15"
              />
            </div>

            <div>
              <label htmlFor="travelPurpose" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Tujuan Perjalanan / Status
              </label>
              <select
                id="travelPurpose"
                value={travelPurpose}
                onChange={(e) => setTravelPurpose(e.target.value as TravelPurpose)}
                className="w-full h-11 px-3.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/15"
              >
                {Object.entries(TRAVEL_PURPOSE_LABELS).map(([val, label]) => (
                  <option key={val} value={val}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </section>

        {/* Section 3: Gejala Klinis */}
        <section className="space-y-4">
          <h2 className="text-base font-bold text-slate-900 pb-2 border-b border-slate-100">
            3. Gejala yang Dirasakan Saat Ini
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {SYMPTOM_OPTIONS.map((symptom) => {
              const checked = symptoms.includes(symptom);
              return (
                <label
                  key={symptom}
                  className={`flex items-center gap-3 px-3.5 py-2.5 rounded-lg border text-sm cursor-pointer transition-colors ${
                    checked
                      ? 'bg-teal-50 border-teal-600 text-teal-900 font-medium'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleSymptom(symptom)}
                    className="w-4 h-4 accent-teal-700 rounded shrink-0"
                  />
                  <span>{symptom}</span>
                </label>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
            <label className="flex items-start gap-3 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={previousMalaria}
                onChange={(e) => setPreviousMalaria(e.target.checked)}
                className="w-4 h-4 mt-0.5 accent-teal-700 shrink-0"
              />
              <span>Pernah didiagnosis malaria sebelumnya</span>
            </label>
            <label className="flex items-start gap-3 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={tookProphylaxis}
                onChange={(e) => setTookProphylaxis(e.target.checked)}
                className="w-4 h-4 mt-0.5 accent-teal-700 shrink-0"
              />
              <span>Mengonsumsi obat pencegahan (profilaksis)</span>
            </label>
          </div>

          <div>
            <label htmlFor="notes" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Catatan Tambahan (Opsional)
            </label>
            <textarea
              id="notes"
              rows={2}
              maxLength={500}
              value={additionalNotes}
              onChange={(e) => setAdditionalNotes(e.target.value)}
              placeholder="Mis. tanggal mulai demam, anggota keluarga lain yang ikut pulang, atau riwayat transit."
              className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/15"
            />
          </div>
        </section>

        {errorMsg && (
          <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-800">
            {errorMsg}
          </div>
        )}

        <div className="pt-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-t border-slate-100">
          <p className="text-xs text-slate-500">
            Setelah terkirim, Anda juga dapat mengirim ringkasan langsung ke WhatsApp petugas.
          </p>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-60 transition-colors shrink-0 cursor-pointer"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Mengirim...
              </>
            ) : (
              <>
                <Send className="w-4 h-4" />
                Kirim Laporan Skrining
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}

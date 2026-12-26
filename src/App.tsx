import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { BASE_MALARIA_REGIONS } from './data/malariaRegions';
import { auth, testConnection } from './lib/firebase';
import { fetchPublicSettings, fetchRegionOverrides } from './lib/firestoreService';
import { fetchLiveWhoIncidence, incidenceToLevel } from './lib/malariaUtils';
import {
  DEFAULT_SETTINGS,
  type MalariaRegion,
  type PublicSettings,
  type RegionOverrideDoc,
} from './types/malaria';
import { ErrorBoundary } from './components/ErrorBoundary';
import { TopBar, type AppView } from './components/TopBar';
import { RiskMapExplorer, type SelectedLocation } from './components/RiskMapExplorer';
import { ScreeningForm } from './components/ScreeningForm';
import { GuidelinesView } from './components/GuidelinesView';
import { StaffDashboard } from './components/StaffDashboard';

export default function App() {
  const [activeView, setActiveView] = useState<AppView>('peta');
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);

  const [settings, setSettings] = useState<PublicSettings>(DEFAULT_SETTINGS);
  const [overrides, setOverrides] = useState<RegionOverrideDoc[]>([]);
  const [whoByIso3, setWhoByIso3] = useState<Record<string, { value: number; year: number }>>({});
  const [whoYear, setWhoYear] = useState<number | null>(null);
  const [whoMode, setWhoMode] = useState<'proxy' | 'direct' | 'offline'>('offline');

  const [preselectedLocation, setPreselectedLocation] = useState<SelectedLocation | null>(null);

  // Boot Firebase auth gate + connection check
  useEffect(() => {
    void testConnection();
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  // Load public Puskesmas settings, admin region overrides, and live WHO GHO malaria data
  const refreshOverrides = useCallback(async () => {
    const list = await fetchRegionOverrides();
    setOverrides(list);
  }, []);

  useEffect(() => {
    void fetchPublicSettings().then(setSettings);
    void refreshOverrides();
    void fetchLiveWhoIncidence().then((res) => {
      setWhoByIso3(res.byIso3);
      setWhoYear(res.latestYear);
      setWhoMode(res.sourceMode);
    });
  }, [refreshOverrides]);

  // Merge baseline data + live WHO GHO incidence + Firestore admin overrides (admin overrides win)
  const mergedRegions = useMemo<MalariaRegion[]>(() => {
    const byId = new Map<string, MalariaRegion>();

    for (const base of BASE_MALARIA_REGIONS) {
      let region: MalariaRegion = base;
      if (base.iso3 && whoByIso3[base.iso3]) {
        const live = whoByIso3[base.iso3];
        // Keep certified malaria-free countries as bebas when WHO reports 0
        const liveLevel = live.value === 0 ? 'bebas' : incidenceToLevel(live.value);
        region = {
          ...base,
          api: live.value,
          level: liveLevel,
          year: live.year,
          source: `WHO GHO (${live.year})`,
        };
      }
      byId.set(base.id, region);
    }

    for (const ov of overrides) {
      const existing = byId.get(ov.id);
      byId.set(ov.id, {
        id: ov.id,
        name: ov.name,
        parentRegion: ov.parentRegion,
        country: ov.country,
        scope: ov.scope,
        level: ov.level,
        api: ov.api,
        lat: ov.lat,
        lng: ov.lng,
        notes: ov.notes,
        source: ov.source,
        isOverride: true,
        aliases: existing?.aliases,
        iso2: existing?.iso2,
        iso3: existing?.iso3,
      });
    }

    return Array.from(byId.values());
  }, [whoByIso3, overrides]);

  const handleNavigate = (view: AppView) => {
    setActiveView(view);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleReportLocation = (loc: SelectedLocation) => {
    setPreselectedLocation(loc);
    handleNavigate('lapor');
  };

  return (
    <ErrorBoundary>
      <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
        <TopBar activeView={activeView} onNavigate={handleNavigate} />

        <main className="flex-1">
          {activeView === 'peta' && (
            <RiskMapExplorer
              regions={mergedRegions}
              whoYear={whoYear}
              whoMode={whoMode}
              settings={settings}
              onReportLocation={handleReportLocation}
            />
          )}

          {activeView === 'lapor' && (
            <ScreeningForm
              regions={mergedRegions}
              settings={settings}
              preselectedLocation={preselectedLocation}
              onBackToMap={() => handleNavigate('peta')}
            />
          )}

          {activeView === 'panduan' && (
            <GuidelinesView
              settings={settings}
              onStartReport={() => handleNavigate('lapor')}
              onOpenMap={() => handleNavigate('peta')}
            />
          )}

          {activeView === 'petugas' && (
            <StaffDashboard
              authReady={authReady}
              user={user}
              regions={mergedRegions}
              overrides={overrides}
              settings={settings}
              onSettingsUpdated={setSettings}
              onOverridesChanged={refreshOverrides}
            />
          )}
        </main>

        <footer className="border-t border-slate-200 bg-white mt-12">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs text-slate-500">
            <div className="flex items-start gap-3">
              <img
                src="/assets/aistudio/Logo_Puskesmas_Cimaragas_-_Only_69aa4767.png"
                alt="Logo Puskesmas Cimaragas"
                className="w-9 h-9 object-contain shrink-0 mt-0.5"
              />
              <div>
                <p className="font-semibold text-slate-800">
                  GEMAR · {settings.puskesmasName}
                </p>
                <p className="mt-0.5 text-slate-600">
                  Gerakan Eliminasi Malaria, Antisipasi, dan Respons
                </p>
                <p className="mt-0.5">
                  {settings.address} · Acuan: Permenkes No. 22/2022, KMK 1988/2024 &amp; WHO GHO
                </p>
              </div>
            </div>
            <div className="max-w-md sm:text-right leading-relaxed">
              <p>
                Peta ini merupakan alat bantu penapisan awal surveilans migrasi dan tidak menggantikan
                diagnosis medis/laboratorium.
              </p>
            </div>
          </div>
        </footer>
      </div>
    </ErrorBoundary>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Globe2,
  Info,
  Loader2,
  MapPin,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { EndemicityLevel, MalariaRegion, NominatimResult, PublicSettings } from '../types/malaria';
import { STRATA_META } from '../types/malaria';
import { formatApiNumber, matchNominatimToRegion, searchNominatimLocations } from '../lib/malariaUtils';

export interface SelectedLocation {
  name: string;
  parentRegion: string;
  country: string;
  scope: 'indonesia' | 'luar_negeri';
  level: EndemicityLevel;
  apiValue: string;
  lat: number;
  lng: number;
  notes: string;
  source: string;
  matchReason?: string;
}

interface RiskMapExplorerProps {
  regions: MalariaRegion[];
  whoYear: number | null;
  whoMode: 'proxy' | 'direct' | 'offline';
  settings: PublicSettings;
  onReportLocation: (loc: SelectedLocation) => void;
}

type ScopeFilter = 'semua' | 'indonesia' | 'luar_negeri';
type TileStyle = 'positron' | 'osm';

const QUICK_PICKS = [
  'Kab. Mimika',
  'Kab. Sumba Barat Daya',
  'Kab. Penajam Paser Utara',
  'Kab. Ciamis',
  'Papua Nugini',
  'Nigeria',
  'Arab Saudi',
  'Singapura',
];

function createSafePopupElement(region: MalariaRegion): HTMLDivElement {
  const meta = STRATA_META[region.level];
  const wrapper = document.createElement('div');
  wrapper.style.padding = '12px 14px';
  wrapper.style.fontFamily = 'var(--font-sans)';

  const title = document.createElement('div');
  title.textContent = region.name;
  title.style.fontWeight = '700';
  title.style.fontSize = '13px';
  title.style.color = '#0f172a';
  title.style.marginBottom = '2px';

  const sub = document.createElement('div');
  sub.textContent =
    region.scope === 'indonesia'
      ? `${region.parentRegion}, Indonesia`
      : `${region.parentRegion} · Luar Negeri`;
  sub.style.fontSize = '11px';
  sub.style.color = '#64748b';
  sub.style.marginBottom = '8px';

  const status = document.createElement('div');
  status.style.display = 'flex';
  status.style.alignItems = 'center';
  status.style.gap = '6px';
  status.style.fontSize = '12px';
  status.style.fontWeight = '600';
  status.style.color = meta.color;

  const dot = document.createElement('span');
  dot.style.width = '8px';
  dot.style.height = '8px';
  dot.style.borderRadius = '999px';
  dot.style.backgroundColor = meta.color;
  dot.style.flexShrink = '0';

  const statusText = document.createElement('span');
  statusText.textContent = `${meta.label} (${meta.zoneName})`;

  status.appendChild(dot);
  status.appendChild(statusText);

  const apiLine = document.createElement('div');
  apiLine.textContent = `API / Insiden: ${formatApiNumber(region.api)}`;
  apiLine.style.fontSize = '11px';
  apiLine.style.color = '#334155';
  apiLine.style.marginTop = '4px';
  apiLine.style.fontFamily = 'var(--font-mono)';

  wrapper.appendChild(title);
  wrapper.appendChild(sub);
  wrapper.appendChild(status);
  wrapper.appendChild(apiLine);
  return wrapper;
}

export function RiskMapExplorer({
  regions,
  whoYear,
  whoMode,
  settings,
  onReportLocation,
}: RiskMapExplorerProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const searchPinRef = useRef<L.CircleMarker | null>(null);

  const [scope, setScope] = useState<ScopeFilter>('indonesia');
  const [tileStyle, setTileStyle] = useState<TileStyle>('positron');
  const [searchQuery, setSearchQuery] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [nominatimResults, setNominatimResults] = useState<NominatimResult[]>([]);
  const [searchingNom, setSearchingNom] = useState(false);
  const [nomError, setNomError] = useState('');
  const [selected, setSelected] = useState<SelectedLocation>(() => {
    const fallback = regions.find((r) => r.id === 'id-papua-tengah-mimika') || regions[0];
    return {
      name: fallback.name,
      parentRegion: fallback.parentRegion,
      country: fallback.country,
      scope: fallback.scope,
      level: fallback.level,
      apiValue: formatApiNumber(fallback.api),
      lat: fallback.lat,
      lng: fallback.lng,
      notes: fallback.notes,
      source: fallback.source,
    };
  });

  const searchBoxRef = useRef<HTMLDivElement | null>(null);

  // Close dropdown when clicking outside
  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  // Local filtered matches (instant, zero rate limit)
  const localMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return regions
      .filter((r) => {
        if (r.name.toLowerCase().includes(q)) return true;
        if (r.parentRegion.toLowerCase().includes(q)) return true;
        if (r.country.toLowerCase().includes(q)) return true;
        if (r.aliases?.some((a) => a.toLowerCase().includes(q))) return true;
        return false;
      })
      .slice(0, 6);
  }, [regions, searchQuery]);

  // Debounced OpenStreetMap Nominatim live geocoding search
  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 3) {
      setNominatimResults([]);
      setSearchingNom(false);
      setNomError('');
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearchingNom(true);
      setNomError('');
      try {
        const res = await searchNominatimLocations(q, controller.signal);
        setNominatimResults(res);
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setNomError('Pencarian lokasi global sementara sibuk. Gunakan hasil daftar wilayah.');
        }
      } finally {
        setSearchingNom(false);
      }
    }, 650);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery]);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [-2.4, 118.0],
      zoom: 5,
      minZoom: 2,
      maxZoom: 16,
      worldCopyJump: true,
    });

    const tileGroup = L.layerGroup().addTo(map);
    const markersGroup = L.layerGroup().addTo(map);

    mapRef.current = map;
    tileLayerGroupRef.current = tileGroup;
    markersLayerRef.current = markersGroup;

    return () => {
      map.remove();
      mapRef.current = null;
      tileLayerGroupRef.current = null;
      markersLayerRef.current = null;
    };
  }, []);

  // Switch between free no-API-key tile layers (Esri Light Gray Canvas vs OpenStreetMap)
  useEffect(() => {
    const tileGroup = tileLayerGroupRef.current;
    if (!tileGroup) return;
    tileGroup.clearLayers();

    if (tileStyle === 'positron') {
      L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',
        {
          attribution: 'Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ',
          maxZoom: 16,
        },
      ).addTo(tileGroup);
      L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
        {
          maxZoom: 16,
          pane: 'overlayPane',
        },
      ).addTo(tileGroup);
    } else {
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        maxZoom: 19,
      }).addTo(tileGroup);
    }
  }, [tileStyle]);

  // Render region markers whenever regions or scope changes
  useEffect(() => {
    const group = markersLayerRef.current;
    if (!group) return;
    group.clearLayers();

    const visibleRegions = regions.filter((r) => scope === 'semua' || r.scope === scope);

    for (const region of visibleRegions) {
      const meta = STRATA_META[region.level];
      const radius =
        region.level === 'tinggi' ? 11 : region.level === 'sedang' ? 9 : region.level === 'rendah' ? 8 : 7;

      // Soft outer halo for high/moderate endemic zones
      if (region.level === 'tinggi' || region.level === 'sedang') {
        L.circleMarker([region.lat, region.lng], {
          radius: radius + 7,
          stroke: false,
          fillColor: meta.color,
          fillOpacity: 0.14,
          interactive: false,
        }).addTo(group);
      }

      const marker = L.circleMarker([region.lat, region.lng], {
        radius,
        color: '#ffffff',
        weight: 2,
        fillColor: meta.color,
        fillOpacity: 0.92,
      });

      marker.bindPopup(createSafePopupElement(region));
      marker.on('click', () => {
        setSelected({
          name: region.name,
          parentRegion: region.parentRegion,
          country: region.country,
          scope: region.scope,
          level: region.level,
          apiValue: formatApiNumber(region.api),
          lat: region.lat,
          lng: region.lng,
          notes: region.notes,
          source: region.source,
        });
      });
      marker.addTo(group);
    }
  }, [regions, scope]);

  // Adjust map view smoothly when user switches scope tabs
  const handleScopeChange = (nextScope: ScopeFilter) => {
    setScope(nextScope);
    const map = mapRef.current;
    if (!map) return;
    if (nextScope === 'indonesia') {
      map.flyTo([-2.4, 118.0], 5, { duration: 0.7 });
    } else if (nextScope === 'luar_negeri') {
      map.flyTo([10.0, 42.0], 2.5, { duration: 0.7 });
    } else {
      map.flyTo([4.0, 95.0], 3, { duration: 0.7 });
    }
  };

  const focusLocation = (loc: SelectedLocation, zoomLevel?: number) => {
    setSelected(loc);
    setDropdownOpen(false);
    const map = mapRef.current;
    if (!map) return;

    if (searchPinRef.current) {
      map.removeLayer(searchPinRef.current);
      searchPinRef.current = null;
    }

    const meta = STRATA_META[loc.level];
    searchPinRef.current = L.circleMarker([loc.lat, loc.lng], {
      radius: 14,
      color: meta.color,
      weight: 3,
      fillColor: meta.color,
      fillOpacity: 0.2,
    }).addTo(map);

    const targetZoom = zoomLevel ?? (loc.scope === 'indonesia' ? 7 : 5);
    map.flyTo([loc.lat, loc.lng], targetZoom, { duration: 0.8 });
  };

  const handleSelectRegion = (region: MalariaRegion) => {
    setSearchQuery(region.name);
    if (scope !== 'semua' && scope !== region.scope) {
      setScope('semua');
    }
    focusLocation({
      name: region.name,
      parentRegion: region.parentRegion,
      country: region.country,
      scope: region.scope,
      level: region.level,
      apiValue: formatApiNumber(region.api),
      lat: region.lat,
      lng: region.lng,
      notes: region.notes,
      source: region.source,
    });
  };

  const handleSelectNominatim = (nom: NominatimResult) => {
    const matched = matchNominatimToRegion(nom, regions);
    const lat = Number(nom.lat);
    const lng = Number(nom.lon);
    setSearchQuery(matched.displayPlace);
    setScope('semua');

    if (matched.matchedRegion) {
      const reg = matched.matchedRegion;
      focusLocation(
        {
          name: matched.displayPlace,
          parentRegion: reg.parentRegion,
          country: matched.countryName || reg.country,
          scope: matched.isIndonesia ? 'indonesia' : 'luar_negeri',
          level: reg.level,
          apiValue: formatApiNumber(reg.api),
          lat,
          lng,
          notes: reg.notes,
          source: reg.source,
          matchReason: matched.matchReason,
        },
        matched.isIndonesia ? 8 : 5,
      );
    } else {
      focusLocation(
        {
          name: matched.displayPlace,
          parentRegion: nom.address?.state || matched.countryName,
          country: matched.countryName || 'Luar Negeri',
          scope: matched.isIndonesia ? 'indonesia' : 'luar_negeri',
          level: 'tidak_diketahui',
          apiValue: 'Perlu verifikasi',
          lat,
          lng,
          notes:
            'Wilayah ini belum memiliki angka API spesifik di basis data lokal. Jika Anda memiliki riwayat perjalanan ke area hutan, pesisir, atau negara tropis, tetap lapor mandiri untuk verifikasi petugas.',
          source: 'OpenStreetMap Nominatim',
          matchReason: matched.matchReason,
        },
        matched.isIndonesia ? 8 : 5,
      );
    }
  };

  const handleQuickPick = (name: string) => {
    const found = regions.find((r) => r.name === name);
    if (found) handleSelectRegion(found);
  };

  const selectedMeta = STRATA_META[selected.level];
  const isRisky = selected.level === 'tinggi' || selected.level === 'sedang';
  const showDropdown =
    dropdownOpen && (searchQuery.trim().length >= 2 || localMatches.length > 0 || nominatimResults.length > 0);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      {/* Compact Header & Search Row */}
      <section className="space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <p className="text-xs font-medium text-teal-800">
              {settings.puskesmasName} · Surveilans Migrasi Malaria
            </p>
            <h1
              className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900"
              style={{ textWrap: 'balance' }}
            >
              Cek Status Endemisitas Daerah Asal Anda
            </h1>
            <p className="text-sm text-slate-600">
              Cari kabupaten/kota di Indonesia atau negara asal di luar negeri untuk melihat warna zona
              malaria sesuai pedoman Kemenkes RI &amp; WHO.
            </p>
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-500 shrink-0">
            <Globe2 className="w-4 h-4 text-teal-700" />
            <span>
              {whoMode === 'offline'
                ? 'Basis data WHO lokal'
                : `Data WHO GHO aktif${whoYear ? ` (${whoYear})` : ''}`}
            </span>
          </div>
        </div>

        {/* Google Maps-style Search + Controls */}
        <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3">
          <div ref={searchBoxRef} className="relative flex-1">
            <div className="flex items-center bg-white border border-slate-300 rounded-xl px-3.5 h-12 focus-within:border-teal-600 focus-within:ring-2 focus-within:ring-teal-600/15 transition-all">
              <Search className="w-4.5 h-4.5 text-slate-400 shrink-0 mr-2.5" />
              <input
                type="text"
                value={searchQuery}
                onFocus={() => setDropdownOpen(true)}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setDropdownOpen(true);
                }}
                placeholder="Cari kota, kabupaten, kecamatan, atau negara (mis. Timika, Sumba, Papua Nugini, Lagos)..."
                aria-label="Cari daerah atau negara asal"
                className="w-full text-sm text-slate-900 placeholder:text-slate-400 bg-transparent focus:outline-none"
              />
              {searchingNom && <Loader2 className="w-4 h-4 text-teal-700 animate-spin shrink-0 ml-2" />}
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setNominatimResults([]);
                    setDropdownOpen(false);
                  }}
                  aria-label="Bersihkan pencarian"
                  className="ml-2 p-1 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {showDropdown && (
              <div className="absolute left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden z-[600] max-h-80 overflow-y-auto">
                {localMatches.length > 0 && (
                  <div>
                    <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-100 text-xs font-medium text-slate-500">
                      Basis Data Endemisitas (Kemenkes &amp; WHO)
                    </div>
                    {localMatches.map((reg) => {
                      const meta = STRATA_META[reg.level];
                      return (
                        <button
                          key={reg.id}
                          type="button"
                          onClick={() => handleSelectRegion(reg)}
                          className="w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50 border-b border-slate-100 last:border-b-0 cursor-pointer"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-slate-900 truncate">{reg.name}</p>
                            <p className="text-xs text-slate-500 truncate">
                              {reg.parentRegion} · {reg.scope === 'indonesia' ? 'Indonesia' : 'Luar Negeri'}
                            </p>
                          </div>
                          <span
                            className="text-xs font-semibold whitespace-nowrap shrink-0 flex items-center gap-1.5"
                            style={{ color: meta.color }}
                          >
                            <span
                              className="w-2.5 h-2.5 rounded-full"
                              style={{ backgroundColor: meta.color }}
                              aria-hidden="true"
                            />
                            {meta.shortLabel}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {nominatimResults.length > 0 && (
                  <div>
                    <div className="px-3.5 py-2 bg-slate-50 border-y border-slate-100 text-xs font-medium text-slate-500">
                      Hasil Peta OpenStreetMap (Global &amp; Kecamatan)
                    </div>
                    {nominatimResults.map((nom) => (
                      <button
                        key={nom.place_id}
                        type="button"
                        onClick={() => handleSelectNominatim(nom)}
                        className="w-full text-left px-3.5 py-2.5 flex items-start gap-2.5 hover:bg-slate-50 border-b border-slate-100 last:border-b-0 cursor-pointer"
                      >
                        <MapPin className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                        <span className="text-sm text-slate-700 leading-snug">{nom.display_name}</span>
                      </button>
                    ))}
                  </div>
                )}

                {nomError && (
                  <p className="px-3.5 py-2.5 text-xs text-amber-700 bg-amber-50 border-t border-amber-100">
                    {nomError}
                  </p>
                )}

                {!searchingNom && localMatches.length === 0 && nominatimResults.length === 0 && (
                  <p className="px-3.5 py-4 text-sm text-slate-500 text-center">
                    Tidak ada hasil ditemukan. Coba ketik nama kabupaten/kota atau negara lain.
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Scope segmented filter */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl shrink-0">
            {(
              [
                { id: 'indonesia', label: 'Indonesia' },
                { id: 'luar_negeri', label: 'Luar Negeri' },
                { id: 'semua', label: 'Semua' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleScopeChange(opt.id)}
                className={`px-3 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  scope === opt.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Quick example locations */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-500">
          <span>Contoh cepat:</span>
          {QUICK_PICKS.map((name) => (
            <button
              key={name}
              type="button"
              onClick={() => handleQuickPick(name)}
              className="text-teal-800 hover:text-teal-950 hover:underline underline-offset-2 font-medium cursor-pointer"
            >
              {name}
            </button>
          ))}
        </div>
      </section>

      {/* Main Split: Interactive Leaflet Map + Result/Warning Panel */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-8 relative rounded-xl overflow-hidden border border-slate-200 bg-white min-h-[400px] sm:min-h-[480px]">
          <div ref={mapContainerRef} className="w-full h-full min-h-[400px] sm:min-h-[480px]" />

          {/* Minimal floating map style toggle */}
          <div className="absolute top-3 right-3 z-[450] flex items-center gap-1 p-1 bg-white/95 backdrop-blur-sm border border-slate-200 rounded-lg shadow-sm">
            <button
              type="button"
              onClick={() => setTileStyle('positron')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer transition-colors ${
                tileStyle === 'positron'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Terang
            </button>
            <button
              type="button"
              onClick={() => setTileStyle('osm')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer transition-colors ${
                tileStyle === 'osm' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              OSM Detail
            </button>
          </div>
        </div>

        {/* Selected Region Warning & Action Panel */}
        <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-5">
          <div className="space-y-4">
            {/* Explicit status banner (color + icon + text label) */}
            <div
              className={`rounded-lg border p-3.5 flex items-start gap-3 ${selectedMeta.bgClass} ${selectedMeta.borderClass}`}
            >
              {isRisky ? (
                <AlertTriangle className={`w-5 h-5 shrink-0 mt-0.5 ${selectedMeta.textClass}`} />
              ) : selected.level === 'tidak_diketahui' ? (
                <Info className={`w-5 h-5 shrink-0 mt-0.5 ${selectedMeta.textClass}`} />
              ) : (
                <ShieldCheck className={`w-5 h-5 shrink-0 mt-0.5 ${selectedMeta.textClass}`} />
              )}
              <div className="min-w-0">
                <p className={`text-xs font-bold ${selectedMeta.textClass}`}>
                  {selectedMeta.label} · {selectedMeta.zoneName}
                </p>
                <p className={`text-xs mt-1 leading-relaxed ${selectedMeta.textClass}`}>
                  {selectedMeta.warningTitle}
                </p>
              </div>
            </div>

            {/* Region Identity */}
            <div>
              <h2 className="text-xl font-bold text-slate-900 leading-snug">{selected.name}</h2>
              <p className="text-xs text-slate-500 mt-1">
                {selected.parentRegion} · {selected.country}
              </p>
              {selected.matchReason && (
                <p className="text-xs text-teal-800 mt-2">{selected.matchReason}</p>
              )}
            </div>

            {/* Epidemiological Details (hairline dividers, no nested boxes) */}
            <dl className="divide-y divide-slate-100 border-y border-slate-100 text-sm">
              <div className="py-2.5 flex items-center justify-between gap-3">
                <dt className="text-slate-500">Angka API / Insiden</dt>
                <dd className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                  {selected.apiValue}
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-3">
                <dt className="text-slate-500">Lingkup Data</dt>
                <dd className="text-xs font-medium text-slate-800">
                  {selected.scope === 'indonesia' ? 'Dalam Negeri (Indonesia)' : 'Luar Negeri (Global)'}
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-3">
                <dt className="text-slate-500">Koordinat</dt>
                <dd className="font-mono text-xs text-slate-700 tabular-nums">
                  {selected.lat.toFixed(2)}, {selected.lng.toFixed(2)}
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-3">
                <dt className="text-slate-500">Sumber Data</dt>
                <dd className="text-xs text-slate-700 text-right">{selected.source}</dd>
              </div>
            </dl>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-700">Catatan &amp; Rekomendasi</p>
              <p className="text-sm text-slate-600 leading-relaxed">{selected.notes}</p>
              <p className="text-xs text-slate-500 leading-relaxed">{selectedMeta.actionText}</p>
            </div>
          </div>

          <div className="space-y-2.5 pt-2">
            <button
              type="button"
              onClick={() => onReportLocation(selected)}
              className={`w-full inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-semibold text-white rounded-lg transition-colors cursor-pointer ${
                selected.level === 'tinggi'
                  ? 'bg-red-700 hover:bg-red-800'
                  : 'bg-teal-700 hover:bg-teal-800'
              }`}
            >
              Isi Form Lapor Mandiri
              <ArrowRight className="w-4 h-4" />
            </button>
            <p className="text-[11px] text-slate-500 text-center flex items-center justify-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5 text-teal-700 shrink-0" />
              Data asal otomatis terisi &amp; terkirim ke {settings.puskesmasName}
            </p>
          </div>
        </aside>
      </section>

      {/* 4-Column Strata Reference Strip (Permenkes No. 22/2022) */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
        {(['tinggi', 'sedang', 'rendah', 'bebas'] as const).map((level) => {
          const meta = STRATA_META[level];
          const count = regions.filter(
            (r) => r.level === level && (scope === 'semua' || r.scope === scope),
          ).length;
          return (
            <div
              key={level}
              className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between gap-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-900">
                  <span
                    className="w-3 h-3 rounded-full shrink-0 border border-black/10"
                    style={{ backgroundColor: meta.color }}
                    aria-hidden="true"
                  />
                  {meta.label}
                </span>
                <span className="font-mono text-xs text-slate-500 tabular-nums">{count} titik</span>
              </div>
              <div>
                <p className="text-xs font-medium text-slate-700">{meta.zoneName}</p>
                <p className="font-mono text-[11px] text-slate-500 tabular-nums mt-0.5">
                  {meta.apiRange}
                </p>
              </div>
            </div>
          );
        })}
      </section>
    </div>
  );
}

export async function onRequestGet(): Promise<Response> {
  const url =
    'https://ghoapi.azureedge.net/api/MALARIA_EST_INCIDENCE?$select=SpatialDim,TimeDim,NumericValue&$filter=SpatialDimType%20eq%20%27COUNTRY%27%20and%20TimeDim%20ge%202021';

  try {
    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) {
      return new Response(
        JSON.stringify({ error: `WHO API returned status ${response.status}` }),
        { status: 502, headers: { 'Content-Type': 'application/json' } },
      );
    }

    const payload = (await response.json()) as {
      value?: Array<{ SpatialDim?: string; TimeDim?: number; NumericValue?: number }>;
    };

    const byIso3: Record<string, { value: number; year: number }> = {};
    let latestYear: number | null = null;

    for (const row of payload.value || []) {
      const iso3 = typeof row.SpatialDim === 'string' ? row.SpatialDim.toUpperCase() : '';
      const year = typeof row.TimeDim === 'number' ? row.TimeDim : 0;
      const numVal = typeof row.NumericValue === 'number' ? row.NumericValue : Number.NaN;
      if (!iso3 || iso3.length !== 3 || !Number.isFinite(numVal) || numVal < 0) continue;

      if (!byIso3[iso3] || year > byIso3[iso3].year) {
        byIso3[iso3] = { value: Math.round(numVal * 100) / 100, year };
      }
      if (latestYear === null || year > latestYear) {
        latestYear = year;
      }
    }

    return new Response(
      JSON.stringify({
        source: 'WHO Global Health Observatory (MALARIA_EST_INCIDENCE)',
        latestYear,
        fetchedAt: new Date().toISOString(),
        data: byIso3,
      }),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'public, max-age=3600, s-maxage=43200',
        },
      },
    );
  } catch {
    return new Response(
      JSON.stringify({ error: 'Gagal memuat data langsung dari WHO GHO API.' }),
      { status: 502, headers: { 'Content-Type': 'application/json' } },
    );
  }
}

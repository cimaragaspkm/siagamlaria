import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Simple in-memory cache for WHO GHO OData malaria incidence rates (12 hours)
interface WhoCacheEntry {
  fetchedAt: number;
  year: number | null;
  byIso3: Record<string, { value: number; year: number }>;
}
let whoCache: WhoCacheEntry | null = null;
const WHO_CACHE_TTL_MS = 12 * 60 * 60 * 1000;

// Simple in-memory per-IP rate limiter for Telegram alert notifications (max 6 / 10 min)
const notifyBuckets = new Map<string, number[]>();
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX_REQUESTS = 6;

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const timestamps = (notifyBuckets.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
  if (timestamps.length >= RATE_MAX_REQUESTS) {
    notifyBuckets.set(ip, timestamps);
    return true;
  }
  timestamps.push(now);
  notifyBuckets.set(ip, timestamps);
  // Basic pruning if map grows large
  if (notifyBuckets.size > 500) {
    for (const [k, list] of notifyBuckets.entries()) {
      const fresh = list.filter((t) => now - t < RATE_WINDOW_MS);
      if (fresh.length === 0) notifyBuckets.delete(k);
      else notifyBuckets.set(k, fresh);
    }
  }
  return false;
}

function cleanText(input: unknown, maxLen: number): string {
  if (typeof input !== 'string') return '';
  return input
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function getTelegramConfig(): { token: string; chatId: string } | null {
  const token = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const chatId = (process.env.TELEGRAM_CHAT_ID || '').trim();
  if (!token || !chatId) return null;
  return { token, chatId };
}

async function fetchWhoMalariaData(): Promise<WhoCacheEntry> {
  if (whoCache && Date.now() - whoCache.fetchedAt < WHO_CACHE_TTL_MS) {
    return whoCache;
  }

  // Hardcoded official WHO Global Health Observatory OData endpoint (no user-supplied URLs)
  const url =
    'https://ghoapi.azureedge.net/api/MALARIA_EST_INCIDENCE?$select=SpatialDim,TimeDim,NumericValue&$filter=SpatialDimType%20eq%20%27COUNTRY%27%20and%20TimeDim%20ge%202021';

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`WHO API returned status ${response.status}`);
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

    whoCache = {
      fetchedAt: Date.now(),
      year: latestYear,
      byIso3,
    };
    return whoCache;
  } finally {
    clearTimeout(timeout);
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '64kb' }));

  // Minimal health & optional feature status (never exposes secrets)
  app.get('/api/status', (_req: Request, res: Response) => {
    res.json({
      telegramConfigured: getTelegramConfig() !== null,
      whoCached: whoCache !== null,
      whoLatestYear: whoCache?.year ?? null,
    });
  });

  // Public WHO GHO malaria incidence proxy with caching
  app.get('/api/who-malaria', async (_req: Request, res: Response) => {
    try {
      const data = await fetchWhoMalariaData();
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.json({
        source: 'WHO Global Health Observatory (MALARIA_EST_INCIDENCE)',
        latestYear: data.year,
        fetchedAt: new Date(data.fetchedAt).toISOString(),
        data: data.byIso3,
      });
    } catch (err) {
      console.error('WHO GHO fetch error:', err instanceof Error ? err.message : String(err));
      res.status(502).json({
        error: 'Gagal memuat data langsung dari WHO GHO API. Aplikasi memakai basis data WHO lokal.',
      });
    }
  });

  // Optional server-side Telegram Bot alert for Puskesmas staff group
  app.post('/api/notify-telegram', async (req: Request, res: Response) => {
    const config = getTelegramConfig();
    if (!config) {
      res.json({ sent: false, reason: 'telegram_not_configured' });
      return;
    }

    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    if (isRateLimited(clientIp)) {
      res.status(429).json({ sent: false, reason: 'rate_limited' });
      return;
    }

    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const referenceCode = cleanText(body.referenceCode, 24);
    const fullName = cleanText(body.fullName, 120);
    const originName = cleanText(body.originName, 160);
    const originCountry = cleanText(body.originCountry, 100);
    const endemicityLevel = cleanText(body.endemicityLevel, 24);
    const priority = cleanText(body.priority, 20);
    const arrivalDate = cleanText(body.arrivalDate, 16);
    const hasFever = body.hasFever === true;
    const symptomsRaw = Array.isArray(body.symptoms) ? body.symptoms : [];
    const symptoms = symptomsRaw
      .slice(0, 8)
      .map((item) => cleanText(item, 40))
      .filter(Boolean);

    if (!referenceCode || !/^[A-Z0-9-]+$/.test(referenceCode) || !fullName || !originName) {
      res.status(400).json({ sent: false, reason: 'invalid_payload' });
      return;
    }

    const zoneLabelMap: Record<string, string> = {
      tinggi: 'ZONA MERAH (Endemis Tinggi)',
      sedang: 'ZONA KUNING (Endemis Sedang)',
      rendah: 'ZONA HIJAU (Endemis Rendah)',
      bebas: 'BEBAS MALARIA (Eliminasi)',
      tidak_diketahui: 'BELUM TERDATA',
    };

    const priorityLabelMap: Record<string, string> = {
      tinggi: 'PRIORITAS TINGGI (Segera Periksa)',
      sedang: 'PRIORITAS SEDANG (Dijadwalkan)',
      rendah: 'PRIORITAS RENDAH (Pemantauan)',
    };

    const textLines = [
      '<b>Laporan Baru Skrining Migrasi Malaria</b>',
      `Kode: <code>${escapeHtml(referenceCode)}</code>`,
      `Prioritas: <b>${escapeHtml(priorityLabelMap[priority] || priority.toUpperCase())}</b>`,
      `Nama: ${escapeHtml(fullName)}`,
      `Daerah Asal: ${escapeHtml(originName)}${originCountry ? ` (${escapeHtml(originCountry)})` : ''}`,
      `Status Zona: ${escapeHtml(zoneLabelMap[endemicityLevel] || endemicityLevel)}`,
      `Tanggal Tiba: ${escapeHtml(arrivalDate || '-')}`,
      `Demam: ${hasFever ? 'Ya' : 'Tidak'}`,
      `Gejala: ${escapeHtml(symptoms.length > 0 ? symptoms.join(', ') : 'Tidak ada gejala')}`,
      '',
      'Silakan buka Dashboard Petugas SiagaMalaria untuk melihat detail kontak, jadwal pemeriksaan, dan tindak lanjut.',
    ];

    try {
      const telegramUrl = `https://api.telegram.org/bot${config.token}/sendMessage`;
      const tgRes = await fetch(telegramUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: config.chatId,
          text: textLines.join('\n'),
          parse_mode: 'HTML',
          disable_web_page_preview: true,
        }),
      });
      if (!tgRes.ok) {
        console.error('Telegram API error status:', tgRes.status);
        res.status(502).json({ sent: false, reason: 'telegram_delivery_failed' });
        return;
      }
      res.json({ sent: true });
    } catch (err) {
      console.error('Telegram notification error:', err instanceof Error ? err.message : String(err));
      res.status(502).json({ sent: false, reason: 'telegram_network_error' });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const srcAssets = path.resolve(distDir, 'src/assets');
    if (fs.existsSync(srcAssets)) {
      app.use('/src/assets', express.static(srcAssets));
    }
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SiagaMalaria server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

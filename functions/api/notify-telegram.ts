interface CfEnv {
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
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

export async function onRequestPost(context: {
  request: Request;
  env: CfEnv;
}): Promise<Response> {
  const token = (context.env.TELEGRAM_BOT_TOKEN || '').trim();
  const chatId = (context.env.TELEGRAM_CHAT_ID || '').trim();

  if (!token || !chatId) {
    return new Response(JSON.stringify({ sent: false, reason: 'telegram_not_configured' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  let body: Record<string, unknown> = {};
  try {
    const parsed = await context.request.json();
    if (parsed && typeof parsed === 'object') {
      body = parsed as Record<string, unknown>;
    }
  } catch {
    return new Response(JSON.stringify({ sent: false, reason: 'invalid_json' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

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
    return new Response(JSON.stringify({ sent: false, reason: 'invalid_payload' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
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
    'Silakan buka Dashboard Petugas SiagaMalaria untuk melihat detail kontak dan menjadwalkan pemeriksaan.',
  ];

  try {
    const tgRes = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: textLines.join('\n'),
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
    });

    if (!tgRes.ok) {
      return new Response(JSON.stringify({ sent: false, reason: 'telegram_delivery_failed' }), {
        status: 502,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({ sent: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch {
    return new Response(JSON.stringify({ sent: false, reason: 'telegram_network_error' }), {
      status: 502,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}

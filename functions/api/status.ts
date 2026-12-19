interface CfEnv {
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
}

export async function onRequestGet(context: { env: CfEnv }): Promise<Response> {
  const token = (context.env.TELEGRAM_BOT_TOKEN || '').trim();
  const chatId = (context.env.TELEGRAM_CHAT_ID || '').trim();
  return new Response(
    JSON.stringify({
      telegramConfigured: Boolean(token && chatId),
      runtime: 'cloudflare-pages',
    }),
    {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    },
  );
}

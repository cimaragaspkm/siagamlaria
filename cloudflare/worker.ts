import { onRequestGet as handleStatus } from '../functions/api/status';
import { onRequestGet as handleWhoMalaria } from '../functions/api/who-malaria';
import { onRequestPost as handleNotifyTelegram } from '../functions/api/notify-telegram';

interface AssetsBinding {
  fetch(request: Request): Promise<Response>;
}

interface WorkerEnv {
  ASSETS: AssetsBinding;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/api/status' && request.method === 'GET') {
      return handleStatus({ env });
    }

    if (url.pathname === '/api/who-malaria' && request.method === 'GET') {
      return handleWhoMalaria();
    }

    if (url.pathname === '/api/notify-telegram' && request.method === 'POST') {
      return handleNotifyTelegram({ request, env });
    }

    return env.ASSETS.fetch(request);
  },
};

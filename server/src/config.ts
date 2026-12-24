import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

// Load a .env file if there is one, without overriding real environment variables.
function loadDotEnv(): void {
  const file = resolve(process.cwd(), '.env');
  const parent = resolve(process.cwd(), '..', '.env');
  const path = existsSync(file) ? file : existsSync(parent) ? parent : null;
  if (!path) return;
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    const key = m[1]!;
    let value = m[2]!;
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    if (process.env[key] === undefined) process.env[key] = value;
  }
}
loadDotEnv();

const num = (v: string | undefined, d: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : d;
};

export const config = {
  port: num(process.env.PORT, 8080),
  dbPath: process.env.DB_PATH || './data/muara.db',
  appPassword: process.env.APP_PASSWORD || '',
  comtradeKey: process.env.COMTRADE_KEY || '',
  terminal49Key: process.env.TERMINAL49_KEY || '',
  trackingRefreshMinutes: num(process.env.TRACKING_REFRESH_MINUTES, 30),
  fredKey: process.env.FRED_KEY || '',
  dataGovSgKey: process.env.DATA_GOV_SG_KEY || '',
  /** Where the server listens. Without a password it only listens on this computer. */
  host: process.env.HOST || (process.env.APP_PASSWORD ? '0.0.0.0' : '127.0.0.1'),
  /** Host names Muara answers to besides IP addresses and localhost, like muara.example.com */
  allowedHosts: [
    ...(process.env.ALLOWED_HOSTS || '').split(','),
    // In GitHub Codespaces the app is opened through GitHub's own private address
    process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN ? `*.${process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN}` : '',
  ].map((s) => s.trim().toLowerCase()).filter(Boolean),
  allowNoPassword: process.env.ALLOW_NO_PASSWORD === '1',
  /** Certificate and key files for HTTPS. Leave empty when a reverse proxy or tunnel handles HTTPS. */
  tlsCert: process.env.TLS_CERT || '',
  tlsKey: process.env.TLS_KEY || '',
  /** Set to 1 when Muara runs behind a reverse proxy (Caddy, nginx, Cloudflare Tunnel) that adds X-Forwarded-For */
  trustProxy: process.env.TRUST_PROXY === '1',
  telegramBotToken: process.env.TELEGRAM_BOT_TOKEN || '',
  telegramChatId: process.env.TELEGRAM_CHAT_ID || '',
  whatsappToken: process.env.WHATSAPP_TOKEN || '',
  whatsappPhoneId: process.env.WHATSAPP_PHONE_NUMBER_ID || '',
  whatsappTo: process.env.WHATSAPP_TO || '',
  whatsappTemplate: process.env.WHATSAPP_TEMPLATE || '',
  whatsappLang: process.env.WHATSAPP_TEMPLATE_LANG || 'en',
  userAgent: 'Muara/1.0 (export platform; https://github.com/agiewinata/Export_tool)',
};

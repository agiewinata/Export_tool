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
  telegramBotToken: process.env.TELEGRAM_BOT_TOKEN || '',
  telegramChatId: process.env.TELEGRAM_CHAT_ID || '',
  whatsappToken: process.env.WHATSAPP_TOKEN || '',
  whatsappPhoneId: process.env.WHATSAPP_PHONE_NUMBER_ID || '',
  whatsappTo: process.env.WHATSAPP_TO || '',
  whatsappTemplate: process.env.WHATSAPP_TEMPLATE || '',
  whatsappLang: process.env.WHATSAPP_TEMPLATE_LANG || 'en',
  userAgent: 'Muara/1.0 (export platform; https://github.com/agiewinata/Export_tool)',
};

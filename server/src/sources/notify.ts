// Sends alerts to your phone.
// Telegram: free. Make a bot with @BotFather, send it a message, and put the
//   bot token and your chat id in .env. https://core.telegram.org/bots/api
// WhatsApp: Meta's WhatsApp Cloud API. Meta charges per delivered message and
//   only lets a business start a chat with an approved message template.
//   https://developers.facebook.com/docs/whatsapp/cloud-api/reference/messages/

import { config } from '../config.js';
import { fetchJson, SourceError } from '../lib/http.js';

export type Channel = 'telegram' | 'whatsapp';

export function channelReady(c: Channel): boolean {
  return c === 'telegram'
    ? Boolean(config.telegramBotToken && config.telegramChatId)
    : Boolean(config.whatsappToken && config.whatsappPhoneId && config.whatsappTo && config.whatsappTemplate);
}

export async function sendTelegram(text: string): Promise<void> {
  if (!channelReady('telegram')) throw new SourceError('Telegram', 'Telegram is not set up');
  const { status, json } = await fetchJson<{ ok?: boolean; description?: string }>(`https://api.telegram.org/bot${config.telegramBotToken}/sendMessage`, {
    source: 'Telegram',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: config.telegramChatId, text: text.slice(0, 4000), disable_web_page_preview: true }),
    retries: 0,
  });
  if (status !== 200 || !json?.ok) throw new SourceError('Telegram', `Telegram did not send it: ${json?.description ?? `answered ${status}`}`, status);
}

export function whatsappBody(text: string) {
  return {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: config.whatsappTo.replace(/[^\d]/g, ''),
    type: 'template',
    template: {
      name: config.whatsappTemplate,
      language: { code: config.whatsappLang },
      components: [{ type: 'body', parameters: [{ type: 'text', text: text.replace(/\s+/g, ' ').slice(0, 900) }] }],
    },
  };
}

export async function sendWhatsapp(text: string): Promise<void> {
  if (!channelReady('whatsapp')) throw new SourceError('WhatsApp', 'WhatsApp is not set up');
  const { status, json } = await fetchJson<{ messages?: Array<{ id: string }>; error?: { message?: string } }>(
    `https://graph.facebook.com/v21.0/${config.whatsappPhoneId}/messages`,
    {
      source: 'WhatsApp',
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.whatsappToken}` },
      body: JSON.stringify(whatsappBody(text)),
      retries: 0,
    },
  );
  if (status !== 200 || !json?.messages?.[0]?.id) throw new SourceError('WhatsApp', `WhatsApp did not send it: ${json?.error?.message ?? `answered ${status}`}`, status);
}

export async function send(c: Channel, text: string): Promise<void> {
  return c === 'telegram' ? sendTelegram(text) : sendWhatsapp(text);
}

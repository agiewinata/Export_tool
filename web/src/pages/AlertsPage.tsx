import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type AlertsResponse } from '../api';
import { ago } from '../format';
import { useApp, useLoad } from '../state';
import { Banner, Empty, Loading, PageHead } from '../components/ui';
import { t, tn } from '../i18n';

export function AlertsPage() {
  const { toast } = useApp();
  const { data, error, loading, reload } = useLoad<AlertsResponse>('/api/alerts');
  const [busy, setBusy] = useState('');

  // Look for anything new as soon as the page opens
  useEffect(() => {
    api('/api/alerts/run', { method: 'POST' }).then(() => { reload(); window.dispatchEvent(new Event('muara:alerts')); }, () => {});
  }, [reload]);

  async function act(kind: 'run' | 'read' | 'telegram' | 'whatsapp') {
    setBusy(kind);
    try {
      if (kind === 'run') {
        const r = await api<{ created: number; sent: number }>('/api/alerts/run', { method: 'POST' });
        toast(r.created ? tn(r.created, '{n} new alert', '{n} new alerts') + (r.sent ? t(', {n} sent to your phone', { n: r.sent }) : '') : t('Nothing new'));
      } else if (kind === 'read') {
        await api('/api/alerts/read', { method: 'POST', body: {} });
      } else {
        await api('/api/alerts/test', { method: 'POST', body: { channel: kind } });
        toast(t('Test message sent to {app}', { app: kind === 'telegram' ? 'Telegram' : 'WhatsApp' }));
      }
      reload();
      window.dispatchEvent(new Event('muara:alerts'));
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy('');
    }
  }

  const alerts = data?.alerts ?? [];
  return (
    <div className="pad">
      <PageHead
        title={t('Alerts')}
        actions={<>
          {data && data.unread > 0 && <button className="btn s" onClick={() => act('read')} disabled={!!busy}>{t('Mark all as read')}</button>}
          <button className="btn" onClick={() => act('run')} disabled={!!busy}>{busy === 'run' ? t('Checking') : t('Check now')}</button>
        </>}
      >
        {t('Late or arriving shipments, payments that are due, big moves in world prices, and buyers who failed the check. Muara looks every 30 minutes.')}
      </PageHead>
      {error && <Banner tone="bad">{error}</Banner>}
      {loading && !data && <Loading />}
      {data && alerts.length === 0 && <Empty title={t('Nothing needs you')}>{t('When a shipment runs late or a payment comes due, it shows here.')}</Empty>}
      {alerts.length > 0 && (
        <ul className="panel alist">
          {alerts.map((a) => (
            <li key={a.key} className={a.read_at ? 'read' : undefined}>
              <span className={`adot ${a.level}`} aria-hidden="true" />
              <div>
                <p className="atitle">{a.link ? <Link to={a.link}>{a.title}</Link> : a.title}</p>
                <p className="mute">{a.detail}</p>
                <p className="faint">{ago(a.created_at)}{a.sent ? t(', sent to {apps}', { apps: a.sent.split(' ').map((c) => (c === 'telegram' ? 'Telegram' : 'WhatsApp')).join(t(' and ')) }) : ''}{!a.read_at ? t(', new') : ''}</p>
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="two mt2">
        <section className="panel pp">
          <div className="ph0"><h2>{t('Telegram')}</h2><span className={`pill ${data?.channels.telegram ? 'good' : ''}`}>{data?.channels.telegram ? t('Set up') : t('Not set up')}</span></div>
          <p className="mute mt">{t('Free. Alerts arrive as messages from your own bot.')}</p>
          <ol className="howto">
            <li>{t('In Telegram, message')} <b>@BotFather</b>{t(', send')} <code>/newbot</code> {t('and copy the token it gives you.')}</li>
            <li>{t('Send any message to your new bot, then open')} <code>https://api.telegram.org/bot&lt;token&gt;/getUpdates</code> {t('in a browser and copy the number after')} <code>"chat":{'{'}"id":</code>.</li>
            <li>{t('Add')} <code>TELEGRAM_BOT_TOKEN</code> {t('and')} <code>TELEGRAM_CHAT_ID</code> {t('to the')} <code>.env</code> {t('file and restart Muara.')}</li>
          </ol>
          {data?.channels.telegram && <div className="acts"><button className="btn s" onClick={() => act('telegram')} disabled={!!busy}>{t('Send a test message')}</button></div>}
        </section>
        <section className="panel pp">
          <div className="ph0"><h2>{t('WhatsApp')}</h2><span className={`pill ${data?.channels.whatsapp ? 'good' : 'warn'}`}>{data?.channels.whatsapp ? t('Set up') : t('Needs a paid account')}</span></div>
          <p className="mute mt">{t('Through Meta\'s WhatsApp Cloud API. Meta charges for each alert it delivers, at its rate for Indonesia, and a business can only start a chat with a message template that Meta has approved.')}</p>
          <ol className="howto">
            <li>{t('Set up a WhatsApp Business account in Meta\'s developer dashboard and add a phone number.')}</li>
            <li>{t('Make a "utility" message template whose text is just')} <code>{'{{1}}'}</code>{t(', and wait for Meta to approve it.')}</li>
            <li>{t('Add')} <code>WHATSAPP_TOKEN</code>, <code>WHATSAPP_PHONE_NUMBER_ID</code>, <code>WHATSAPP_TO</code> {t('(your number),')} <code>WHATSAPP_TEMPLATE</code> {t('and')} <code>WHATSAPP_TEMPLATE_LANG</code> {t('to')} <code>.env</code>{t(', then restart.')}</li>
          </ol>
          {data?.channels.whatsapp && <div className="acts"><button className="btn s" onClick={() => act('whatsapp')} disabled={!!busy}>{t('Send a test message')}</button></div>}
        </section>
      </div>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type AlertsResponse } from '../api';
import { ago } from '../format';
import { useApp, useLoad } from '../state';
import { Banner, Empty, Loading, PageHead } from '../components/ui';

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
        toast(r.created ? `${r.created} new alert${r.created > 1 ? 's' : ''}${r.sent ? `, ${r.sent} sent to your phone` : ''}` : 'Nothing new');
      } else if (kind === 'read') {
        await api('/api/alerts/read', { method: 'POST', body: {} });
      } else {
        await api('/api/alerts/test', { method: 'POST', body: { channel: kind } });
        toast(`Test message sent to ${kind === 'telegram' ? 'Telegram' : 'WhatsApp'}`);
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
        title="Alerts"
        actions={<>
          {data && data.unread > 0 && <button className="btn s" onClick={() => act('read')} disabled={!!busy}>Mark all as read</button>}
          <button className="btn" onClick={() => act('run')} disabled={!!busy}>{busy === 'run' ? 'Checking' : 'Check now'}</button>
        </>}
      >
        Late or arriving shipments, payments that are due, big moves in world prices, and buyers who failed the check. Muara looks every 30 minutes.
      </PageHead>
      {error && <Banner tone="bad">{error}</Banner>}
      {loading && !data && <Loading />}
      {data && alerts.length === 0 && <Empty title="Nothing needs you">When a shipment runs late or a payment comes due, it shows here.</Empty>}
      {alerts.length > 0 && (
        <ul className="panel alist">
          {alerts.map((a) => (
            <li key={a.key} className={a.read_at ? 'read' : undefined}>
              <span className={`adot ${a.level}`} aria-hidden="true" />
              <div>
                <p className="atitle">{a.link ? <Link to={a.link}>{a.title}</Link> : a.title}</p>
                <p className="mute">{a.detail}</p>
                <p className="faint">{ago(a.created_at)}{a.sent ? `, sent to ${a.sent.split(' ').map((c) => (c === 'telegram' ? 'Telegram' : 'WhatsApp')).join(' and ')}` : ''}{!a.read_at ? ', new' : ''}</p>
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="two mt2">
        <section className="panel pp">
          <div className="ph0"><h2>Telegram</h2><span className={`pill ${data?.channels.telegram ? 'good' : ''}`}>{data?.channels.telegram ? 'Set up' : 'Not set up'}</span></div>
          <p className="mute mt">Free. Alerts arrive as messages from your own bot.</p>
          <ol className="howto">
            <li>In Telegram, message <b>@BotFather</b>, send <code>/newbot</code> and copy the token it gives you.</li>
            <li>Send any message to your new bot, then open <code>https://api.telegram.org/bot&lt;token&gt;/getUpdates</code> in a browser and copy the number after <code>"chat":{'{'}"id":</code>.</li>
            <li>Add <code>TELEGRAM_BOT_TOKEN</code> and <code>TELEGRAM_CHAT_ID</code> to the <code>.env</code> file and restart Muara.</li>
          </ol>
          {data?.channels.telegram && <div className="acts"><button className="btn s" onClick={() => act('telegram')} disabled={!!busy}>Send a test message</button></div>}
        </section>
        <section className="panel pp">
          <div className="ph0"><h2>WhatsApp</h2><span className={`pill ${data?.channels.whatsapp ? 'good' : 'warn'}`}>{data?.channels.whatsapp ? 'Set up' : 'Needs a paid account'}</span></div>
          <p className="mute mt">Through Meta's WhatsApp Cloud API. Meta charges for each alert it delivers, at its rate for Indonesia, and a business can only start a chat with a message template that Meta has approved.</p>
          <ol className="howto">
            <li>Set up a WhatsApp Business account in Meta's developer dashboard and add a phone number.</li>
            <li>Make a "utility" message template whose text is just <code>{'{{1}}'}</code>, and wait for Meta to approve it.</li>
            <li>Add <code>WHATSAPP_TOKEN</code>, <code>WHATSAPP_PHONE_NUMBER_ID</code>, <code>WHATSAPP_TO</code> (your number), <code>WHATSAPP_TEMPLATE</code> and <code>WHATSAPP_TEMPLATE_LANG</code> to <code>.env</code>, then restart.</li>
          </ol>
          {data?.channels.whatsapp && <div className="acts"><button className="btn s" onClick={() => act('whatsapp')} disabled={!!busy}>Send a test message</button></div>}
        </section>
      </div>
    </div>
  );
}

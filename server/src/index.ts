import { config } from './config.js';
import { openDb } from './db.js';
import { buildApp } from './app.js';
import { DemandService } from './services/demand.js';
import { ShipmentService } from './services/shipments.js';
import { runChecks } from './services/health.js';
import { getProduct } from './data/products.js';
import { TrustService } from './services/trust.js';
import { PriceService } from './services/prices.js';
import { AlertService } from './services/alerts.js';

const db = openDb(config.dbPath);
const demand = new DemandService(db);
const shipments = new ShipmentService(db);
const trust = new TrustService(db);
const prices = new PriceService(db);
const alerts = new AlertService(db, shipments, prices);
const app = await buildApp({ db, demand, shipments, trust, prices, alerts });

// Without a password, Muara only listens on this computer. Opening it to a network needs a password.
const loopback = ['127.0.0.1', '::1', 'localhost'].includes(config.host);
if (!loopback && !config.appPassword && !config.allowNoPassword) {
  console.error(`Muara is set to listen on ${config.host}, which other computers can reach, but APP_PASSWORD is empty.\nSet APP_PASSWORD in .env (at least 10 characters), or set HOST=127.0.0.1 to use it on this computer only.`);
  process.exit(1);
}
if (config.appPassword && config.appPassword.length < 10) {
  console.error('APP_PASSWORD is shorter than 10 characters. Pick a longer one, such as four unrelated words.');
  process.exit(1);
}
if (config.appPassword && !loopback && !(config.tlsCert && config.tlsKey) && !config.trustProxy) {
  console.warn('Note: Muara is open to the network over plain HTTP, so the password can be read by others on the same Wi-Fi. See SECURITY.md for how to add HTTPS.');
}
await app.listen({ port: config.port, host: config.host });
console.log(`Muara is running on http://localhost:${config.port}`);

// Warm up: check the sources, start loading coffee demand, and start tracking.
void runChecks(db, { trust, prices }).then((checks) => {
  for (const c of checks) console.log(`${c.ok ? 'ok  ' : 'warn'} ${c.source}: ${c.message}`);
});
const coffee = getProduct('coffee');
if (coffee) demand.ensure(coffee);
shipments.startTimer();
setInterval(() => void runChecks(db, { trust, prices }), 6 * 3_600_000).unref();

// Work out alerts now and every 30 minutes, and send new ones to your phone if set up
const runAlerts = () => alerts.run().catch((err) => console.log(`warn alerts: ${err instanceof Error ? err.message : err}`));
setTimeout(runAlerts, 60_000).unref();

setInterval(runAlerts, 30 * 60_000).unref();

const stop = async () => {
  await app.close();
  db.close();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

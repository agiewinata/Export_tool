import { config } from './config.js';
import { openDb } from './db.js';
import { buildApp } from './app.js';
import { DemandService } from './services/demand.js';
import { ShipmentService } from './services/shipments.js';
import { runChecks } from './services/health.js';
import { getProduct } from './data/products.js';

const db = openDb(config.dbPath);
const demand = new DemandService(db);
const shipments = new ShipmentService(db);
const app = await buildApp({ db, demand, shipments });

await app.listen({ port: config.port, host: '0.0.0.0' });
console.log(`Muara is running on http://localhost:${config.port}`);

// Warm up: check the sources, start loading coffee demand, and start tracking.
void runChecks(db).then((checks) => {
  for (const c of checks) console.log(`${c.ok ? 'ok  ' : 'warn'} ${c.source}: ${c.message}`);
});
const coffee = getProduct('coffee');
if (coffee) demand.ensure(coffee);
shipments.startTimer();
setInterval(() => void runChecks(db), 6 * 3_600_000).unref();

const stop = async () => {
  await app.close();
  db.close();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

// Timing of monthly UN Comtrade calls with many countries. Ordinary data requests only.
const UA = { 'user-agent': 'Muara/1.0 (export platform; https://github.com/agiewinata/Export_tool)' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const all = '702,458,764,704,608,392,410,156,36,699,784,682,842,276,528';
for (const [reps, p] of [[all, '202510'], [all, '202509'], ['702,458,764,704,608', '202508'], ['392,410,156,36,699', '202508'], [all, '202412'], [all, '202411'], [all, '202410'], ['458', '202407']]) {
  const t = Date.now();
  let s = 0, n = -1, body = '';
  try {
    const r = await fetch(`https://comtradeapi.un.org/public/v1/preview/C/M/HS?reporterCode=${reps}&period=${p}&cmdCode=090111&flowCode=M&partnerCode=0,360`, { headers: UA, signal: AbortSignal.timeout(90000) });
    s = r.status; body = await r.text(); try { n = JSON.parse(body).data?.length ?? -1; } catch {}
  } catch (e) { body = String(e); }
  console.log(p, reps.split(',').length, 'countries', s, n, 'rows', Date.now() - t, 'ms', s !== 200 ? body.slice(0, 160) : '', 'retry-after', '');
  await sleep(1500);
}

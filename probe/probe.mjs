// Second look at the same free sources. Ordinary data requests only.
const UA = { 'user-agent': 'Muara/1.0 (export platform; https://github.com/agiewinata/Export_tool)' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const get = async (u) => { try { const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(60000) }); return [r.status, await r.text()]; } catch (e) { return [0, String(e)]; } };
const log = (...a) => console.log(...a);
const W = 'https://wits.worldbank.org/API/V1/SDMX/V21/datasource/TRN';
log('=== WITS');
for (const u of [
  `${W}/reporter/156/partner/360/product/090111/year/2023/datatype/aveestimated`,
  `${W}/reporter/156/partner/360/product/090111/year/2021/datatype/reported`,
  `${W}/reporter/156/partner/360/product/090111/year/2019/datatype/reported`,
  `${W}/reporter/156/partner/all/product/090111/year/2023/datatype/reported`,
  `${W}/reporter/356/partner/all/product/090111/year/2023/datatype/reported`,
  `${W}/reporter/156/partner/360/product/all/year/2023/datatype/reported`,
  `${W}/reporter/356/partner/360/product/090111/year/2022/datatype/reported`,
  `${W}/reporter/458/partner/360/product/100630/year/2022/datatype/reported`,
  `https://wits.worldbank.org/API/V1/wits/datasource/trn/dataavailability/country/156/year/2023`,
  `https://wits.worldbank.org/API/V1/wits/datasource/trn/country/360`,
]) {
  const [s, t] = await get(u);
  const obs = [...t.matchAll(/<Obs [^>]*>/g)].map((m) => m[0]);
  const series = [...t.matchAll(/<Series [^>]*>/g)].map((m) => m[0]);
  log(u.replace(W, ''), s, t.length, 'series', series.length, JSON.stringify(series.slice(0, 4)), JSON.stringify(obs.slice(0, 4)));
  if (series.length > 4) { const ps = series.map((x) => (x.match(/PARTNER="(\w+)"/) || [])[1]); log('  partners', ps.join(',')); const s360 = series.findIndex((x) => /PARTNER="360"/.test(x)); if (s360 >= 0) log('  360:', series[s360]); }
  if (!series.length) log('  body', t.slice(0, 700).replace(/\s+/g, ' '));
  await sleep(2000);
}
log('=== COMTRADE MONTHLY');
for (const p of ['202611', '202610', '202609', '202608', '202606', '202512', '202501', '202401']) {
  const [s, t] = await get(`https://comtradeapi.un.org/public/v1/preview/C/M/HS?reporterCode=702,458&period=${p}&cmdCode=090111&flowCode=M&partnerCode=0,360`);
  let j; try { j = JSON.parse(t); } catch { j = null; }
  log(p, s, j ? `count=${j.count} n=${j.data?.length} err=${j.error ?? ''}` : t.slice(0, 150));
  for (const r of (j?.data ?? []).slice(0, 12)) log('  ', r.reporterCode, r.period, r.partnerCode, r.partner2Code, r.motCode, r.customsCode, r.primaryValue, r.netWgt, r.isAggregate);
  await sleep(2500);
}
log('=== ACRA live filter');
const f = encodeURIComponent(JSON.stringify({ primary_ssic_code: '46223', entity_status_description: ['Live', 'Live Company'] }));
const [s, t] = await get(`https://data.gov.sg/api/action/datastore_search?resource_id=d_df7d2d661c0c11a7c367c9ee4bf896c1&filters=${f}&limit=5`);
let j; try { j = JSON.parse(t); } catch { j = null; }
log(s, 'total', j?.result?.total, (j?.result?.records ?? []).map((r) => `${r.entity_name} | ${r.entity_status_description} | ${r.primary_user_described_activity} | ${r.secondary_ssic_description}`).join(' ;; '), s !== 200 ? t.slice(0, 200) : '');
await sleep(2000);
const f2 = encodeURIComponent(JSON.stringify({ secondary_ssic_code: '46223' }));
const [s2, t2] = await get(`https://data.gov.sg/api/action/datastore_search?resource_id=d_df7d2d661c0c11a7c367c9ee4bf896c1&filters=${f2}&limit=3`);
try { j = JSON.parse(t2); } catch { j = null; }
log('secondary', s2, 'total', j?.result?.total);

// One-off look at the shape of three free sources before building on them. Ordinary data requests only.
const UA = { 'user-agent': 'Muara/1.0 (export platform; https://github.com/agiewinata/Export_tool)' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const get = async (u, o = {}) => { try { const r = await fetch(u, { headers: { ...UA, ...(o.headers || {}) }, signal: AbortSignal.timeout(60000) }); return [r.status, await r.text()]; } catch (e) { return [0, String(e)]; } };
const log = (...a) => console.log(...a);

log('=== WITS');
for (const [rep, hs, yr] of [['702','090111',2023],['392','090111',2023],['156','090111',2023],['410','090111',2023],['036','090111',2023],['356','090111',2023],['392','080450',2023],['156','090411',2023],['392','100630',2023],['156','180100',2023],['458','100630',2023]]) {
  for (const partner of ['360', '000']) {
    const u = `https://wits.worldbank.org/API/V1/SDMX/V21/datasource/TRN/reporter/${rep}/partner/${partner}/product/${hs}/year/${yr}/datatype/reported`;
    const [s, t] = await get(u);
    const obs = [...t.matchAll(/<Obs [^>]*>/g)].map((m) => m[0]).slice(0, 3);
    const series = [...t.matchAll(/<Series [^>]*>/g)].map((m) => m[0]).slice(0, 3);
    log(rep, hs, yr, 'partner', partner, s, t.length, JSON.stringify(series), JSON.stringify(obs), s !== 200 || !obs.length ? t.slice(0, 300) : '');
    await sleep(1500);
  }
}

log('=== COMTRADE MONTHLY');
for (const q of [
  'reporterCode=702&period=202401,202402,202403,202404,202405,202406,202407,202408,202409,202410,202411,202412&cmdCode=090111&flowCode=M&partnerCode=0',
  'reporterCode=702&period=202501,202502,202503,202504,202505,202506,202507,202508,202509,202510,202511,202512&cmdCode=090111&flowCode=M&partnerCode=0',
  'reporterCode=702,458,764&period=202401,202402,202403,202404,202405,202406,202407,202408,202409,202410,202411,202412&cmdCode=090111&flowCode=M&partnerCode=0',
  'reporterCode=702&period=2024&cmdCode=090111&flowCode=M&partnerCode=0',
]) {
  for (const path of ['C/M/HS', 'C/A/HS']) {
    if (q.includes('period=2024&') !== (path === 'C/A/HS')) continue;
    const [s, t] = await get(`https://comtradeapi.un.org/public/v1/preview/${path}?${q}`);
    let j; try { j = JSON.parse(t); } catch { j = null; }
    log(path, q.slice(0, 60), s, j ? `count=${j.count} n=${j.data?.length} err=${j.error ?? ''}` : t.slice(0, 200));
    for (const r of (j?.data ?? []).slice(0, 40)) log('  ', r.reporterCode, r.period, r.partnerCode, r.partner2Code, r.motCode, r.customsCode, r.primaryValue, r.netWgt, r.qtyUnitCode, r.qty, r.isAggregate);
    await sleep(2500);
  }
}

log('=== ACRA SSIC');
const ids = ['d_8575e84912df3c28995b8e6e0e05205a','d_3a3807c023c61ddfba947dc069eb53f2','d_c0650f23e94c42e7a20921f4c5b75c24','d_acbc938ec77af18f94cecc4a7c9ec720','d_124a9bd407c7a25f8335b93b86e50fdd','d_4526d47d6714d3b052eed4a30b8b1ed6','d_b58303c68e9cf0d2ae93b73ffdbfbfa1','d_fa2ed456cf2b8597bb7e064b08fc3c7c','d_85518d970b8178975850457f60f1e738','d_478f45a9c541cbe679ca55d1cd2b970b','d_5573b0db0575db32190a2ad27919a7aa','d_a2141adf93ec2a3c2ec2837b78d6d46e','d_9af9317c646a1c881bb5591c91817cc6','d_67e99e6eabc4aad9b5d48663b579746a','d_5c4ef48b025fdfbc80056401f06e3df9','d_181005ca270b45408b4cdfc954980ca2','d_4130f1d9d365d9f1633536e959f62bb7','d_2b8c54b2a490d2fa36b925289e5d9572','d_df7d2d661c0c11a7c367c9ee4bf896c1','d_72f37e5c5d192951ddc5513c2b134482','d_0cc5f52a1f298b916f317800251057f3','d_e97e8e7fc55b85a38babf66b0fa46b73','d_af2042c77ffaf0db5d75561ce9ef5688','d_1cd970d8351b42be4a308d628a6dd9d3','d_31af23fdb79119ed185c256f03cb5773','d_4e3db8955fdcda6f9944097bef3d2724','d_300ddc8da4e8f7bdc1bfc62d0d99e2e7'];
let first = true; const totals = {};
for (const code of ['46223']) {
  let sum = 0, live = 0;
  for (const id of ids) {
    const f = encodeURIComponent(JSON.stringify({ primary_ssic_code: code }));
    const [s, t] = await get(`https://data.gov.sg/api/action/datastore_search?resource_id=${id}&filters=${f}&limit=1000`);
    let j; try { j = JSON.parse(t); } catch { j = null; }
    const recs = j?.result?.records ?? [];
    if (first && recs[0]) { log('fields', Object.keys(recs[0]).join(',')); log('sample', JSON.stringify(recs[0]).slice(0, 900)); first = false; }
    const statuses = {}; for (const r of recs) statuses[r.entity_status_description] = (statuses[r.entity_status_description] || 0) + 1;
    log(code, id.slice(0, 8), s, 'total', j?.result?.total, 'got', recs.length, JSON.stringify(statuses), s !== 200 ? t.slice(0, 150) : '');
    sum += recs.length; live += recs.filter((r) => /^live/i.test(String(r.entity_status_description))).length;
    await sleep(1500);
  }
  totals[code] = { sum, live };
}
log('totals', JSON.stringify(totals));
for (const code of ['46222', '46224', '46301', '46303', '46309']) {
  const f = encodeURIComponent(JSON.stringify({ primary_ssic_code: code }));
  const [s, t] = await get(`https://data.gov.sg/api/action/datastore_search?resource_id=${ids[18]}&filters=${f}&limit=3`);
  let j; try { j = JSON.parse(t); } catch { j = null; }
  log(code, 'S-dataset', s, 'total', j?.result?.total, (j?.result?.records ?? []).map((r) => `${r.entity_name} | ${r.entity_status_description} | ${r.primary_ssic_description}`).join(' ;; '));
  await sleep(1500);
}

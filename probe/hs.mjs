// One look at the UN Comtrade HS code list. One ordinary download.
const t = Date.now();
const r = await fetch('https://comtradeapi.un.org/files/v1/app/reference/H6.json', { headers: { 'user-agent': 'Muara/1.0 (export platform; https://github.com/agiewinata/Export_tool)' } });
const text = await r.text();
console.log('status', r.status, 'bytes', text.length, 'ms', Date.now() - t, r.headers.get('content-type'), r.headers.get('last-modified'));
const j = JSON.parse(text);
console.log('keys', Object.keys(j).join(','), j.classCode, j.className);
const res = j.results;
const lv = {}; for (const x of res) lv[x.aggrlevel] = (lv[x.aggrlevel] || 0) + 1;
console.log('levels', JSON.stringify(lv), 'total', res.length);
for (const id of ['09', '0901', '090111', '080450', '100630', '400122', '151110', '030617', '440710', '999999']) console.log(JSON.stringify(res.find((x) => x.id === id) ?? id + ' missing'));
console.log(JSON.stringify(res.slice(0, 4)));
console.log('leaf sample', JSON.stringify(res.filter((x) => String(x.id).length === 6).slice(0, 3)));
console.log('odd ids', JSON.stringify(res.filter((x) => !/^(TOTAL|\d{2}|\d{4}|\d{6})$/.test(x.id)).slice(0, 10)));

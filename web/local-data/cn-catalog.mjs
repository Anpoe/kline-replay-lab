import unzipper from 'unzipper';

// Match against the actual trading universe. In particular, 000001.SH is NOT 000001.SZ.
export async function refreshNames(instruments, previous, fetcher = fetch) {
  const universe = new Map(instruments.map(i => [i.id, i]));
  const names = { ...previous };
  for (const item of instruments) if (!names[item.id] && item.nameResolved) names[item.id] = item.name;
  const sources = new Map();
  const missingIndices = instruments.filter(i=>i.assetType==='index' && !names[i.id]);
  async function read(url) {
    const r = await fetcher(url, { signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r;
  }
  if (missingIndices.some(i=>i.id.endsWith('.SZ'))) sources.set('深证指数', async () => {
    const found = new Map();
    try {
      const r = await read('https://www.cnindex.com.cn/index/indexList?channelCode=-1&rows=5000&pageNum=1');
      const {data} = await r.json();
      if (Array.isArray(data?.rows) && data.rows.length === Number(data.total)) {
        for (const {indexcode:code,indexname:name} of data.rows) {
          if (/^399\d{3}$/.test(code) && typeof name==='string' && name.trim()) found.set(`${code}.SZ`,name);
        }
      }
    } catch { /* Try the bounded SZSE fallback for missing active indices. */ }
    const latest = Math.max(...instruments.filter(i=>i.assetType==='index' && i.id.endsWith('.SZ')).map(i=>i.lastTimestamp || 0));
    const pending = missingIndices.filter(i=>/^399\d{3}\.SZ$/.test(i.id) && (i.lastTimestamp || 0)===latest && !found.has(i.id)).slice(0,64);
    const deadline = Date.now()+18000;
    await Promise.all(Array.from({length:3},async()=>{
      while (pending.length && Date.now()<deadline) {
        const {id} = pending.shift();
        const code=id.slice(0,6);
        try {
          const r=await read(`https://www.szse.cn/api/market/ssjjhq/getTimeData?marketId=1&code=${code}`);
          const {data}=await r.json();
          if (data?.code===code && data.name) found.set(id,data.name);
        } catch { /* A missing name is not evidence of delisting. */ }
      }
    }));
    return [...found].map(([id,name])=>[id,name,'index']);
  });
  // BSE instrument pages: /market_data/bse_indices/bse_{bz50,zjtx}.html.
  // Their linked index scripts identify the instruments by indexId, not position.
  const bseIndices = new Map([['899050.BJ','北证50'],['899601.BJ','北证专精特新']]);
  if (missingIndices.some(i=>bseIndices.has(i.id))) sources.set('北证指数',async()=>
    [...bseIndices].filter(([id])=>!names[id]).map(([id,name])=>[id,name,'index']));
  sources.set('北证股票', async () => {
    const r = await read('https://www.cninfo.com.cn/new/data/bj_stock.json');
    const { stockList } = await r.json();
    const activeOrgs = new Set(stockList.filter(s=>s.code.startsWith('920') && s.orgId).map(s=>s.orgId));
    return stockList.filter(s => s.category === 'A股' && (s.code.startsWith('920') || !activeOrgs.has(s.orgId) || universe.has(`${s.code}.BJ`)))
      .map(s => [`${s.code}.BJ`, s.zwjc, 'stock']);
  });
  for (const [group, label, asset] of [['fund','上交所基金','fund'], ['index','上交所指数','index'], ['reits','上交所REITs','fund'], ['ashare','沪市主板股票','stock'], ['kshare','科创板股票','stock']]) {
    sources.set(label, async () => {
      const r = await read(`https://yunhq.sse.com.cn:32042/v1/sh1/list/exchange/${group}?select=code,name&begin=0&end=4000`);
      const { list, total } = await r.json();
      if (list.length !== total) throw new Error('列表不完整');
      return list.map(([code, name]) => [`${code}.SH`, name, asset]);
    });
  }
  for (const stock of [true, false]) sources.set(stock ? '深交所股票' : '深交所基金', async () => {
    const r = await read(`https://www.szse.cn/api/report/ShowReport?SHOWTYPE=xlsx&CATALOGID=${stock ? 1110 : 1105}&TABKEY=tab1`);
    const zip = await unzipper.Open.buffer(Buffer.from(await r.arrayBuffer()));
    const sheet = zip.files.find(f => f.path === 'xl/worksheets/sheet1.xml');
    if (!sheet || sheet.uncompressedSize > 16000000) throw new Error('工作表格式异常');
    const xml = (await sheet.buffer()).toString('utf8');
    if (!xml.includes(stock ? 'A股代码' : '基金代码') || !xml.includes(stock ? 'A股简称' : '基金简称')) throw new Error('表头异常');
    const codeCell = stock ? /<c r="E\d+"[^>]*><is><t>(\d{6})<\/t>/ : /<c r="A\d+"[^>]*><is><t>(\d{6})<\/t>/;
    const nameCell = stock ? /<c r="F\d+"[^>]*><is><t>([^<]+)<\/t>/ : /<c r="B\d+"[^>]*><is><t>([^<]+)<\/t>/;
    const rows = [];
    for (const [row] of xml.matchAll(/<row\b[^>]*>[\s\S]*?<\/row>/g)) {
      const code = row.match(codeCell)?.[1];
      const name = row.match(nameCell)?.[1];
      if (code && name) rows.push([`${code}.SZ`, name.replaceAll('&amp;', '&'), stock ? 'stock' : 'fund']);
    }
    return rows;
  });
  const jobs = [...sources].filter(([source]) => {
    const kind = source.endsWith('股票') ? 'stock' : source.endsWith('指数') ? 'index' : 'fund';
    const suffix = source.startsWith('深') ? '.SZ' : source.startsWith('北') ? '.BJ' : '.SH';
    return instruments.some(i => i.assetType === kind && i.id.endsWith(suffix));
  });
  const results = await Promise.allSettled(jobs.map(([,run]) => run()));
  const failed = [];
  const verified = new Set();
  const candidates = new Map();
  results.forEach((result, index) => {
    let count = 0;
    if (result.status === 'fulfilled') for (const [id, raw, kind] of result.value) {
      if (typeof raw !== 'string') continue;
      const name = raw.trim();
      if (!name || name === '-' || name.length > 80 || /[<>\u0000-\u001f]/.test(name)) continue;
      if (!universe.has(id) && ['stock','fund'].includes(kind) && /^\d{6}\.(SZ|SH|BJ)$/.test(id)) {
        candidates.set(id,{id,name,assetType:kind});
      }
      if (universe.get(id)?.assetType !== kind) continue;
      // Retain richer cached ETF names over abbreviated exchange tickers.
      if (kind === 'stock' || !names[id] || name.length >= names[id].length) names[id] = name;
      verified.add(id);
      count++;
    }
    if (!count) failed.push(jobs[index][0] + (result.status === 'rejected' ? `（${result.reason.message}）` : '（无匹配）'));
  });
  const latestIndex = Math.max(0,...instruments.filter(i=>i.assetType==='index').map(i=>i.lastTimestamp || 0));
  const missing = missingIndices.filter(i=>i.lastTimestamp===latestIndex && !names[i.id]);
  if (missing.length) failed.push(`当日指数名称仍缺 ${missing.length} 个`);
  return { names, failed, verified: verified.size, candidates: [...candidates.values()] };
}

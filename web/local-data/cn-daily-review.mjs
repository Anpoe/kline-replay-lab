// Exclude index levels: their turnover is not price times index volume.
export function quantityIssue(bar){
  if(!(bar.volume>0 && bar.turnover>0))return 'missing-totals';
  if(bar.turnover<(bar.low-0.001)*Math.max(0,bar.volume-100) ||
     bar.turnover>(bar.high+0.001)*(bar.volume+100))return 'outside-range';
  return null;
}

// Official share counts can clarify one rounded lot, not an unexplained
// change of price, amount, session or a materially different quantity.
export function corroboratesVolume(prior,bar,asset){
  if(!prior || !bar || !['stock','fund','index'].includes(asset) || !(prior.volume>0 && bar.volume>0 && bar.turnover>0) ||
     Math.abs(prior.volume-bar.volume)>100 || !['timestamp','open','high','low','close','turnover'].every(k=>prior[k]===bar[k]))return false;
  return asset==='index' || (bar.turnover>=bar.low*bar.volume && bar.turnover<=bar.high*bar.volume);
}

// An additional feed response is not proof of a correction. Accept only
// unambiguous cumulative increases, leaving discrepancies for review.
export function reviewDailyChange(existing, incoming, assetType) {
  const fields = ['open','high','low','close'];
  const priceDifference = fields.some(key=>existing[key] !== incoming[key]);
  const roundingOnly = assetType === 'index' && fields.every(key=>Math.abs(existing[key]-incoming[key])<=0.005001);
  if (priceDifference && !roundingOnly) return 'price';
  if (existing.volume === incoming.volume && existing.turnover === incoming.turnover) return 'same';
  if (![existing.volume, existing.turnover, incoming.volume, incoming.turnover].every(Number.isFinite)) return 'totals';
  if (incoming.volume > existing.volume && incoming.turnover > existing.turnover && assetType !== 'index') {
    const implied = incoming.turnover / incoming.volume;
    if (implied >= incoming.low - 0.001 && implied <= incoming.high + 0.001) return 'increase';
  }
  return 'totals';
}

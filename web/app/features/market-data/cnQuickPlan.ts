export function cnQuickPlan() {
  return cnRebuildPlan('tdx');
}

// Keep the persisted setup and local service request in sync. Neither plan
// owns the user's global auto-update schedule.
export function cnRebuildPlan(provider: 'baostock' | 'tdx') {
  const bao = provider === 'baostock';
  const source = bao ? 'baostock' : 'tdx-zip';
  const cnIncrementalSource = bao ? 'baostock' : 'tdx-realtime';
  return {
    saved: {
      kind: bao ? 'advanced' : 'quick', cnMarket: true, usMarket: false,
      assets: bao ? ['A股股票（含退市）', '交易所指数'] : ['A股股票（含退市）', '交易所指数', '场内基金'],
      cnInitialSource: source, cnIncrementalSource, minimumTimeframe: '1d', derivedTimeframes: ['1w', '1mo'],
      source: bao ? 'BaoStock 前复权日线' : '通达信官方完整包（不复权）',
      catalog: bao ? 'BaoStock 品种目录' : '在线证券名称目录',
      snapshotPolicy: '仅保存变化分区和训练引用版本', keepRawPackage: false,
    },
    request: {
      assets: bao ? ['stock', 'index'] : ['stock', 'index', 'fund'],
      includeDelisted: true, historyRange: 'all', keepRawPackage: false,
      source, cnIncrementalSource, provider, adjustmentType: bao ? 'qfq' : 'none',
    },
  };
}

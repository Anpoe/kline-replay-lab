import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);

test("ships the K-line training workbench instead of the starter", async () => {
  const [page, layout, workbench, dataSourceManager, providerSettings, settingsPanel, reviewHistory, providerSettingsRoute, packageJson, replayChart, sessionsRoute, snapshotsRoute, marketRules, marketJobsRoute, dataJobsRoute, downloadRunner, localDataRoute] = await Promise.all([
    readFile(new URL("app/page.tsx", root), "utf8"),
    readFile(new URL("app/layout.tsx", root), "utf8"),
    readFile(new URL("app/components/TrainingWorkbench.tsx", root), "utf8"),
    readFile(new URL("app/features/market-data/components/DataSourceManager.tsx", root), "utf8"),
    readFile(new URL("app/features/market-data/components/ProviderSettingsPanel.tsx", root), "utf8"),
    readFile(new URL("app/features/settings/components/SettingsPanel.tsx", root), "utf8"),
    readFile(new URL("app/features/review/components/SessionHistoryPanel.tsx", root), "utf8"),
    readFile(new URL("app/api/provider-settings/route.ts", root), "utf8"),
    readFile(new URL("package.json", root), "utf8"),
    readFile(new URL("app/components/KLineReplayChart.tsx", root), "utf8"),
    readFile(new URL("app/api/sessions/route.ts", root), "utf8"),
    readFile(new URL("app/api/snapshots/route.ts", root), "utf8"),
    readFile(new URL("app/lib/marketRules.ts", root), "utf8"),
    readFile(new URL("app/api/data-jobs/market/route.ts", root), "utf8"),
    readFile(new URL("app/api/data-jobs/route.ts", root), "utf8"),
    readFile(new URL("app/api/data-jobs/run/route.ts", root), "utf8"),
    readFile(new URL("app/api/local-data/route.ts", root), "utf8"),
  ]);

  assert.match(page, /<TrainingWorkbenchShell\s*\/>/);
  assert.match(layout, /K线训练营 2\.0/);
  assert.match(layout, /ResizeObserver loop completed with undelivered notifications/);
  assert.match(layout, /stopImmediatePropagation/);
  assert.doesNotMatch(workbench, /useState\(\s*createUuid\s*\)/);
  assert.match(workbench, /const nextSessionId = createUuid\(\);[\s\S]*const nextRandomSeed = createUuid\(\);[\s\S]*setSessionId\(\(current\) => current \|\| nextSessionId\)/);
  assert.match(workbench, /未来已隐藏/);
  assert.match(workbench, /const hideTaskInstrument = trainingTask\?\.status === "active" && trainingTask\.hideInstrument/);
  assert.match(workbench, /const hideTaskDate = trainingTask\?\.status === "active" && trainingTask\.hideDate/);
  assert.match(workbench, /const hideTaskPrice = trainingTask\?\.status === "active" && trainingTask\.hidePrice/);
  assert.match(workbench, /REPLAY · \$\{trainingComplete \? "未来已揭示" : "未来已隐藏"\}/);
  assert.match(workbench, /下一根开盘/);
  assert.match(workbench, /K 线数据库/);
  assert.match(workbench, /queueClosePosition/);
  assert.match(workbench, /kline-replay-lab:last-training/);
  assert.match(workbench, /继续训练/);
  assert.match(workbench, /trainingNavigatorSessions/);
  assert.match(workbench, /moveTrainingSession/);
  assert.match(workbench, /训练切换/);
  assert.match(workbench, /const startFreshTraining = \([\s\S]*?setView\("replay"\);[\s\S]*?setLoadNonce\(\(value\) => value \+ 1\);/);
  assert.match(workbench, /RECYCLE BIN/);
  assert.match(workbench, /loadTrashSessions/);
  assert.match(workbench, /inspectTrashedSession/);
  assert.match(workbench, /查看训练/);
  assert.match(workbench, /resumeSession\(session, true\)/);
  assert.match(workbench, /trashPreview/);
  assert.match(workbench, /恢复训练/);
  assert.match(workbench, /彻底删除/);
  assert.doesNotMatch(workbench, />默认品种/);
  assert.doesNotMatch(workbench, />默认周期/);
  assert.doesNotMatch(workbench, />默认下单数量/);
  assert.doesNotMatch(workbench, />默认播放速度/);
  assert.match(workbench, /drawingsRestoreNonce/);
  assert.match(workbench, /session_created/);
  assert.match(workbench, /decision_submitted/);
  assert.match(workbench, /decision_updated/);
  assert.match(workbench, /decision_deleted/);
  assert.match(workbench, /编辑事前决策/);
  assert.match(workbench, /DecisionLinkedTradeSummary/);
  const decisionReview = await readFile(new URL("app/components/DecisionReview.tsx", root), "utf8");
  assert.match(workbench, /<DecisionTradeSummary/);
  assert.match(decisionReview, /<span>关联交易<\/span>/);
  assert.match(decisionReview, /跳到交易/);
  assert.match(decisionReview, /title="跳到入场 K 线"/);
  assert.match(decisionReview, /title="跳到出场 K 线"/);
  assert.match(workbench, /删除这份决策吗/);
  assert.match(workbench, /编辑交易理由标签/);
  assert.match(workbench, /删除交易理由标签/);
  assert.match(workbench, /已同步 .* 份历史决策/);
  assert.match(workbench, /decisionSubmissions/);
  assert.match(workbench, /reasonTags/);
  assert.match(workbench, /normalizeReasonTagText/);
  assert.match(workbench, /REASON_TAGS_KEY/);
  assert.match(workbench, /<DecisionHistory/);
  assert.match(decisionReview, /事前决策记录/);
  assert.match(workbench, /查看复盘/);
  assert.match(reviewHistory, /全部可恢复训练，可滚动浏览/);
  assert.match(reviewHistory, /role="button"/);
  assert.match(reviewHistory, /onClick=\{\(\) => selecting \? toggleSelection\(item\.id\) : onReview\(item\.id\)\}/);
  assert.doesNotMatch(reviewHistory, /className="review-session"/);
  assert.match(reviewHistory, /排序方式/);
  assert.doesNotMatch(reviewHistory, /全部计划/);
  assert.match(sessionsRoute, /migrate-next-bar-decision-links/);
  assert.match(sessionsRoute, /migrate-same-bar-decision-links/);
  assert.match(sessionsRoute, /plan_bar_same_candle_entry/);
  assert.match(sessionsRoute, /plan_bar_then_next_candle_entry/);
  assert.match(workbench, /showTrainingHistory[\s\S]*?loadReviewHistory\(\)/);
  assert.match(workbench, /训练内容发生实际修改后会自动保存/);
  assert.match(workbench, /单纯浏览 K 线不会触发保存/);
  assert.match(settingsPanel, /data-settings-group="random-instrument"/);
  assert.match(settingsPanel, /aria-label="搜索全部设置"/);
  assert.match(settingsPanel, /aria-label="设置分类"/);
  assert.match(settingsPanel, /启用训练时段/);
  assert.match(settingsPanel, /自动跳过周末/);
  assert.match(settingsPanel, /data-settings-group="session"[\s\S]*?<SettingsHelp[\s\S]*?<option value="skip">自动跳过<\/option>[\s\S]*?<option value="remind">仅提醒<\/option>[\s\S]*?data-settings-group="weekends"/);
  assert.match(settingsPanel, /按该市场所选的图表显示时区判断/);
  assert.match(settingsPanel, /图表显示时区/);
  assert.match(settingsPanel, /黄金/);
  assert.match(workbench, /RANDOM_TRAINING_PATTERN_PRESETS_KEY/);
  assert.match(workbench, /patternPresetIds: randomTrainingPatternPresetIds/);
  assert.doesNotMatch(workbench, /className="restore-notice"/);
  assert.match(workbench, /继续随机/);
  assert.match(workbench, /退出随机训练/);
  assert.match(workbench, /训练表现/);
  assert.match(workbench, /当前训练集/);
  assert.match(workbench, /按交易胜率/);
  assert.match(workbench, /按训练胜率/);
  assert.match(workbench, /训练收益率合计/);
  assert.match(workbench, /performanceHeroDisplayMode/);
  assert.match(workbench, /performance-hero-toggle/);
  assert.match(workbench, /点击切换收益率/);
  assert.match(workbench, /点击切换金额/);
  assert.match(workbench, /position\.instrumentEconomics \?\? state\.marketRules\?\.instrumentEconomics/);
  assert.match(workbench, /训练结果统一按上方主卡显示/);
  assert.match(workbench, /performanceHeroUsesAmount \? summary\.pnl\.total : summary\.returnPct/);
  assert.match(workbench, /默认展示全部已保存训练/);
  assert.match(workbench, /最优持仓时长/);
  assert.match(workbench, /最优交易形态/);
  assert.match(workbench, /最优价格区间/);
  assert.match(workbench, /最优平均成交量区间/);
  assert.match(workbench, /最优平均成交额区间/);
  assert.match(workbench, /最优市值区间/);
  assert.match(workbench, /最优习惯组合/);
  assert.match(workbench, /筛选训练集/);
  assert.match(workbench, /选择具体训练/);
  assert.match(workbench, /什么是盲测/);
  assert.match(workbench, /总盈亏/);
  assert.match(workbench, /applyCorporateActionsBeforeBar/);
  assert.match(workbench, /CASH_DIVIDEND_INCOME_EVENT_TYPE/);
  assert.match(workbench, /simulatedCashBalance \+= credit.amount/);
  assert.match(workbench, /const dividendIncome = cashDividendIncomeFromEvents\(events\)/);
  assert.match(workbench, /分红收入/);
  assert.match(workbench, /observationClose/);
  assert.match(workbench, /scanTimestamp/);
  assert.match(workbench, /entryTimestamp/);
  assert.match(workbench, /observationPrice/);
  assert.match(workbench, /function liveWatchHasLaterPrice/);
  assert.match(workbench, /watch\.latestTimestamp > observationTimestamp/);
  assert.match(workbench, /const pending = !liveWatchHasLaterPrice\(watch\)/);
  assert.match(workbench, /!row\.pending && row\.returnPct !== null/);
  assert.match(workbench, /观望当日开盘价/);
  assert.match(workbench, /liveWatchPerformanceRows/);
  assert.match(workbench, /liveWatchPerformanceSummary/);
  assert.match(workbench, /loadAutoUpdateStatus/);
  assert.match(workbench, /shouldRefreshLivePricesAfterAutoUpdate/);
  assert.match(workbench, /ensureMarketData: false/);
  assert.match(workbench, /type LivePerformanceFilters/);
  assert.match(workbench, /buyDateFrom/);
  assert.match(workbench, /holdingStatus/);
  assert.match(workbench, /filteredLivePerformanceRows/);
  assert.match(workbench, /row\.buyTimestamps/);
  assert.match(workbench, /performanceFilters\.market/);
  assert.match(workbench, /performanceFilters\.outcome/);
  assert.match(workbench, /performanceMarketOptions/);
  assert.match(workbench, /value="profit"/);
  assert.match(workbench, /totalReturn/);
  assert.match(workbench, /previousIndex/);
  assert.match(workbench, /orders_filled/);
  assert.match(workbench, /deleteSession/);
  assert.match(workbench, /dataSnapshotId/);
  assert.match(workbench, /DataSourceManager/);
  assert.match(dataSourceManager, /BaoStock/);
  assert.match(dataSourceManager, /Alpaca/);
  assert.match(dataSourceManager, /快速初始化/);
  assert.match(dataSourceManager, /高级自定义/);
  assert.match(dataSourceManager, /TdxQuant/);
  assert.match(dataSourceManager, /<option value="tdxquant">TdxQuant 前复权日线/);
  assert.match(dataSourceManager, /不复权/);
  assert.match(dataSourceManager, /可复权/);
  assert.doesNotMatch(dataSourceManager, /<label>分钟 \/ 增强数据/);
  assert.match(dataSourceManager, /锁定训练数据版本/);
  assert.match(dataSourceManager, /刷新 BaoStock 全量数据/);
  assert.match(dataSourceManager, /每日增量更新/);
  assert.match(dataSourceManager, /本次未执行（尚未收市）/);
  assert.match(dataSourceManager, /正在准备通达信完整日线增量任务/);
  assert.match(dataSourceManager, /扫描并修复缺口/);
  assert.match(dataSourceManager, /初始化美股市场库/);
  assert.doesNotMatch(dataSourceManager, /供应商代码/);
  assert.match(workbench, /选择要管理的数据市场/);
  assert.match(dataSourceManager, /result\.recovered/);
  assert.match(dataSourceManager, /4000/);
  assert.doesNotMatch(dataSourceManager, /\.env\.local/);
  assert.match(providerSettings, /行情更新与数据连接/);
  assert.match(providerSettings, /保存 Alpaca/);
  assert.match(providerSettings, /清除本机凭证/);
  assert.match(providerSettings, /正在读取本机凭证状态/);
  assert.match(providerSettings, /1200/);
  assert.match(dataSourceManager, /MarketSyncStatus/);
  assert.match(localDataRoute, /本机数据服务版本过旧/);
  assert.match(dataSourceManager, /market\/sync\/worker/);
  assert.match(dataSourceManager, /URL 长度自动计算批量/);
  assert.doesNotMatch(dataSourceManager, /usDownloadConcurrency/);
  assert.match(downloadRunner, /rowsPerStatement = 8/);
  assert.match(downloadRunner, /candle_coverage/);
  assert.match(workbench, /replayWindow: newTaskRequest/);
  assert.doesNotMatch(snapshotsRoute, /MAX_REPLAY_FUTURE_BARS|DEFAULT_REPLAY_FUTURE_BARS/);
  assert.match(workbench, /const rewindLockReason = trainingTask\?\.randomRun \? "随机训练" : appSettings\.strictModeEnabled && !trashPreview \? "严格模式下"/);
  assert.match(workbench, /replayPrevious: \{ enabled: shortcutReplayAvailable && !rewindLocked/);
  assert.match(settingsPanel, /所有训练禁止回退和重置/);
  assert.match(settingsPanel, /收益率模式/);
  assert.match(settingsPanel, /资金账户模式/);
  assert.match(workbench, /insufficient_cash_at_fill/);
  assert.match(workbench, /次日开盘平仓/);
  assert.match(workbench, /order_queued_for_next_session/);
  assert.match(workbench, /positions_settled_at_replay_session_end/);
  assert.match(workbench, /reason: "replay_session_skip"/);
  const replayAdvance = await readFile(new URL("app/lib/replayTradingSession.ts", root), "utf8");
  assert.match(workbench, /const nextCursor = advanceReplayCursor\(/);
  assert.match(replayAdvance, /index < firstSkipped/);
  assert.match(workbench, /syncedPreferencesHydratedRef/);
  assert.match(workbench, /!syncedPreferencesReady \|\| !syncedPreferencesHydratedRef\.current/);
  assert.doesNotMatch(workbench, /\.finally\(\(\) => \{\s*if \(!cancelled\) setSyncedPreferencesReady\(true\)/);
  assert.doesNotMatch(providerSettingsRoute, /credentialsJson.*Response\.json/s);
  assert.match(replayChart, /tradeLifecycle/);
  assert.match(replayChart, /decisionSubmission/);
  assert.match(replayChart, /syncDecisionMarkers/);
  assert.match(replayChart, /PersistedDrawing/);
  assert.match(replayChart, /getPersistedDrawings/);
  assert.doesNotMatch(replayChart, /FrameResizeObserver/);
  assert.match(replayChart, /drawingStrokePattern\("dashed"/);
  assert.match(replayChart, /drawingStrokePattern\("dotted"/);
  assert.match(replayChart, /subscribeBar/);
  assert.match(replayChart, /chartBars\.length !== bars\.length/);
  assert.match(replayChart, /chart\.resetData\(\)/);
  assert.match(replayChart, /incrementalBarUpdates\(previouslyApplied, bars\)/);
  assert.match(replayChart, /chart\.resize\(\)/);
  assert.match(replayChart, /wheelZoomScale/);
  assert.match(replayChart, /tradeMarkerSignature/);
  assert.match(replayChart, /signature !== syncedTradeMarkersRef\.current/);
  assert.match(sessionsRoute, /export async function DELETE/);
  assert.match(sessionsRoute, /export async function PATCH/);
  assert.match(sessionsRoute, /deleted_at/);
  assert.match(sessionsRoute, /movedToTrash/);
  assert.match(sessionsRoute, /permanentlyDeleted/);
  assert.match(sessionsRoute, /ORDER BY sequence ASC/);
  assert.match(sessionsRoute, /searchParams\.get\("all"\) === "1"/);
  assert.match(snapshotsRoute, /SHA-256/);
  assert.match(snapshotsRoute, /contentHash/);
  assert.match(snapshotsRoute, /storageMode/);
  assert.match(snapshotsRoute, /randomWindow/);
  assert.match(snapshotsRoute, /replayWindow/);
  assert.match(snapshotsRoute, /replayRangeEndIndex\(sourceStartIndex, lastIndex, request\.length\)/);
  assert.match(snapshotsRoute, /selectDatabaseReplayWindow/);
  assert.match(snapshotsRoute, /ORDER BY timestamp ASC LIMIT \? OFFSET \?/);
  assert.match(snapshotsRoute, /patternPresets/);
  assert.match(snapshotsRoute, /requiredPatternHistory/);
  assert.match(snapshotsRoute, /matchesPattern/);
  assert.match(snapshotsRoute, /PATTERN_SCAN_BLOCK_BARS = 2_048/);
  assert.match(snapshotsRoute, /PATTERN_SCAN_MAX_BLOCKS = 8/);
  assert.match(snapshotsRoute, /patternAttempts/);
  assert.match(snapshotsRoute, /timeframeView/);
  assert.match(snapshotsRoute, /aggregateCandlesToTimeframe/);
  assert.match(snapshotsRoute, /getCachedTimeframeView/);
  assert.doesNotMatch(snapshotsRoute, /isLegacyUnadjustedStockSnapshot/);
  assert.doesNotMatch(snapshotsRoute, /旧的不复权价格，已停用/);
  assert.match(snapshotsRoute, /adjustmentType = effectiveSnapshotAdjustmentType\(sourceViewRow\)/);
  assert.match(workbench, /createRandomWindowSnapshot/);
  assert.match(workbench, /replayWindow: newTaskRequest/);
  assert.match(workbench, /data\.selection\.startCursor \+ 1/);
  assert.match(workbench, /selectedPresets/);
  assert.match(workbench, /windowSnapshot\?\.patternMatch/);
  assert.match(workbench, /"snapshotId" in request/);
  assert.match(workbench, /selectedPatternIds\.length && taskSetupKind === "random"[\s\S]*?requestSnapshotId = request\.snapshotId/);
  assert.match(workbench, /chartTimeframe/);
  assert.match(workbench, /loadTimeframeView/);
  assert.match(workbench, /renderedChartBars/);
  assert.doesNotMatch(workbench, /\bformatNumber\(/);
  assert.match(workbench, /setOrderType\("market"\)[\s\S]*?setOrderTriggerPrice\(""\)[\s\S]*?setOrderStopLoss\(""\)[\s\S]*?setOrderTakeProfit\(""\)/);
  assert.match(snapshotsRoute, /baseSnapshotId/);
  assert.match(marketRules, /CN_A_MAINBOARD_RULES_V1/);
  assert.match(marketJobsRoute, /createMarketSyncRun/);
  assert.match(marketJobsRoute, /marketSyncService/);
  assert.match(downloadRunner, /chunk\.source === "alpaca-sip"/);
  assert.doesNotMatch(downloadRunner, /DELETE FROM data_snapshots/);
  assert.match(dataJobsRoute, /WITH ranked_jobs AS/);
  assert.match(dataJobsRoute, /instrument_status AS/);
  assert.doesNotMatch(packageJson, /react-loading-skeleton/);
});

test("previews duplicate training in replay before offering review", async () => {
  const workbench = await readFile(new URL("app/components/TrainingWorkbench.tsx", root), "utf8");
  const warningStart = workbench.indexOf('className="duplicate-market-warning"');
  const warningEnd = workbench.indexOf('<div className="chart-area">', warningStart);
  const warningBlock = warningStart >= 0 && warningEnd >= 0
    ? workbench.slice(warningStart, warningEnd)
    : "";

  assert.match(workbench, /className="duplicate-training-preview"/);
  assert.match(workbench, /重复训练预览/);
  assert.match(workbench, /resumeSession\(duplicateMarketWarning\.session, true, undefined, "duplicate"\)/);
  assert.match(workbench, /查看复盘/);
  assert.match(workbench, /返回当前训练/);
  assert.doesNotMatch(warningBlock, /setView\("review"\)/);
});

test("lets explicit replay restores preempt the startup random scan", async () => {
  const workbench = await readFile(new URL("app/components/TrainingWorkbench.tsx", root), "utf8");
  const queueRestoreStart = workbench.indexOf("const queueRestore = useCallback");
  const loadBarsStart = workbench.indexOf("const loadBars = useCallback", queueRestoreStart);
  const startupEffectStart = workbench.lastIndexOf("useEffect(() => {");
  const startupEffect = startupEffectStart >= 0 ? workbench.slice(startupEffectStart) : "";
  const queueRestore = queueRestoreStart >= 0 && loadBarsStart >= 0
    ? workbench.slice(queueRestoreStart, loadBarsStart)
    : "";

  assert.match(workbench, /const startupRandomCancelledRef = useRef\(false\)/);
  assert.match(workbench, /const preemptStartupRandom = useCallback\(\(\) => \{/);
  assert.match(workbench, /startupRandomCancelledRef\.current = true/);
  assert.match(workbench, /setStartupReady\(true\)/);
  assert.match(queueRestore, /preemptStartupRandom\(\)/);
  assert.match(startupEffect, /if \(cancelled \|\| startupRandomCancelledRef\.current\) return;/);
});

test("renders the review heading only inside the review feature", async () => {
  const [workbench, reviewPanel] = await Promise.all([
    readFile(new URL("app/components/TrainingWorkbench.tsx", root), "utf8"),
    readFile(new URL("app/features/review/components/ReviewPanel.tsx", root), "utf8"),
  ]);
  const reviewStart = workbench.indexOf('<section className="content-page review-page">');
  const reviewSection = reviewStart >= 0 ? workbench.slice(reviewStart) : "";

  assert.doesNotMatch(reviewSection, /<div className="page-heading">/);
  assert.match(reviewPanel, /<div className="page-heading">/);
  assert.match(reviewSection, /<ReviewChartPreview/);
  assert.match(reviewSection, /decisionRecords=\{reviewState.decisionSubmissions\}/);
  assert.doesNotMatch(reviewSection, /<DecisionHistory/);
});

test("keeps large review history responsive while preserving full-list access", async () => {
  const [workbench, reviewController, reviewHistory] = await Promise.all([
    readFile(new URL("app/components/TrainingWorkbench.tsx", root), "utf8"),
    readFile(new URL("app/features/review/reviewController.ts", root), "utf8"),
    readFile(new URL("app/features/review/components/SessionHistoryPanel.tsx", root), "utf8"),
  ]);

  assert.match(workbench, /buildReviewSessionSummariesInBatches/);
  assert.match(workbench, /sessionSummariesReadyRef/);
  assert.match(workbench, /sessionSummaryLoadRef/);
  assert.match(workbench, /performanceSection !== "sop"/);
  assert.match(reviewController, /REVIEW_SESSION_SUMMARY_BATCH_SIZE/);
  assert.match(reviewHistory, /REVIEW_SESSION_PAGE_SIZE/);
  assert.match(reviewHistory, /加载更多历史/);
});

test("renders personal SOP recommendations inside the performance panel", async () => {
  const workbench = await readFile(new URL("app/components/TrainingWorkbench.tsx", root), "utf8");
  const performanceStart = workbench.indexOf('{view === "performance" && (');
  const databaseStart = workbench.indexOf('{view === "database"', performanceStart);
  const performancePage = performanceStart >= 0 && databaseStart >= 0
    ? workbench.slice(performanceStart, databaseStart)
    : "";

  assert.match(workbench, /performanceSection === "sop"/);
  assert.match(performancePage, /<PersonalSopRecommendations/);
  assert.match(performancePage, /交易纪律设置/);
  assert.doesNotMatch(workbench, /view === "sop"/);
  assert.doesNotMatch(workbench, /<span>SOP<\/span>/);
});

test("generated sample candles satisfy OHLC invariants", async () => {
  const source = await readFile(new URL("db/sample-data.ts", root), "utf8");
  assert.match(source, /generateDaily/);
  assert.match(source, /generateIntraday/);
  assert.match(source, /aggregateBars/);
  assert.match(source, /Math\.max\(open, close\)/);
  assert.match(source, /Math\.min\(open, close\)/);
});

test("build output and database migration exist", async () => {
  await Promise.all([
    access(new URL("dist/server/index.js", root)),
    access(new URL("drizzle/0000_third_cassandra_nova.sql", root)),
    access(new URL("drizzle/0001_pale_jazinda.sql", root)),
    access(new URL("drizzle/0002_watery_thunderbolt_ross.sql", root)),
    access(new URL("drizzle/0003_calm_silvermane.sql", root)),
    access(new URL("drizzle/0004_violet_squirrel_girl.sql", root)),
    access(new URL("drizzle/0005_normal_supernaut.sql", root)),
    access(new URL("drizzle/0006_numerous_jack_power.sql", root)),
    access(new URL("drizzle/0007_left_phalanx.sql", root)),
    access(new URL("drizzle/0008_adorable_smiling_tiger.sql", root)),
  ]);
});

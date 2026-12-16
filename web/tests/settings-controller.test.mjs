import assert from "node:assert/strict";
import test from "node:test";

import {
  chartDisplayTimeZone,
  defaultAppSettings,
  normalizeSettings,
  liveAccountRuntimeDefaultsForMarket,
} from "../app/features/settings/settingsContracts.ts";
import {
  prepareSettingsSave,
  persistSettingsSave,
} from "../app/features/settings/settingsController.ts";

test("preserves an enabled decimal order ratio and rejects invalid ratios before saving", async () => {
  assert.deepEqual(normalizeSettings({}).riskRewardDiscipline, { enabled: false, ratio: 2 });
  for (const ratio of [0, -1, Infinity, NaN]) {
    const result = await persistSettingsSave({ riskRewardDiscipline: { enabled: true, ratio } }, {
      write: () => assert.fail("invalid ratio reached persistence"),
    });
    assert.equal(result.ok, false);
  }
  const riskRewardDiscipline = { enabled: true, ratio: 1.75 };
  let saved;
  const result = await persistSettingsSave({ riskRewardDiscipline }, { write: settings => { saved = JSON.stringify(settings); } });
  assert.equal(result.ok, true);
  assert.deepEqual(normalizeSettings(JSON.parse(saved)).riskRewardDiscipline, riskRewardDiscipline);
  assert.equal(normalizeSettings(JSON.parse(saved)).strictModeEnabled, false);
});

test("normalizes legacy and per-market order quantity settings", () => {
  const settings = normalizeSettings({
    ...defaultAppSettings,
    defaultOrderQty: 250,
    defaultOrderQtyByMarket: undefined,
    defaultTimeframe: "invalid",
    riskPercent: 999,
  });

  assert.equal(settings.defaultOrderQty, 250);
  assert.deepEqual(settings.defaultOrderQtyByMarket, { CN: 250, US: 250, FX: 250, GOLD: 250 });
  assert.equal(settings.defaultTimeframe, "1d");
  assert.equal(settings.riskPercent, 100);
});

test("keeps existing market chart times and normalizes each display time zone independently", () => {
  const legacy = normalizeSettings({});
  assert.deepEqual(legacy.chartTimeZones, { CN: "market", US: "market", FX: "market", GOLD: "market" });
  assert.equal(chartDisplayTimeZone(legacy, "GOLD", "XAUUSD.GOLD", "America/New_York"), "America/New_York");

  const settings = normalizeSettings({
    chartTimeZones: { CN: "invalid", US: "UTC", FX: "Europe/London", GOLD: "Asia/Shanghai" },
  });
  assert.deepEqual(settings.chartTimeZones, {
    CN: "market", US: "UTC", FX: "Europe/London", GOLD: "Asia/Shanghai",
  });
  assert.equal(chartDisplayTimeZone(settings, "GOLD", "XAUUSD.GOLD", "America/New_York"), "Asia/Shanghai");
  assert.equal(chartDisplayTimeZone(settings, "FX", "EURUSD.FX", "America/New_York"), "Europe/London");
  assert.equal(chartDisplayTimeZone(settings, "US", "AAPL", "America/New_York"), "UTC");
  assert.equal(chartDisplayTimeZone(settings, "CN", "600519.SH", "Asia/Shanghai"), "Asia/Shanghai");
});

test("migrates the legacy account setting into independent training and live defaults", () => {
  const settings = normalizeSettings({
    tradingMode: "capital",
    initialCapital: 250000,
  });

  assert.deepEqual(settings.trainingAccount, {
    tradingMode: "capital",
    initialCapital: 250000,
    riskCapital: 250000,
  });
  assert.deepEqual(settings.liveAccount, {
    tradingMode: "capital",
    initialCapitalByMarket: { CN: 250000, US: 250000, FX: 250000, GOLD: 250000 },
    riskCapitalByMarket: { CN: 250000, US: 250000, FX: 250000, GOLD: 250000 },
  });
  assert.equal(settings.tradingMode, "capital");
  assert.equal(settings.initialCapital, 250000);
});

test("normalizes account groups independently when one group is damaged", () => {
  const settings = normalizeSettings({
    ...defaultAppSettings,
    trainingAccount: { tradingMode: "broken", initialCapital: "bad", riskCapital: null },
    liveAccount: {
      tradingMode: "capital",
      initialCapitalByMarket: { CN: 300000, US: "bad" },
      riskCapitalByMarket: { CN: 400000, US: 500000 },
    },
  });

  assert.deepEqual(settings.trainingAccount, defaultAppSettings.trainingAccount);
  assert.equal(settings.liveAccount.tradingMode, "capital");
  assert.equal(settings.liveAccount.initialCapitalByMarket.CN, 300000);
  assert.equal(settings.liveAccount.initialCapitalByMarket.US, 100000);
  assert.deepEqual(settings.liveAccount.riskCapitalByMarket, { CN: 400000, US: 500000, FX: 100000, GOLD: 100000 });
});

test("rejects an incomplete random date range before persistence", () => {
  const result = prepareSettingsSave({
    ...defaultAppSettings,
    randomDateMode: "range",
    randomStartDate: "2025-01-01",
    randomEndDate: "",
  });

  assert.deepEqual(result, { ok: false, error: "随机时间段需要填写开始和结束日期。" });
});

test("rejects a random date range whose end precedes its start", () => {
  const result = prepareSettingsSave({
    ...defaultAppSettings,
    randomDateMode: "range",
    randomStartDate: "2025-02-01",
    randomEndDate: "2025-01-01",
  });

  assert.deepEqual(result, { ok: false, error: "随机时间段的结束日期不能早于开始日期。" });
});

test("persists only validated normalized settings", async () => {
  const writes = [];
  const result = await persistSettingsSave({
    ...defaultAppSettings,
    riskPercent: 0,
    randomDateMode: "all",
  }, {
    write: (settings) => writes.push(settings),
  });

  assert.equal(result.ok, true);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].riskPercent, 1);
  assert.equal(writes[0], result.settings);
});

test("does not call the persistence adapter after validation fails", async () => {
  let writes = 0;
  const result = await persistSettingsSave({
    ...defaultAppSettings,
    randomDateMode: "range",
  }, {
    write: () => { writes += 1; },
  });

  assert.equal(result.ok, false);
  assert.equal(writes, 0);
});

test("validates trading hours before saving while allowing overnight sessions", () => {
  for (const [startTime, endTime] of [["", "18:00"], ["25:00", "18:00"], ["07:00", "07:00"]]) {
    assert.equal(prepareSettingsSave({
      replayTradingSession: { enabled: true, startTime, endTime, skipWeekends: false },
    }).ok, false);
  }
  const session = { enabled: true, startTime: "22:00", endTime: "07:00", skipWeekends: true };
  const result = prepareSettingsSave({ replayTradingSession: session });
  assert.equal(result.ok, true);
  assert.deepEqual(result.settings.replayTradingSession, session);
  assert.equal(normalizeSettings({}).replayTradingSession.enabled, false);
});

test("waits for durable persistence before reporting settings saved", async () => {
  let releaseWrite = () => undefined;
  const pendingWrite = new Promise((resolve) => {
    releaseWrite = resolve;
  });
  let settled = false;

  const resultPromise = Promise.resolve(persistSettingsSave(defaultAppSettings, {
    write: () => pendingWrite,
  })).then((result) => {
    settled = true;
    return result;
  });

  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(settled, false);

  releaseWrite();
  const result = await resultPromise;
  assert.equal(result.ok, true);
});

test("reports a durable persistence rejection instead of a successful save", async () => {
  const rejectedWrite = Promise.reject(new Error("database unavailable"));
  void rejectedWrite.catch(() => undefined);

  const result = await persistSettingsSave(defaultAppSettings, {
    write: () => rejectedWrite,
  });

  assert.deepEqual(result, { ok: false, error: "设置未能永久保存，请重试。" });
});

test("keeps strict mode, planning fields and personal SOP switches independent", () => {
  const settings = normalizeSettings({
    ...defaultAppSettings,
    strictModeEnabled: true,
    requirePretradePlan: false,
    requiredPretradeFields: ["marketState", "invalid", "stop"],
    sopCheckEnabled: false,
    personalSopCheckEnabled: true,
    personalSopAutoCloseEnabled: true,
  });

  assert.equal(settings.strictModeEnabled, true);
  assert.equal(settings.requirePretradePlan, false);
  assert.deepEqual(settings.requiredPretradeFields, ["marketState", "stop"]);
  assert.equal(settings.sopCheckEnabled, false);
  assert.equal(settings.personalSopCheckEnabled, true);
  assert.equal(settings.personalSopAutoCloseEnabled, true);
});

test("drops an active personal SOP that has not reached the 15-trade evidence line", () => {
  const settings = normalizeSettings({
    ...defaultAppSettings,
    activePersonalSopRule: {
      id: "weak-rule",
      version: "v1",
      title: "不够样本",
      scope: { market: "US", timeframe: "1d" },
      conditions: { patterns: [], reasons: [], plan: {} },
      management: { holdingBarsMin: 1, holdingBarsMax: 3 },
      stats: { samples: 14, winningTrades: 8, losingTrades: 6, flatTrades: 0, winRate: 57, averageResult: 1, totalResult: 14, profitFactor: 1.2 },
      managedDimensions: [],
      generatedAt: "2026-08-21T00:00:00.000Z",
    },
  });

  assert.equal(settings.activePersonalSopRule, null);
});

test("MT4 stays hidden unless the saved setting explicitly enables it", () => {
  assert.equal(defaultAppSettings.mt4Enabled, false);
  for (const mt4Enabled of [undefined, null, false, 0, 1, "true", "false"]) assert.equal(normalizeSettings({ mt4Enabled }).mt4Enabled, false);
  assert.equal(normalizeSettings({ mt4Enabled: true }).mt4Enabled, true);
});
test("MT4 visibility survives normalized save and reload, independently of trading settings", async () => {
  let stored;
  for (const enabled of [true, false]) {
    const result = await persistSettingsSave({ ...defaultAppSettings, mt4Enabled: enabled }, { write: value => { stored = JSON.stringify(value); } });
    assert.equal(result.ok, true);
    const reloaded = normalizeSettings(JSON.parse(stored));
    assert.equal(reloaded.mt4Enabled, enabled);
    assert.deepEqual(reloaded.trainingAccount, defaultAppSettings.trainingAccount);
    assert.deepEqual(reloaded.executionProfile, defaultAppSettings.executionProfile);
  }
});

test("persists MT4 chart windows independently and keeps old settings live", async () => {
  assert.equal(normalizeSettings({}).mt4ChartMotion.enabled, false);
  let saved;
  const motion = { enabled: false, startSeconds: 12, endSeconds: 18, soundEnabled: true, autoReturn: true };
  const result = await persistSettingsSave({ ...defaultAppSettings, mt4Enabled: true, mt4ChartMotion: motion }, { write: value => { saved = JSON.stringify(value); } });
  assert.equal(result.ok, true);
  assert.deepEqual(normalizeSettings(JSON.parse(saved)).mt4ChartMotion, motion);
  assert.deepEqual(normalizeSettings({ mt4ChartMotion: { enabled: true, startSeconds: 'bad', endSeconds: 18 } }).mt4ChartMotion, { enabled: true, startSeconds: 10, endSeconds: 18, soundEnabled: false, autoReturn: false });
});

test("invalid active MT4 windows do not reach persistence", async () => {
  for (const seconds of [0, -1, 2.5, Infinity, NaN, 86401]) {
    let writes = 0;
    for (const enabled of [true, false]) {
      const result = await persistSettingsSave({ ...defaultAppSettings, mt4Enabled: true, mt4ChartMotion: { enabled, autoReturn: !enabled, startSeconds: seconds, endSeconds: 10 } }, { write: () => { writes++; } });
      assert.equal(result.ok, false);
    }
    assert.equal(writes, 0);
  }
});

test("FX and gold live defaults always use their own margin capital", () => {
  const settings = normalizeSettings({ liveAccount: { tradingMode: "return", initialCapitalByMarket: { FX: 20000, GOLD: 30000 } } });
  assert.deepEqual(liveAccountRuntimeDefaultsForMarket(settings, "FX"), { market: "FX", tradingMode: "capital", initialCapital: 20000 });
  assert.deepEqual(liveAccountRuntimeDefaultsForMarket(settings, "GOLD"), { market: "GOLD", tradingMode: "capital", initialCapital: 30000 });
  assert.equal(liveAccountRuntimeDefaultsForMarket(settings, "US").tradingMode, "return");
});

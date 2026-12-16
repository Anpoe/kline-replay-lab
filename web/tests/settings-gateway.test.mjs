import assert from "node:assert/strict";
import test from "node:test";

import {
  createPreferencesGateway,
  createSettingsStorageGateway,
  settingsStorageKeys,
} from "../app/features/settings/settingsGateway.ts";
import { defaultAppSettings } from "../app/features/settings/settingsContracts.ts";
import { defaultMacdSettings, defaultMovingAverageSettings } from "../app/lib/chartIndicators.ts";
import { defaultPatternPresets } from "../app/lib/patternFilters.ts";

function createMemoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    values,
    getItem(key) {
      return values.has(key) ? values.get(key) : null;
    },
    setItem(key, value) {
      values.set(key, String(value));
    },
    removeItem(key) {
      values.delete(key);
    },
  };
}

function createDeferred() {
  let resolve = () => undefined;
  const promise = new Promise((next) => {
    resolve = next;
  });
  return { promise, resolve };
}

test("loads and normalizes legacy settings without changing the storage key", () => {
  const storage = createMemoryStorage({
    [settingsStorageKeys.appSettings]: JSON.stringify({
      defaultOrderQty: 250,
      defaultTimeframe: "invalid",
      riskPercent: 999,
    }),
  });
  const gateway = createSettingsStorageGateway(storage);

  const result = gateway.loadAppSettings();

  assert.equal(result.settings.defaultOrderQty, 250);
  assert.equal(result.settings.defaultTimeframe, defaultAppSettings.defaultTimeframe);
  assert.equal(result.settings.riskPercent, 100);
  assert.deepEqual(result.settings.trainingAccount, defaultAppSettings.trainingAccount);
  assert.deepEqual(result.settings.liveAccount, defaultAppSettings.liveAccount);
  assert.deepEqual(result.settings.chartTimeZones, defaultAppSettings.chartTimeZones);
  assert.deepEqual(JSON.parse(storage.getItem(settingsStorageKeys.appSettings)), result.settings);
  assert.equal(storage.values.has(settingsStorageKeys.appSettings), true);
  assert.equal(result.recoveredFromCorruption, false);
});

test("saves separate chart display time zones for each market", () => {
  const storage = createMemoryStorage();
  const gateway = createSettingsStorageGateway(storage);
  gateway.saveAppSettings({
    ...defaultAppSettings,
    chartTimeZones: { CN: "market", US: "UTC", FX: "Europe/London", GOLD: "Asia/Shanghai" },
  });
  assert.deepEqual(gateway.loadAppSettings().settings.chartTimeZones, {
    CN: "market", US: "UTC", FX: "Europe/London", GOLD: "Asia/Shanghai",
  });
});

test("removes malformed settings and returns defaults", () => {
  const storage = createMemoryStorage({
    [settingsStorageKeys.appSettings]: "{not-json",
  });
  const gateway = createSettingsStorageGateway(storage);

  const result = gateway.loadAppSettings();

  assert.deepEqual(result.settings, defaultAppSettings);
  assert.equal(result.recoveredFromCorruption, true);
  assert.equal(storage.getItem(settingsStorageKeys.appSettings), null);
});

test("loads pattern, reason-tag, and indicator preferences with legacy fallbacks", () => {
  const storage = createMemoryStorage({
    [settingsStorageKeys.patternPresets]: JSON.stringify(defaultPatternPresets),
    [settingsStorageKeys.quickRandomPattern]: defaultPatternPresets[0].id,
    [settingsStorageKeys.randomTrainingPatternPresets]: JSON.stringify([defaultPatternPresets[0].id, "missing"]),
    [settingsStorageKeys.quickRandomMode]: "blind",
    [settingsStorageKeys.reasonTags]: JSON.stringify(["顺势", "自定义理由"]),
    [settingsStorageKeys.customReasonTags]: JSON.stringify(["自定义理由"]),
    [settingsStorageKeys.movingAverageSettings]: JSON.stringify(defaultMovingAverageSettings),
  });
  const gateway = createSettingsStorageGateway(storage);

  const patterns = gateway.loadPatternPreferences();
  const reasons = gateway.loadReasonTagPreferences();
  const indicators = gateway.loadMovingAverageSettings();

  assert.equal(patterns.quickRandomMode, "blind");
  assert.deepEqual(patterns.randomTrainingPatternPresetIds, [defaultPatternPresets[0].id]);
  assert.deepEqual(reasons.customReasonTags, ["自定义理由"]);
  assert.deepEqual(indicators, defaultMovingAverageSettings);
  assert.deepEqual(gateway.loadMacdSettings(), defaultMacdSettings);
});

test("saves and restores MACD settings independently of moving averages", () => {
  const storage = createMemoryStorage();
  const gateway = createSettingsStorageGateway(storage);
  gateway.saveMacdSettings({ enabled: true, periods: [8, 21, 5] });
  assert.deepEqual(gateway.loadMacdSettings(), { enabled: true, periods: [8, 21, 5] });
  assert.equal(storage.getItem(settingsStorageKeys.movingAverageSettings), null);
});

test("restores ATR settings after reopening and recovers a damaged ATR preference", () => {
  const storage = createMemoryStorage();
  createSettingsStorageGateway(storage).saveAtrSettings({ enabled: true, period: 21 });
  const reopened = createSettingsStorageGateway(storage);
  assert.deepEqual(reopened.loadAtrSettings(), { enabled: true, period: 21 });
  storage.setItem(settingsStorageKeys.atrSettings, "{");
  assert.deepEqual(reopened.loadAtrSettings(), { enabled: false, period: 14 });
  assert.equal(storage.getItem(settingsStorageKeys.atrSettings), null);
});

test("keeps a local hidden-pattern shadow across legacy and synced preference reads", () => {
  const hiddenId = defaultPatternPresets[0].id;
  const storage = createMemoryStorage({
    [settingsStorageKeys.hiddenPatternPresetIds]: JSON.stringify([hiddenId, hiddenId, "missing"]),
  });
  const gateway = createSettingsStorageGateway(storage);

  assert.deepEqual(gateway.loadHiddenPatternPresetIds(), [hiddenId]);
  assert.equal(gateway.loadPatternPreferences().patternPresets.find((preset) => preset.id === hiddenId)?.enabled, false);

  gateway.saveHiddenPatternPresetIds([hiddenId, "missing", hiddenId]);
  assert.deepEqual(JSON.parse(storage.getItem(settingsStorageKeys.hiddenPatternPresetIds)), [hiddenId]);
  gateway.saveHiddenPatternPresetIds([], { allowRestore: true });
  assert.equal(storage.getItem(settingsStorageKeys.hiddenPatternPresetIds), null);
});

test("a stale window cannot clear another window's local hidden choices", () => {
  const storage = createMemoryStorage();
  const first = createSettingsStorageGateway(storage);
  const second = createSettingsStorageGateway(storage);
  const ids = defaultPatternPresets.slice(0, 2).map((preset) => preset.id);
  first.saveHiddenPatternPresetIds([ids[0]]);
  second.saveHiddenPatternPresetIds([ids[1]]);
  first.saveHiddenPatternPresetIds([]);
  assert.deepEqual(first.loadHiddenPatternPresetIds().sort(), ids.sort());
  second.saveHiddenPatternPresetIds([ids[1]], { allowRestore: true });
  assert.deepEqual(first.loadHiddenPatternPresetIds(), [ids[1]]);
});

test("cleans a malformed hidden-pattern shadow without clearing other preferences", () => {
  const storage = createMemoryStorage({
    [settingsStorageKeys.patternPresets]: JSON.stringify(defaultPatternPresets),
    [settingsStorageKeys.hiddenPatternPresetIds]: "{not-json",
  });
  const gateway = createSettingsStorageGateway(storage);

  assert.deepEqual(gateway.loadHiddenPatternPresetIds(), []);
  assert.equal(storage.getItem(settingsStorageKeys.hiddenPatternPresetIds), null);
  assert.notEqual(storage.getItem(settingsStorageKeys.patternPresets), null);
});

test("clears the legacy custom-preset and reason-tag copies after migration", () => {
  const storage = createMemoryStorage({
    [settingsStorageKeys.patternPresets]: JSON.stringify(defaultPatternPresets),
    [settingsStorageKeys.quickRandomPattern]: defaultPatternPresets[0].id,
    [settingsStorageKeys.randomTrainingPatternPresets]: JSON.stringify([defaultPatternPresets[0].id]),
    [settingsStorageKeys.quickRandomMode]: "blind",
    [settingsStorageKeys.reasonTags]: JSON.stringify(["顺势"]),
    [settingsStorageKeys.customReasonTags]: JSON.stringify([]),
  });
  const gateway = createSettingsStorageGateway(storage);

  gateway.removeLegacyCustomPatternPresets();
  gateway.removeLegacyReasonTagPreferences();

  for (const key of [
    settingsStorageKeys.patternPresets,
    settingsStorageKeys.reasonTags,
    settingsStorageKeys.customReasonTags,
  ]) {
    assert.equal(storage.getItem(key), null);
  }
  assert.equal(storage.getItem(settingsStorageKeys.quickRandomPattern), defaultPatternPresets[0].id);
  assert.equal(storage.getItem(settingsStorageKeys.quickRandomMode), "blind");
});

test("does not keep hidden built-ins in quick or random pattern selections", () => {
  const hiddenId = defaultPatternPresets[0].id;
  const storage = createMemoryStorage({
    [settingsStorageKeys.patternPresets]: JSON.stringify(defaultPatternPresets.map((preset) => (
      preset.id === hiddenId ? { ...preset, enabled: false } : preset
    ))),
    [settingsStorageKeys.quickRandomPattern]: hiddenId,
    [settingsStorageKeys.randomTrainingPatternPresets]: JSON.stringify([hiddenId, defaultPatternPresets[1].id]),
  });
  const gateway = createSettingsStorageGateway(storage);

  const patterns = gateway.loadPatternPreferences();

  assert.equal(patterns.patternPresets.find((preset) => preset.id === hiddenId)?.enabled, false);
  assert.equal(patterns.quickRandomPatternPresetId, "");
  assert.deepEqual(patterns.randomTrainingPatternPresetIds, [defaultPatternPresets[1].id]);
});

test("cleans all related pattern keys when one pattern preference is malformed", () => {
  const storage = createMemoryStorage({
    [settingsStorageKeys.patternPresets]: "{not-json",
    [settingsStorageKeys.quickRandomPattern]: "stale",
    [settingsStorageKeys.randomTrainingPatternPresets]: JSON.stringify(["stale"]),
    [settingsStorageKeys.quickRandomMode]: "blind",
  });
  const gateway = createSettingsStorageGateway(storage);

  const result = gateway.loadPatternPreferences();

  assert.deepEqual(result.patternPresets, defaultPatternPresets);
  assert.equal(result.quickRandomMode, "free");
  assert.deepEqual(result.randomTrainingPatternPresetIds, []);
  assert.equal(storage.getItem(settingsStorageKeys.patternPresets), null);
  assert.equal(storage.getItem(settingsStorageKeys.quickRandomPattern), null);
  assert.equal(storage.getItem(settingsStorageKeys.randomTrainingPatternPresets), null);
  assert.equal(storage.getItem(settingsStorageKeys.quickRandomMode), null);
});

test("preferences gateway preserves the existing API contract and normalizes errors", async () => {
  const requests = [];
  const gateway = createPreferencesGateway(async (input, init) => {
    requests.push({ input, init });
    return {
      ok: true,
      async json() {
        return { preferences: { version: 1, appSettings: defaultAppSettings } };
      },
    };
  });

  const loaded = await gateway.load();
  await gateway.save({ version: 1, appSettings: defaultAppSettings });

  assert.deepEqual(loaded, { version: 1, appSettings: defaultAppSettings });
  assert.equal(requests[0].input, "/api/preferences");
  assert.deepEqual(requests[0].init, { cache: "no-store" });
  assert.equal(requests[1].init.method, "PUT");
  assert.equal(requests[1].init.headers["Content-Type"], "application/json");
  assert.deepEqual(JSON.parse(requests[1].init.body), { version: 1, appSettings: defaultAppSettings });
});

test("preferences gateway exposes a stable error for non-OK responses", async () => {
  const gateway = createPreferencesGateway(async () => ({
    ok: false,
    async json() {
      return { error: "server unavailable" };
    },
  }));

  await assert.rejects(() => gateway.load(), { message: "读取同步设置失败" });
  await assert.rejects(() => gateway.save({ version: 1 }), { message: "保存同步设置失败" });
});

test("restores chosen trading hours after saving and recreating the settings gateway", () => {
  const storage = createMemoryStorage();
  const session = { enabled: true, startTime: "07:00", endTime: "18:00", skipWeekends: true };
  for (const preference of [{ ...session, remindOutsideHours: true }, session]) {
    createSettingsStorageGateway(storage).saveAppSettings({ ...defaultAppSettings, replayTradingSession: preference });
    assert.deepEqual(createSettingsStorageGateway(storage).loadAppSettings().settings.replayTradingSession, preference);
  }
});

test("serializes preference saves so a slower old write cannot overwrite the latest settings", async () => {
  const firstWriteStarted = createDeferred();
  const releaseFirstWrite = createDeferred();
  const persistedTimeframes = [];
  let putCount = 0;
  const gateway = createPreferencesGateway(async (_input, init) => {
    if (init?.method === "PUT") {
      putCount += 1;
      const preferences = JSON.parse(init.body);
      if (putCount === 1) {
        firstWriteStarted.resolve();
        await releaseFirstWrite.promise;
      }
      persistedTimeframes.push(preferences.appSettings.defaultTimeframe);
    }
    return {
      ok: true,
      async json() {
        return { saved: true };
      },
    };
  });

  const oldSave = gateway.save({
    version: 1,
    appSettings: { ...defaultAppSettings, defaultTimeframe: "1m" },
  });
  await firstWriteStarted.promise;
  const latestSave = gateway.save({
    version: 1,
    appSettings: { ...defaultAppSettings, defaultTimeframe: "5m" },
  });
  await new Promise((resolve) => setImmediate(resolve));

  releaseFirstWrite.resolve();
  await Promise.all([oldSave, latestSave]);

  assert.deepEqual(persistedTimeframes, ["1m", "5m"]);
});

test("discards a preference read that became stale while newer settings were saved", async () => {
  const loadStarted = createDeferred();
  const releaseLoad = createDeferred();
  const oldPreferences = {
    version: 1,
    appSettings: { ...defaultAppSettings, defaultTimeframe: "1m" },
  };
  const gateway = createPreferencesGateway(async (_input, init) => {
    if (init?.method === "PUT") {
      return {
        ok: true,
        async json() {
          return { saved: true };
        },
      };
    }
    loadStarted.resolve();
    await releaseLoad.promise;
    return {
      ok: true,
      async json() {
        return { preferences: oldPreferences };
      },
    };
  });

  const pendingLoad = gateway.load();
  await loadStarted.promise;
  await gateway.save({
    version: 1,
    appSettings: { ...defaultAppSettings, defaultTimeframe: "5m" },
  });
  releaseLoad.resolve();

  assert.equal(await pendingLoad, undefined);
});

test("waits for a queued preference save before loading", async () => {
  const saveStarted = createDeferred();
  const releaseSave = createDeferred();
  let persisted = { version: 1, patternPresets: [] };
  const gateway = createPreferencesGateway(async (_input, init) => {
    if (init?.method === "PUT") {
      persisted = JSON.parse(init.body);
      saveStarted.resolve();
      await releaseSave.promise;
      return { ok: true, async json() { return { saved: true }; } };
    }
    return { ok: true, async json() { return { preferences: persisted }; } };
  });

  const hidden = {
    version: 1,
    patternPresets: [{ id: "long-lower-wick", enabled: false }],
  };
  const pendingSave = gateway.save(hidden);
  await saveStarted.promise;
  const pendingLoad = gateway.load();
  let loadFinished = false;
  void pendingLoad.finally(() => { loadFinished = true; });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(loadFinished, false);

  releaseSave.resolve();
  await pendingSave;
  assert.deepEqual(await pendingLoad, hidden);
});

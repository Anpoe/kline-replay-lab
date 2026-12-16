import { useEffect, useEffectEvent, useState } from 'react';
import type { KLineData } from 'klinecharts';
import { mt4ChartWindow, mt4MotionWindow, shouldReturnToMt4Window, selectMt4ChartFrame, selectMt4FloatingFrame, type Mt4FloatingFrame, type Mt4FloatingInput, type Mt4CandleClock, type Mt4ChartFrame, type Mt4ChartMotionSettings, type Mt4WindowReturnFrame } from '../../lib/mt4ChartWindow.mjs';
import { synchronizeMt4Clock, type Mt4ClockState } from '../../lib/mt4Clock.mjs';
import type { Mt4Status } from './mt4Contracts';
import { requestMt4 } from './mt4Gateway';

export function mt4StatusClock(status: Mt4Status | null) {
  const snapshot = status?.snapshot;
  return {
    scope: JSON.stringify([status?.accountKey, snapshot?.sessionId]),
    serverTime: snapshot?.serverUtcOffset == null ? undefined : snapshot.capturedAt + snapshot.serverUtcOffset,
    receivedAt: status?.lastSeen ?? 0,
    connected: status?.connection === 'connected' && Boolean(snapshot?.account.connected),
  };
}

export function useMt4ChartWindow(bars: KLineData[], scope: string, settings: Mt4ChartMotionSettings, clock: Mt4CandleClock, floating: Mt4FloatingInput) {
  const [time, setTime] = useState(() => ({ now: Date.now(), monotonicNow: performance.now() }));
  useEffect(() => {
    if (!settings.enabled) return;
    const timer = setInterval(() => setTime({ now: Date.now(), monotonicNow: performance.now() }), 250);
    return () => clearInterval(timer);
  }, [settings.enabled]);
  const window = mt4ChartWindow({ ...clock, settings, openTime: bars.at(-1)?.timestamp ?? 0, now: Math.max(time.now, clock.receivedAt), monotonicNow: time.monotonicNow });
  const [stored, setStored] = useState<Mt4ChartFrame<KLineData> | null>(null);
  const frame = selectMt4ChartFrame(stored, { scope, bars, window });
  if (frame !== stored) setStored(frame);
  const [storedFloating, setStoredFloating] = useState<Mt4FloatingFrame | null>(null);
  const floatingFrame = selectMt4FloatingFrame(storedFloating, { ...floating, scope, barTimestamp: bars.at(-1)?.timestamp ?? 0, window });
  if (floatingFrame !== storedFloating) setStoredFloating(floatingFrame);
  return { bars: frame.bars, window, floating: floatingFrame };
}

export function useMt4WindowReturn(active: boolean, settings: Mt4ChartMotionSettings, onReturn: () => void) {
  const { autoReturn, startSeconds, endSeconds } = settings;
  const returnToMt4 = useEffectEvent(onReturn);
  useEffect(() => {
    if (!active || !autoReturn) return;
    const controller = new AbortController();
    let clock: Mt4ClockState | null = null;
    let reading: (ReturnType<typeof mt4StatusClock> & { openTime: number; timeframe: number }) | null = null;
    let previous: Mt4WindowReturnFrame | null = null;
    let pollTimer: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      if (!reading) return;
      const { scope, openTime, timeframe } = reading;
      const window = mt4MotionWindow({ ...reading, settings: { startSeconds, endSeconds }, anchor: clock?.anchor, now: Date.now(), monotonicNow: performance.now() });
      const frame = { scope, openTime, timeframe, window };
      const started = shouldReturnToMt4Window(previous, frame);
      previous = frame;
      if (started) returnToMt4();
    };
    const poll = async () => {
      try {
        const status = await requestMt4(undefined, AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]));
        if (controller.signal.aborted) return;
        const { symbol, timeframe } = status.selection;
        const chart = status.snapshot?.chart;
        const sample = mt4StatusClock(status);
        clock = synchronizeMt4Clock(clock, { ...sample, now: Date.now(), monotonicNow: performance.now() });
        reading = { ...sample, scope: JSON.stringify([sample.scope, symbol, timeframe]), timeframe,
          openTime: chart?.symbol === symbol && chart.timeframe === timeframe ? chart.bars.at(-1)?.timestamp ?? 0 : 0 };
        check();
      } catch {
        reading = null;
        clock = null;
        previous = null;
      } finally {
        if (!controller.signal.aborted) pollTimer = setTimeout(() => void poll(), 1000);
      }
    };
    const tick = setInterval(check, 125);
    void poll();
    return () => { controller.abort(); clearInterval(tick); clearTimeout(pollTimer); };
  }, [active, autoReturn, startSeconds, endSeconds]);
}

import { useEconomicFeed } from "../../../components/EconomicProvider";
import { defaultEconomicFilter, flags, type EconomicFilter } from "../../../lib/economicCalendar";
function toggle<T>(items: T[], item: T) {
  return items.includes(item) ? items.filter((v) => v !== item) : [...items, item];
}
export function EconomicSettings({
  value,
  change,
}: {
  value: EconomicFilter;
  change: (v: EconomicFilter) => void;
}) {
  const { status, checked, refresh } = useEconomicFeed();
  const patch = (fields: Partial<EconomicFilter>) => change({ ...value, ...fields });
  const countries = Object.keys(flags);
  return (
    <div className="econ-settings">
      <div className="econ-sync">
        <span role="status">
          {status}
          {checked > 0 && (
            <time title="上次成功获取日程的本机时间">
              {" "}
              ·{" "}
              {new Date(checked).toLocaleString("zh-CN", {
                month: "numeric",
                day: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </time>
          )}
        </span>
        <button type="button" className="ghost-button" disabled={status === "正在更新"} onClick={() => refresh()}>
          {status.includes("失败") ? "重试" : "立即更新"}
        </button>
      </div>
      <div className="econ-sync">
        <button
          type="button"
          role="switch"
          aria-checked={value.enabled}
          className="ghost-button"
          onClick={() => patch({ enabled: !value.enabled })}
        >
          图表标记 · {value.enabled ? "开" : "关"}
        </button>
        <button type="button" className="ghost-button" onClick={() => change(defaultEconomicFilter)}>
          重置筛选
        </button>
      </div>
      {value.enabled && (
        <>
          <div className="econ-picker" role="group" aria-label="重要程度">
            <span>重要程度</span>
            {[3, 2, 1].map((n) => (
              <button
                type="button"
                key={n}
                aria-pressed={value.scores.includes(n)}
                onClick={() => patch({ scores: toggle(value.scores, n) })}
              >
                {["", "低", "中", "高"][n]} · {n}
              </button>
            ))}
          </div>
          <details>
            <summary>
              国家与地区 · {value.countries.length}/{countries.length}
            </summary>
            <div className="econ-picker">
              <button
                type="button"
                onClick={() => patch({ countries: value.countries.length === countries.length ? [] : countries })}
              >
                {value.countries.length === countries.length ? "清空" : "全选"}
              </button>
              {countries.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-pressed={value.countries.includes(c)}
                  onClick={() => patch({ countries: toggle(value.countries, c) })}
                >
                  {c}
                </button>
              ))}
            </div>
          </details>
          <label>
            事件关键词
            <input
              type="text"
              value={value.keywords}
              maxLength={200}
              placeholder="全部事件"
              title="可填写非农、CPI 等多个关键词，用逗号分隔"
              onChange={(e) => patch({ keywords: e.target.value })}
            />
          </label>
          {(!value.scores.length || !value.countries.length) && <span role="status">当前筛选不显示任何事件</span>}
        </>
      )}
    </div>
  );
}

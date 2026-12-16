"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ArrowDownToLine, ArrowUpToLine, Check, ChevronDown, CircleHelp, FolderOpen, LoaderCircle, TriangleAlert } from "lucide-react";
import { downloadMt4Config, downloadMt4Ea } from "../mt4Gateway";
import type { Mt4EaEdition, Mt4Installation, Mt4Status } from "../mt4Contracts";

const preferenceKey = "kline.mt4.installation.v1";
const folderHint = "在 MT4 选择「文件 → 打开数据文件夹」，复制包含 MQL4 的文件夹路径。";

type Props = {
  state: Mt4Status | null;
  busy: boolean;
  loading: boolean;
  hidden: boolean;
  install: (directory: string, edition: Mt4EaEdition, onError: (message: string) => void) => Promise<Mt4Installation | undefined>;
  pair: (reset?: boolean) => void;
  verify: () => void;
};

export function Mt4ConnectionSetup({ state, busy, loading, hidden, install, pair, verify }: Props) {
  const [directory, setDirectory] = useState("");
  const [savedEdition, setSavedEdition] = useState<Mt4EaEdition>("panel");
  const [selectedEdition, setSelectedEdition] = useState<Mt4EaEdition>();
  const [result, setResult] = useState<Mt4Installation & { previousSession?: string }>();
  const [error, setError] = useState("");
  const [operation, setOperation] = useState<"install" | "download" | null>(null);
  const [details, setDetails] = useState<"guide" | "manual" | null>(null);
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try {
        const saved = JSON.parse(localStorage.getItem(preferenceKey) ?? "null");
        if (typeof saved?.directory === "string") setDirectory(saved.directory);
        if (saved?.edition === "bridge") setSavedEdition("bridge");
      } catch { /* Installation remains available when browser storage is unavailable. */ }
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  const supported = (state?.installerVersion ?? 0) >= 2;
  const installing = operation === "install";
  const runningEa = state?.snapshot?.ea;
  const edition = selectedEdition ?? (state?.eaUpdateAvailable ? runningEa?.edition : undefined) ?? savedEdition;
  const latestVersion = state?.eaVersions?.[runningEa?.edition ?? edition];
  const resultMatches = !state?.eaVersions || (runningEa?.edition === result?.edition && !state.eaUpdateAvailable);
  const verified = result && state?.connection === "connected" && state.snapshot?.sessionId !== result.previousSession && resultMatches;
  const tradingBlock = state?.enabled || state?.reconnecting ? "请先在下方暂停交易，再安装或更新 EA。" : state?.unresolved ? "请先核对未完成的交易指令，再安装或更新 EA。" : "";
  const clearFeedback = () => { setResult(undefined); setError(""); };
  const toggleDetails = (section: "guide" | "manual") => setDetails(current => current === section ? null : section);
  const rememberFolder = (folder: string) => {
    setDirectory(folder);
    setSelectedEdition(edition);
    try { localStorage.setItem(preferenceKey, JSON.stringify({ directory: folder, edition })); }
    catch { /* The result is independent of saved form preferences. */ }
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!supported || busy || operation || tradingBlock || !directory.trim()) return;
    clearFeedback(); setOperation("install");
    try {
      const installed = await install(directory.trim(), edition, setError);
      if (!installed) return;
      setResult({ ...installed, previousSession: installed.changed && state?.connection === "connected" ? state.snapshot?.sessionId : undefined });
      rememberFolder(installed.directory);
    } finally { setOperation(null); }
  };
  const download = async () => {
    if (!supported || busy || operation || !directory.trim()) return;
    setError(""); setOperation("download");
    try { await downloadMt4Ea(directory.trim(), edition); rememberFolder(directory.trim()); verify(); }
    catch (e) { setError(e instanceof Error ? e.message : "EA 未能下载，请验证连接后重试。"); }
    finally { setOperation(null); }
  };

  return <section id="mt4-connection-setup" className="mt4-card mt4-setup" hidden={hidden} aria-labelledby="mt4-setup-title" tabIndex={-1}>
    <header className="mt4-setup-header">
      <div className="mt4-setup-heading"><span><FolderOpen size={17} aria-hidden="true" /></span><h2 id="mt4-setup-title">连接准备</h2></div>
      <div className="mt4-setup-tools">
        <button type="button" aria-expanded={details === "guide"} aria-controls="mt4-setup-guide" onClick={() => toggleDetails("guide")}>
          <CircleHelp size={14} aria-hidden="true" />连接步骤
        </button>
        <button type="button" aria-expanded={details === "manual"} aria-controls="mt4-setup-manual" onClick={() => toggleDetails("manual")}>
          手动安装<ChevronDown size={13} aria-hidden="true" />
        </button>
      </div>
    </header>
    <form className="mt4-setup-form" onSubmit={submit} aria-busy={Boolean(operation)}>
      <label title={folderHint}>
        MT4 数据文件夹
        <input value={directory} onChange={event => { setDirectory(event.target.value); clearFeedback(); }}
          placeholder="粘贴完整路径" aria-describedby="mt4-setup-folder-hint" autoComplete="off" spellCheck={false} required maxLength={1024} disabled={Boolean(operation)} />
      </label>
      <span id="mt4-setup-folder-hint" className="live-sr-only">{folderHint}</span>
      <label title="面板合并版包含 MT4 下单面板，独立版仅提供训练营连接。">
        EA 版本
        <select value={edition} onChange={event => { setSelectedEdition(event.target.value === "bridge" ? "bridge" : "panel"); clearFeedback(); }} disabled={Boolean(operation)}>
          <option value="panel">面板合并版{state?.eaVersions?.panel ? ` ${state.eaVersions.panel}` : ""}</option>
          <option value="bridge">独立连接版{state?.eaVersions?.bridge ? ` ${state.eaVersions.bridge}` : ""}</option>
        </select>
      </label>
      <button type="submit" className="primary-button" disabled={!supported || loading || busy || Boolean(operation) || Boolean(tradingBlock) || !directory.trim()}
        title="预填所选 EA 的连接参数并写入此文件夹，替换前备份同名文件。">
        {installing ? <LoaderCircle className="mt4-setup-spinner" size={15} aria-hidden="true" /> : <ArrowDownToLine size={15} aria-hidden="true" />}
        {installing ? "正在安装…" : "安装或更新"}
      </button>
    </form>
    {state?.eaUpdateAvailable && !result && <p className="mt4-setup-message mt4-setup-warning" role="status">
      <ArrowUpToLine size={15} aria-hidden="true" />
      {runningEa && latestVersion ? `EA 可更新 · 当前 ${runningEa.version}，最新 ${latestVersion}` : `当前 EA 可更新${latestVersion ? ` · 最新 ${latestVersion}` : ""}`}
    </p>}
    {(tradingBlock || (state && !supported)) && <p className="mt4-setup-message mt4-setup-warning" role="status">
      <TriangleAlert size={15} aria-hidden="true" />{tradingBlock || "请更新训练营并重启数据服务后生成已配置的 EA。"}
    </p>}
    {error && <div className="mt4-setup-message mt4-setup-error" role="alert"><TriangleAlert size={15} aria-hidden="true" />{error}</div>}
    {result && <div className="mt4-setup-message mt4-setup-success">
      <Check size={16} aria-hidden="true" />
      <div role="status">
        <strong>{!result.changed ? "文件已是当前版本" : result.backupDirectory ? "更新完成 · 已备份原文件" : "安装完成"}</strong>
        {verified ? <p>MT4 连接已验证。</p> : <p>连接参数已填好。请在 MT4 刷新导航器并{result.previousSession ? "重新挂载" : "挂载"} {result.ea.replace(/\.ex4$/, "")}，再验证连接。</p>}
      </div>
      {!verified && <button className="ghost-button" disabled={busy} onClick={verify}>验证连接</button>}
    </div>}
    {result?.backupDirectory && <details className="mt4-setup-backup"><summary>备份位置</summary><p>{result.backupDirectory}</p></details>}
    <div id="mt4-setup-guide" className="mt4-setup-details" hidden={details !== "guide"}>
      <ol className="mt4-steps">
        <li>{folderHint}</li>
        <li>首次连接时，在 MT4「工具 → 选项 → EA 交易」允许 WebRequest，并添加 <code>http://127.0.0.1</code>。</li>
        <li>刷新导航器，只挂载一个连接 EA。连接参数使用预填值，在「常用」中允许实时自动交易。</li>
        <li>开启 MT4 顶部「自动交易」，回到本页验证连接，核对账号后开启交易。</li>
      </ol>
    </div>
    <div id="mt4-setup-manual" className="mt4-setup-details" hidden={details !== "manual"}>
      <div className="mt4-actions">
        <button className="ghost-button" disabled={!supported || loading || busy || Boolean(operation) || !directory.trim()} onClick={() => void download()}>
          {operation === "download" ? "正在生成…" : "下载已配置 EA"}
        </button>
        {state?.paired && <>
          <button className="ghost-button" disabled={busy || Boolean(operation)} onClick={() => { setError(""); void downloadMt4Config().catch(e => setError(e instanceof Error ? e.message : "连接配置下载失败，请重试。")); }}>下载连接配置</button>
          <button className="ghost-button" disabled={busy || Boolean(operation) || Boolean(state.unresolved)} onClick={() => { clearFeedback(); pair(true); }}>重新配对</button>
        </>}
      </div>
      <p>将已配置的 EA 放入 <code>MQL4/Experts</code> 后挂载。重新配对会使原配置失效，需要重新安装或下载 EA。</p>
    </div>
  </section>;
}

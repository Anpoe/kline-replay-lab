import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, lstat, mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { Mt4InstallError, mt4ConnectionConfig } from "./mt4-install.mjs";

const run = promisify(execFile);
const bridgeSource = "KLineTradeBridge.mq4";
const panelSource = "BatchOrderPanelEA.mq4";
const embeddedSource = "KLineTrainingBridge.mqh";
const sourceFiles = {
  "KLineTradeBridge.ex4": [bridgeSource],
  "BatchOrderPanelEA.ex4": [panelSource, embeddedSource, "BatchOrderBridge.mqh", "BatchOrderMath.mqh", "BatchOrderTemplate.mqh"],
};
const missingEditor = "在此 MT4 安装中未找到 MetaEditor。请从 MT4 重新打开数据文件夹，或修复 MT4 安装后重试。";
const localDrive = /^[a-z]:[\\/]/i;
const processOptions = { windowsHide: true, timeout: 12000, maxBuffer: 8192 };

function decodeText(bytes) {
  return (bytes[0] === 255 && bytes[1] === 254 ? bytes.subarray(2).toString("utf16le") : bytes.toString("utf8")).replace(/^\uFEFF/, "");
}

async function findMetaEditor(root) {
  if (process.platform !== "win32") throw new Mt4InstallError("请在安装 MT4 的 Windows 电脑上生成连接 EA。", 409);
  const marker = path.join(root, "origin.txt");
  const info = await lstat(marker).catch(() => null);
  const original = info?.isFile() && info.size <= 4096 ? decodeText(await readFile(marker)).trim() : "";
  for (const folder of new Set([root, original])) {
    if (!localDrive.test(folder) || /[:*?"<>|\x00-\x1f]/.test(folder.slice(2))) continue;
    const terminal = await lstat(path.join(folder, "terminal.exe")).catch(() => null);
    if (!terminal?.isFile()) continue;
    const file = path.join(folder, "metaeditor.exe");
    const entry = await lstat(file).catch(() => null);
    if (!entry?.isFile() || entry.size > 150 * 1024 * 1024) continue;
    const canonical = await realpath(file).catch(() => "");
    if (localDrive.test(canonical)) return { file: canonical, size: entry.size, modified: entry.mtimeMs };
  }
  throw new Mt4InstallError(missingEditor, 409);
}

async function verifyMetaEditor(editor) {
  const script = [
    "$env:PSModulePath = Join-Path $PSHOME 'Modules'",
    "$file = $env:KLINE_MT4_EDITOR_TO_VERIFY",
    "$signature = Get-AuthenticodeSignature -LiteralPath $file",
    "if ($signature.Status -ne 'Valid') { exit 1 }",
    "$signer = $signature.SignerCertificate.GetNameInfo('SimpleName', $false)",
    "$name = [Diagnostics.FileVersionInfo]::GetVersionInfo($file).OriginalFilename",
    "if ($signer -notmatch '^MetaQuotes (Ltd\\.?|Software Corp\\.?)$' -or $name -ne 'MetaEditor.exe') { exit 1 }",
  ].join("\n");
  const powershell = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  try {
    await run(powershell, ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", script], {
      ...processOptions, env: { ...process.env, KLINE_MT4_EDITOR_TO_VERIFY: editor },
    });
  } catch {
    throw new Mt4InstallError("无法验证 MT4 自带的 MetaEditor。请修复 MT4 安装后重试。", 409);
  }
}

function configureInputs(source, config) {
  const defaults = new Map(config.trimEnd().split("\r\n").map(line => line.split("=")));
  const configured = source.replace(/^(input (string|bool|int) (\w+)\s*=\s*)[^;]+;/gm, (line, prefix, type, name) => {
    const value = defaults.get(name);
    if (value === undefined) return line;
    defaults.delete(name);
    return `${prefix}${type === "string" ? JSON.stringify(value) : value};`;
  });
  if (defaults.size) throw new Error("Missing MT4 connection inputs");
  return configured;
}

function isEx4(bytes) {
  return bytes.length > 1024 && bytes.subarray(0, 3).toString("ascii") === "EX-";
}

async function buildConfiguredEa(directory, target, token) {
  if (!/^[a-f0-9]{48}$/.test(token)) throw new Mt4InstallError("配对配置无效，请重新配对后重试。", 409);
  const editor = await findMetaEditor(target.root);
  const names = sourceFiles[target.ea];
  const config = mt4ConnectionConfig(token);
  const cache = path.join(directory, `${target.ea}.cache`);
  let staging;
  try {
    const sources = await Promise.all(names.map(name => readFile(new URL(`../public/mt4/${name}`, import.meta.url))));
    const hash = createHash("sha256").update(JSON.stringify({ editor, config, names }));
    for (const bytes of sources) hash.update(String(bytes.length)).update(":").update(bytes);
    const key = hash.digest("hex");
    const cached = await readFile(cache).catch(() => null);
    if (cached?.subarray(0, 64).toString("ascii") === key && isEx4(cached.subarray(64))) return cached.subarray(64);

    await mkdir(directory, { recursive: true });
    staging = await mkdtemp(path.join(directory, "prepare-"));
    // Run a verified copy in isolation, so libraries beside the selected terminal are never loaded by the service.
    const localEditor = path.join(staging, "metaeditor.exe");
    await copyFile(editor.file, localEditor);
    await verifyMetaEditor(localEditor);
    for (const [index, name] of names.entries()) {
      const raw = decodeText(sources[index]);
      const contents = name === bridgeSource || name === embeddedSource ? configureInputs(raw, config) : raw;
      await writeFile(path.join(staging, name), `\uFEFF${contents}`, { mode: 0o600 });
    }
    // Successful MT4 MetaEditor builds can exit with code 1. The executable, created in a fresh directory, is the result.
    await run(localEditor, [`/compile:"${path.join(staging, names[0])}"`], {
      ...processOptions, cwd: staging, windowsVerbatimArguments: true,
    }).catch(error => { if (error.code !== 1 || error.killed) throw error; });
    const bytes = await readFile(path.join(staging, target.ea));
    if (!isEx4(bytes)) throw new Error("Invalid compiled EA");
    const pending = path.join(staging, "configured.cache");
    await writeFile(pending, Buffer.concat([Buffer.from(key), bytes]), { mode: 0o600, flush: true });
    await rename(pending, cache);
    return bytes;
  } catch (error) {
    if (error instanceof Mt4InstallError) throw error;
    throw new Mt4InstallError("连接 EA 未能生成。请确认 MT4 和训练营安装完整，再重试。", 503);
  } finally {
    if (staging) await rm(staging, { recursive: true, force: true }).catch(() => {});
  }
}

export function createMt4EaBuilder(directory) {
  let queue = Promise.resolve();
  return (target, token) => {
    const result = queue.then(() => buildConfiguredEa(directory, target, token));
    queue = result.catch(() => {});
    return result;
  };
}

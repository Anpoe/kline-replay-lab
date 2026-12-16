import { lstat, mkdir, mkdtemp, readFile, realpath, rename, rm, unlink, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import path from "node:path";

const bundledEa = { panel: "BatchOrderPanelEA.ex4", bridge: "KLineTradeBridge.ex4" };
const versionPattern = /^\d{1,4}\.\d{1,4}$/;
export const mt4EaVersions = Object.freeze(Object.fromEntries(Object.entries(bundledEa).flatMap(([edition, executable]) => {
  try {
    const source = readFileSync(new URL(`../public/mt4/${executable.replace(/\.ex4$/, ".mq4")}`, import.meta.url), "utf8");
    const version = source.match(/^#define KLINE_EA_VERSION "([^"]+)"/m)?.[1];
    return versionPattern.test(version) ? [[edition, version]] : [];
  } catch { return []; }
})));

export function mt4EaIdentity(value) {
  if (typeof value?.edition !== "string" || !Object.hasOwn(bundledEa, value.edition) || typeof value.version !== "string" || !versionPattern.test(value.version)) return null;
  return { edition: value.edition, version: value.version };
}

export function hasMt4EaUpdate(snapshot) {
  if (!snapshot) return false;
  const ea = snapshot.ea;
  if (!ea) return Object.keys(mt4EaVersions).length > 0;
  const latest = mt4EaVersions[ea.edition];
  if (!latest) return false;
  const [major, minor] = ea.version.split(".").map(Number);
  const [latestMajor, latestMinor] = latest.split(".").map(Number);
  return major < latestMajor || (major === latestMajor && minor < latestMinor);
}
const presetName = "KLineTrainingCamp.set";
const invalidFolder = "请选择 MT4「文件 → 打开数据文件夹」打开的文件夹，并粘贴完整路径。";

export class Mt4InstallError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

export function mt4ConnectionConfig(token) {
  return `InpBridgeUrl=http://127.0.0.1/mt4/terminal\r\nInpPairToken=${token}\r\nInpAllowReal=false\r\nInpPollSeconds=1\r\n`;
}

async function entryAt(file) {
  try { return await lstat(file); }
  catch (error) { if (error.code !== "ENOENT") throw error; return null; }
}

async function directoryAt(directory) {
  const entry = await entryAt(directory);
  if (entry && !entry.isDirectory()) throw new Mt4InstallError(invalidFolder);
  return Boolean(entry);
}

export async function resolveMt4InstallTarget(directory, edition) {
  if (typeof edition !== "string" || !Object.hasOwn(bundledEa, edition)) throw new Mt4InstallError("请选择要安装的 EA 版本。");
  const input = typeof directory === "string" ? directory.trim().replace(/^"(.*)"$/, "$1") : "";
  const drivePath = /^[a-z]:[\\/]/i.test(input) && !/[:*?"<>|]/.test(input.slice(2));
  if (!input || input.length > 1024 || /[\x00-\x1f]/.test(input) || !path.isAbsolute(input) || (process.platform === "win32" && !drivePath)) {
    throw new Mt4InstallError(invalidFolder);
  }
  try {
    const root = await realpath(input);
    const mql = path.join(root, "MQL4");
    const experts = path.join(mql, "Experts");
    const presets = path.join(mql, "Presets");
    const marker = await entryAt(path.join(root, "origin.txt"));
    const terminal = await entryAt(path.join(root, "terminal.exe"));
    if (!(marker?.isFile() || terminal?.isFile()) || !await directoryAt(path.join(root, "config")) || !await directoryAt(mql) || !await directoryAt(experts)) {
      throw new Mt4InstallError(invalidFolder);
    }
    await directoryAt(presets);
    return { root, mql, experts, presets, edition, ea: bundledEa[edition] };
  } catch (error) {
    if (error instanceof Mt4InstallError) throw error;
    throw new Mt4InstallError(invalidFolder);
  }
}

export async function installMt4Files(target, token, executable) {
  let staging;
  let backupDirectory = "";
  try {
    if (!await directoryAt(target.mql) || !await directoryAt(target.experts)) throw new Mt4InstallError(invalidFolder);
    const files = [
      { name: presetName, destination: path.join(target.presets, presetName), contents: Buffer.from(mt4ConnectionConfig(token)) },
      { name: target.ea, destination: path.join(target.experts, target.ea), contents: executable },
    ];
    const changes = [];
    const hasPresets = await directoryAt(target.presets);
    for (const file of files) {
      const entry = await entryAt(file.destination);
      if (entry && (!entry.isFile() || entry.size > 32 * 1024 * 1024)) {
        throw new Mt4InstallError(`MT4 中的 ${file.name} 无法安全替换，请移走同名项目后重试。`, 409);
      }
      const before = entry ? await readFile(file.destination) : null;
      if (!before?.equals(file.contents)) changes.push({ ...file, before });
    }
    const result = { directory: target.root, edition: target.edition, ea: target.ea, preset: presetName, changed: changes.length > 0, backupDirectory };
    if (!changes.length) return result;

    staging = await mkdtemp(path.join(target.mql, ".kline-install-"));
    for (const { name, contents } of changes) await writeFile(path.join(staging, name), contents, { mode: 0o600, flush: true });
    const previous = changes.filter(file => file.before);
    if (previous.length) {
      const backupBase = path.join(target.root, "KLineBackups");
      if (!await directoryAt(backupBase)) await mkdir(backupBase);
      backupDirectory = await mkdtemp(path.join(backupBase, "EA-"));
      for (const { name, before } of previous) await writeFile(path.join(backupDirectory, name), before, { mode: 0o600, flush: true });
    }
    if (!hasPresets) await mkdir(target.presets);
    const installed = [];
    try {
      for (const file of changes) {
        await rename(path.join(staging, file.name), file.destination);
        installed.push(file);
      }
    } catch (error) {
      for (const { name, destination, before } of installed.reverse()) {
        try {
          if (!before) await unlink(destination);
          else {
            const restore = path.join(staging, name);
            await writeFile(restore, before, { mode: 0o600, flush: true });
            await rename(restore, destination);
          }
        } catch {
          const recovery = backupDirectory ? `请从备份文件夹恢复原文件：${backupDirectory}` : "请检查 MT4 数据文件夹后重试安装。";
          throw new Mt4InstallError(`安装中断，部分文件未能恢复。${recovery}`, 409);
        }
      }
      throw error;
    }
    return { ...result, backupDirectory };
  } catch (error) {
    if (error instanceof Mt4InstallError) throw error;
    throw new Mt4InstallError("无法写入 MT4 数据文件夹。请确认目录可写，若 EA 文件被占用，请从图表移除该 EA 后重试。", 409);
  } finally {
    if (staging) await rm(staging, { recursive: true, force: true }).catch(() => {});
  }
}

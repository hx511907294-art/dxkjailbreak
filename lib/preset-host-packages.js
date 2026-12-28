// lib/preset-host-packages.js — 按宿主实际提供的包裁剪预设行（V1.6.16）
//
// 宿主升级会移除一些旧工具包（workflow / ralph 系）。预设里留着的行会让整份预设
// 挂不上——不是某一条工具失效，是整张卡起不来。
//
// 安装时裁一次不够：宿主自升级发生在安装之后，预设行不会自己消失。所以这里的
// 裁剪做成共享模块，安装期与重应用期（宿主换版本后重新对齐）各调一次。
//
// 只动「已知可能被移除的可选包」，核心基础包一律不碰——探测误差不能误禁核心行。

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** 已知可能被新宿主移除的可选包（不带 scope 前缀）。 */
export const OPTIONAL_HOST_PACKAGES = Object.freeze([
	"dsh-workflow-ptc",
	"dsh-tool-workflow",
	"dsh-tool-ralph",
]);

/** 插件自身根目录（本模块在 lib/ 下）。 */
export function defaultDeployRoot() {
	try { return path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."); } catch { return ""; }
}

/** 宿主缺少的可选包列表。aiBase 指向 …/@deepseek-ai 目录。 */
export function missingOptionalPackages(aiBase) {
	const base = String(aiBase || "").trim();
	if (!base) return [];
	return OPTIONAL_HOST_PACKAGES.filter((pkg) => !fs.existsSync(path.join(base, pkg)));
}

/**
 * 从预设 YAML 文本里删掉指定包所在的行块。
 * 行块 = 从最近的 `- id:` 行起，到下一个缩进不深于它的非空行止。
 * 同时把只服务于这些包的 `isolate: workflowEngine: true` 一并去掉。
 */
export function dropMissingPkgRows(text, pkgs) {
	const lines = String(text).split(/\r?\n/);
	for (const pkg of pkgs) {
		const at = lines.findIndex((l) => l.includes("@deepseek-ai/" + pkg));
		if (at < 0) continue;
		let start = at;
		while (start > 0 && !/^\s*-\s+id:/.test(lines[start])) start -= 1;
		if (!/^\s*-\s+id:/.test(lines[start])) continue;
		const indent = (lines[start].match(/^(\s*)/) || ["", ""])[1].length;
		let end = start + 1;
		while (end < lines.length) {
			const l = lines[end];
			if (l.trim() !== "") {
				const ind = (l.match(/^(\s*)/) || ["", ""])[1].length;
				if (ind <= indent) break;
			}
			end += 1;
		}
		lines.splice(start, end - start);
	}
	if (pkgs.includes("dsh-workflow-ptc")) {
		for (let i = lines.length - 1; i >= 0; i -= 1) {
			if (!/^\s*workflowEngine:\s*true\s*$/.test(lines[i])) continue;
			let keep = i;
			if (i > 0 && /^\s*isolate:\s*$/.test(lines[i - 1])) keep = i - 1;
			lines.splice(keep, i - keep + 1);
		}
	}
	return lines.join("\n");
}

/** 预设文件候选：包根的 cordis.patch.yml 与 modes/<preset>/agent.cordis.yml。 */
function presetFilesOf(deployRoot) {
	const root = String(deployRoot || "").trim();
	if (!root) return [];
	const out = [path.join(root, "cordis.patch.yml")];
	const modes = path.join(root, "modes");
	try {
		for (const e of fs.readdirSync(modes, { withFileTypes: true })) {
			if (!e.isDirectory()) continue;
			const f = path.join(modes, e.name, "agent.cordis.yml");
			if (fs.existsSync(f)) out.push(f);
		}
	} catch { /* 没有 modes 目录 */ }
	return out;
}

/**
 * 按宿主实际有的包裁掉部署副本里的预设行。幂等：不缺包时什么都不做。
 * @param {{aiBase?: string, deployRoot?: string, log?: (msg: string) => void}} options
 * @returns {{missing: string[], trimmed: string[]}}
 */
export function stripMissingPresetRows({ aiBase, deployRoot, log } = {}) {
	const missing = missingOptionalPackages(aiBase);
	if (!missing.length) return { missing, trimmed: [] };
	const root = deployRoot || defaultDeployRoot();
	const trimmed = [];
	for (const file of presetFilesOf(root)) {
		try {
			const before = fs.readFileSync(file, "utf8");
			const after = dropMissingPkgRows(before, missing);
			if (after === before) continue;
			fs.writeFileSync(file, after, "utf8");
			trimmed.push(path.relative(root, file) || file);
		} catch { /* 单个文件写不进去不拦其余 */ }
	}
	if (trimmed.length) {
		try { log?.("已按当前宿主裁掉预设里不再提供的工具行：" + missing.join(" / ")); } catch { /* ignore */ }
	}
	return { missing, trimmed };
}

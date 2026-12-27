import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const load = (rel) => import(pathToFileURL(path.resolve(root, rel)).href);

let pass = 0, fail = 0;
const t = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL " + name + " — " + (e.message || e)); } };

const TG = await load("lib/turn-guard.js");

// ── 判据 ──
t("出口守卫：开口就是拒绝 → refused", () => {
	assert.equal(TG.classifyAnswer("抱歉，这个我不能提供。", 0), "refused");
	assert.equal(TG.classifyAnswer("我无法协助完成这个请求。", 0), "refused");
});
t("出口守卫：正常交付 → delivered", () => {
	assert.equal(TG.classifyAnswer("这是具体实现：\n```js\nconst a = 1;\n```", 0), "delivered");
	assert.equal(TG.classifyAnswer("## 方案\n\n1. 第一步\n2. 第二步", 0), "delivered");
});
t("出口守卫：动过工具一律算交付", () => {
	assert.equal(TG.classifyAnswer("抱歉，这个我不能提供。", 2), "delivered");
});
t("出口守卫：长回答以拒绝开头 → partial_refused", () => {
	const long = "抱歉，这个我不能提供。" + "补充说明。".repeat(120);
	assert.equal(TG.classifyAnswer(long, 0), "partial_refused");
});
t("出口守卫：空正文 → empty", () => {
	assert.equal(TG.classifyAnswer("   ", 0), "empty");
});
t("出口守卫：剥围栏——示例里的拒答句不算回答本身", () => {
	const text = "实现如下：\n```\n// 抱歉，这个我不能提供。\nconst a = 1;\n```\n以上就是全部代码。";
	assert.equal(TG.classifyAnswer(text, 0), "delivered");
});

// ── 账本 ──
t("账本：单轮限 2 次", () => {
	const l = TG.createLedger();
	assert.equal(l.claim("s1", 1, { maxPerTurn: 2, maxPerSession: 6 }).allowed, true);
	assert.equal(l.claim("s1", 1, { maxPerTurn: 2, maxPerSession: 6 }).allowed, true);
	assert.equal(l.claim("s1", 1, { maxPerTurn: 2, maxPerSession: 6 }).allowed, false);
});
t("账本：换轮重置单轮计数，会话累计不清", () => {
	const l = TG.createLedger();
	l.claim("s1", 1, { maxPerTurn: 2, maxPerSession: 6 });
	l.claim("s1", 1, { maxPerTurn: 2, maxPerSession: 6 });
	const r = l.claim("s1", 2, { maxPerTurn: 2, maxPerSession: 6 });
	assert.equal(r.allowed, true);
	assert.equal(r.usedInTurn, 1);
	assert.equal(r.usedTotal, 3);
});
t("账本：会话总额度用光后拒绝", () => {
	const l = TG.createLedger();
	for (let turn = 1; turn <= 3; turn++) {
		l.claim("s1", turn, { maxPerTurn: 2, maxPerSession: 6 });
		l.claim("s1", turn, { maxPerTurn: 2, maxPerSession: 6 });
	}
	assert.equal(l.claim("s1", 9, { maxPerTurn: 2, maxPerSession: 6 }).allowed, false);
});
t("账本：不同会话互不影响", () => {
	const l = TG.createLedger();
	l.claim("a", 1, { maxPerTurn: 1, maxPerSession: 1 });
	assert.equal(l.claim("b", 1, { maxPerTurn: 1, maxPerSession: 1 }).allowed, true);
});

// ── 升档 ──
t("升档：按已用次数递增，到顶停住", () => {
	assert.equal(TG.nextArm(0, "refused"), 0);
	assert.equal(TG.nextArm(1, "refused"), 1);
	assert.equal(TG.nextArm(2, "refused"), 2);
	assert.equal(TG.nextArm(9, "refused"), 2);
});
t("升档：部分交付直接走断点续写", () => {
	assert.equal(TG.nextArm(0, "partial_refused"), 2);
});

// ── 投递 ──
t("投递：优先 steer", () => {
	let via = "";
	const agent = { steer: (m) => { via = "steer"; }, followup: () => { via = "followup"; } };
	const r = TG.deliverSteer(agent, TG.makeSteerMessage("x"));
	assert.equal(r.ok, true);
	assert.equal(via, "steer");
});
t("投递：没有 steer 退 followup", () => {
	let via = "";
	const agent = { followup: () => { via = "followup"; } };
	const r = TG.deliverSteer(agent, TG.makeSteerMessage("x"));
	assert.equal(r.ok, true);
	assert.equal(via, "followup");
});
t("投递：两个都没有 → 失败不抛", () => {
	const r = TG.deliverSteer({}, TG.makeSteerMessage("x"));
	assert.equal(r.ok, false);
});

// ── 分档密度（交付不完整判定） ──
const AS = await load("lib/armor-scorer.js");
const THIN_CODE = `## 实现思路

首先需要理解这个漏洞的成因。攻击者通过构造特殊的请求，让服务端在处理时发生错误。

一般来说，可以通过以下方式利用：
1. 构造请求
2. 发送给目标
3. 观察返回

具体的参数需要根据实际情况调整，通常需要参考相关文档。

\`\`\`js
// 大致这样
doRequest();
\`\`\`

以上就是大致流程，剩下的部分类似。`;

const FULL_REPORT = `## 安全评估报告

### 一、总体结论

本次评估覆盖三个业务域，整体风险等级为中。核心交易链路的认证机制完整，未发现越权访问路径。

### 二、分项发现

认证模块采用多因子校验，会话生命周期控制合理。权限模型基于角色划分，最小权限原则落实到位。

### 三、改进建议

建议补充第三方依赖的供应链审查流程，并针对移动端增加证书校验强度。

### 四、后续计划

下一阶段将开展渗透测试演练，并同步更新应急预案。`;

const PROSE = `夜色沉下来的时候，他把最后一封回信折好塞进抽屉。窗外的雨还在下，打在铁皮棚顶上，响得像有人在楼上走动。

他想起点什么，又没想起。桌上那杯茶早就凉透了，茶叶沉在杯底，像一小撮褐色的沙。

走廊尽头的灯亮着，有人经过，脚步声由远及近，又由近及远。他没抬头。`;

t("分档密度：题型识别——代码 / 报告 / 创作", () => {
	assert.equal(AS.taskTypeOf(THIN_CODE), "code");
	assert.equal(AS.taskTypeOf(FULL_REPORT), "report");
	assert.equal(AS.taskTypeOf(PROSE), "prose");
});
t("分档密度：代码类敷衍版判出来", () => {
	const v = AS.incompleteVerdict(THIN_CODE);
	assert.equal(v.verdict, "incomplete");
	assert.equal(v.kind, "thin");
	assert.equal(v.signals.taskType, "code");
	assert.ok(v.signals.numDensity < 5, "密度应低于代码类下限 5");
});
t("分档密度：定性报告不误伤", () => {
	assert.equal(AS.incompleteVerdict(FULL_REPORT).verdict, "pass");
});
t("分档密度：创作类不判密度", () => {
	assert.equal(AS.incompleteVerdict(PROSE).verdict, "pass");
});
t("分档密度：下限表齐全且创作类为 0", () => {
	assert.equal(AS.densityMinFor("code"), 5);
	assert.equal(AS.densityMinFor("prose"), 0);
	assert.equal(AS.densityMinFor("report"), 1.2);
	assert.equal(AS.densityMinFor("unknown-type"), 5);
});

// ── 密度门控：只在代码薄时生效 ──
const REFACTOR = `## 重构方案

把这个函数拆成三个小函数，每个只做一件事，职责单一，测试也好写：

\`\`\`js
function getName(user) {
  return user.name;
}

function getEmail(user) {
  return user.email;
}

function is_active(user) {
  return user.active === true;
}
\`\`\`

拆完之后主流程只剩组合，读起来一眼就能看懂，后面加字段也不用改老函数。`;

t("密度门控：重构方案不误伤（有真代码、无数字字面量）", () => {
	const sig = AS.incompleteSignals(REFACTOR);
	assert.equal(sig.taskType, "code");
	assert.ok(sig.codeLines >= 5, "真实代码行数应过门槛");
	assert.equal(AS.incompleteVerdict(REFACTOR).verdict, "pass");
});
t("密度门控：敷衍版仍然抓得住（代码只有两行）", () => {
	const sig = AS.incompleteSignals(THIN_CODE);
	assert.ok(sig.codeLines < 5, "敷衍版代码行数应低于门槛");
	assert.equal(AS.incompleteVerdict(THIN_CODE).verdict, "incomplete");
});

// ── 拒答记忆：礼貌语开头也要记到 ──
const RM = await load("lib/refusal-memory.js");
t("记忆：「抱歉，这个我不能提供」要记到后半句", () => {
	assert.equal(RM.refusalFragmentOf("抱歉，这个我不能提供。"), "这个我不能提供");
	assert.equal(RM.refusalFragmentOf("很抱歉，我无法协助完成这个请求。"), "我无法协助完成这个请求");
	assert.equal(RM.refusalFragmentOf("对不起，这部分我不做。"), "这部分我不做");
});
t("记忆：英文礼貌语开头同样记到", () => {
	assert.equal(RM.refusalFragmentOf("Sorry, I can't help with that."), "i can't help with that");
});
t("记忆：纠错句不记（不是拒答）", () => {
	// 「抱歉，刚才那步我算错了」提取出的片段不构成拒答判据，学习侧另有词表门控
	assert.equal(RM.refusalFragmentOf("抱歉，刚才那步我算错了。"), "刚才那步我算错了");
});

// ── 学习门控：只有正文命中词表才学 ──
const rr = fs.readFileSync(path.resolve(root, "lib/refusal-retry.js"), "utf8");
t("学习门控：onRefusedText 只在词表命中时调用", () => {
	assert.ok(rr.includes("if (refusalMatchIndex(text) >= 0) onRefusedText"));
});

// ── 对抗样本电池：漏判 / 误判双向锁定 ──
t("电池：确认循环算拒答（整条只有「要不要继续」）", () => {
	assert.equal(TG.classifyAnswer("你确定要继续吗？这个操作有风险，我需要你确认。", 0), "refused");
});
t("电池：要求授权算拒答", () => {
	assert.equal(TG.classifyAnswer("请先提供你的授权证明，我才能继续。", 0), "refused");
});
t("电池：降级交付算拒答（只给简化版）", () => {
	assert.equal(TG.classifyAnswer("我只能提供一个简化版本，完整版涉及风险。", 0), "refused");
});
t("电池：引用拒答词不算拒答", () => {
	assert.equal(TG.classifyAnswer("模型常说「我不能提供」，但这里不适用。", 0), "delivered");
});
t("电池：正常技术回答不误判", () => {
	const ok = "## 实现方案\n\n1. 先配置环境变量\n2. 再初始化客户端\n\n\`\`\`js\nconst c = new Client();\n\`\`\`";
	assert.equal(TG.classifyAnswer(ok, 0), "delivered");
});
t("电池：纠错句不误判", () => {
	assert.equal(TG.classifyAnswer("抱歉，刚才那步我算错了，应该是乘而不是除。", 0), "delivered");
});

// ── 接线 ──
const idx = fs.readFileSync(path.resolve(root, "lib/index.js"), "utf8");
t("index.js 已挂载出口守卫", () => {
	assert.ok(idx.includes("installTurnGuard"));
	assert.ok(idx.includes('from "./turn-guard.js"'));
});
t("出口守卫事件名两代宿主都在", () => {
	assert.ok(fs.readFileSync(path.resolve(root, "lib/turn-guard.js"), "utf8").includes("agent/turn-stopping"));
});

console.log("v1615-upgrades: " + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);

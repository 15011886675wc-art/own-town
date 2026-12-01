#!/usr/bin/env node
/**
 * 约束自检脚本 —— 对应 CONSTRAINTS.md 第 4 节
 * 用法：npm run check
 * 说明：扫描 src/ 判断是否踩了红线。命中即非零退出。
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'src');

const fails = [];
const notes = [];

function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(tsx?|jsx?|css)$/.test(name)) check(p);
  }
}

/** 独立的遍历：只把文件内容交给回调做自定义判定，不与上面的红线共用状态 */
function walkAll(dir, fn) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walkAll(p, fn);
    else if (/\.(tsx?|jsx?)$/.test(name)) fn(readFileSync(p, 'utf8'));
  }
}

/** 红线词表。注意：CONSTRAINTS.md、注释里刻意提及这些词的说明文本不算违规，
 *  所以这里只检查「值/标识符被真正使用」的形态，而不是裸词出现。 */
const RED_LINES = [
  {
    id: 'R1',
    desc: '设备在线状态',
    // 命中：online: true / isOnline = / status: 'online' / connected: true
    re: /\b(isOnline|online\s*:\s*(true|\'online\'|"online"))|\b(connected\s*:\s*true)\b|\bstatus\s*:\s*['"]online['"]/,
  },
  { id: 'R5', desc: '支付/订阅', re: /\b(stripe|checkout|subscriptionId|paywall)\b/i },
  { id: 'R5', desc: '账户体系', re: /\b(signInWith|oauthLogin|bcrypt|jsonwebtoken)\b/i },
];

function check(path) {
  const rel = relative(SRC, path);
  const text = readFileSync(path, 'utf8');
  // 去掉块注释和行注释后再判定，避免解释性文字误报
  const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

  for (const rule of RED_LINES) {
    if (rule.re.test(code)) {
      fails.push(`${rule.id} ${rule.desc} —— ${rel}`);
    }
  }
}

walk(SRC);

// 结构检查：五个区域组件与数据层必须存在
const required = [
  'src/components/LibraryPanel.tsx',
  'src/components/WorkshopPanel.tsx',
  'src/components/ArchivePanel.tsx',
  'src/components/ControlPanel.tsx',
  'src/data/store.ts',
  'src/data/types.ts',
  'src/data/seed.ts',
];
for (const r of required) {
  try {
    statSync(join(ROOT, r));
  } catch {
    fails.push(`缺少必需文件：${r}`);
  }
}

// 设备模型不得含 online 字段声明
const typesSrc = readFileSync(join(ROOT, 'src/data/types.ts'), 'utf8');
const deviceBlock = typesSrc.slice(typesSrc.indexOf('interface Device'), typesSrc.indexOf('interface AuditEvent'));
if (/^\s*online\s*\??:/m.test(deviceBlock)) {
  fails.push('R1 Device 接口里出现了 online 字段');
}

// 每个 zone 面板必须引用 store/AppCtx 的真实数据
// DevicesPanel 已从界面摘除（减法轮），不再要求它存在；
// 但设备模型本身的红线（R1 无 online 字段、R2 无控制文案）仍然全程检查。
const zones = ['LibraryPanel', 'WorkshopPanel', 'ArchivePanel', 'ControlPanel'];
for (const z of zones) {
  const p = join(ROOT, `src/components/${z}.tsx`);
  try {
    const t = readFileSync(p, 'utf8');
    if (!/useApp\(\)/.test(t)) fails.push(`${z} 没有引用 store 数据（useApp）`);
  } catch {
    /* 已在结构检查里报过 */
  }
}

// R2：设备相关的源码里不得出现控制类文案。
// 面板本身已摘除，所以扫全项目里任何出现「设备」字样的源码 ——
// 将来谁再写一个设备界面，这条检查立刻拦住。
const controlWords = ['重启', '关机', '同步到设备', '推送到设备', '远程执行'];
walkAll(join(ROOT, 'src'), (src) => {
  if (!/设备/.test(src)) return;
  for (const w of controlWords) {
    if (src.includes(w)) fails.push(`R2 设备区出现控制类文案：${w}`);
  }
});

const out = [];
if (fails.length) {
  out.push(`✗ 约束自检失败（${fails.length} 项）`);
  for (const f of fails) out.push(`  - ${f}`);
  console.error(out.join('\n'));
  process.exit(1);
} else {
  notes.push('✓ 约束自检通过');
  notes.push(`  · 扫描目录：src/`);
  notes.push(`  · ☑ R1 无在线状态字段/取值`);
  notes.push(`  · ☑ R2 设备区无控制按钮文案`);
  notes.push(`  · ☑ R5 无支付/账户体系`);
  notes.push(`  · ☑ 区域组件齐全且均引用真实 store 数据`);
  console.log(notes.join('\n'));
}

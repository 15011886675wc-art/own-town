#!/usr/bin/env node
/**
 * 布局红线自检 —— 对应 CONSTRAINTS.md 的 R9 / R10 / R11
 *
 * ── 为什么单独一个脚本 ──
 * R1/R2/R5 那几条是「源码里出现了不该出现的词」，静态扫描就够。
 * 但 R9/R10/R11 是**布局与口径**问题：
 *   R9  首屏藏内容  → 要看某块是否 scrollHeight > clientHeight
 *   R10 一屏两个主按钮 → 要看同屏有几个同色实底大按钮
 *   R11 数字口径不一 → 要看进度条的 width 和旁边文字是否同一把尺子
 * 这些在源码里全是合法的 CSS 和 JSX，扫不出来。只能在浏览器里量。
 *
 * ── 怎么跑 ──
 * 需要 dev server 在跑（npm run dev）。脚本自己起一个 headless Chrome，
 * 用 Puppeteer 量三个手机尺寸，任何一条不达标就非零退出。
 *
 *   node scripts/check-layout.mjs [http://localhost:5173]
 *
 * ── 为什么值得写 ──
 * 这一轮踩过的三个坑，全是「代码看起来对、跑起来不对」：
 *   · 顶栏名字被挤成「Own…」，静态看不出，量 scrollWidth 才知道
 *   · 悬着的事内滚动藏起第 3 件，视觉上看不出，量 clientHeight 才知道
 *   · 进度条按 30 层算 7%、文字却说「还差 3 层」，两个数各对各的
 * 没有这个脚本，每次改样式都要靠人眼看，而人眼看不见这些。
 */

import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BASE = process.argv[2] || 'http://localhost:5173';

// 三种真实手机尺寸。别用桌面视口测——桌面永远够宽，所有问题都被藏起来。
const VIEWPORTS = [
  { name: 'iPhone 13 mini', w: 375, h: 812 },
  { name: 'iPhone 14', w: 390, h: 844 },
  { name: 'iPhone Pro Max', w: 430, h: 932 },
];

const fails = [];

function bad(rule, msg) {
  fails.push(`[${rule}] ${msg}`);
}

async function main() {
  let puppeteer;
  try {
    puppeteer = (await import('puppeteer')).default;
  } catch {
    console.log('⚠  跳过布局自检：未安装 puppeteer');
    console.log('   安装：npm i -D puppeteer');
    process.exit(0); // 不因为有依赖未装就把整个 check 判失败
  }

  const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  try {
    for (const vp of VIEWPORTS) {
      const page = await browser.newPage();
      await page.setViewport({ width: vp.w, height: vp.h, deviceScaleFactor: 2 });
      await page.goto(BASE, { waitUntil: 'networkidle0', timeout: 20000 });
      // 等 fit() 的 useEffect 跑完
      await new Promise((r) => setTimeout(r, 900));

      // ── 必须先往「悬着的事」里塞几条真实数据，否则 R9 永远测不出来 ──
      // 空列表时 scrollHeight === clientHeight，任何内滚动都看不出来。
      // 这一步曾经让我以为 R9 检查是好的，其实它从没真正跑过。
      await page.evaluate(async () => {
        const add = async (title) => {
          const btn = document.querySelector('.le-add');
          if (!btn) return;
          btn.click();
          await new Promise((r) => setTimeout(r, 60));
          const input = document.querySelector('.le-input');
          if (!input) return;
          const setter = Object.getOwnPropertyDescriptor(
            window.HTMLInputElement.prototype,
            'value',
          ).set;
          setter.call(input, title);
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
          await new Promise((r) => setTimeout(r, 120));
        };
        for (const t of ['检查用例一', '检查用例二', '检查用例三']) await add(t);
      });
      await new Promise((r) => setTimeout(r, 500));

      const m = await page.evaluate(() => {
        const q = (s) => document.querySelector(s);
        const name = q('.k-top-name');
        const send = q('.k-build-send');
        const main = q('.le-main');
        const strip = q('.k-progress-strip');
        const fill = q('.kbar-fill');
        const bar = q('.kbar');
        const label = q('.k-progress-strip-label');
        const val = q('.k-progress-strip-val');
        return {
          pageH: document.body.scrollHeight,
          vp: innerHeight,
          // R11 用的原始数值
          nameScroll: name ? name.scrollWidth : null,
          nameClient: name ? name.clientWidth : null,
          sendBottom: send ? send.getBoundingClientRect().bottom : null,
          // R9：主屏区块不许自己内滚
          leScroll: main ? main.scrollHeight : null,
          leClient: main ? main.clientHeight : null,
          // R11：进度条实际填充比例 vs 文字百分比
          fillPct:
            fill && bar
              ? Math.round(
                  (fill.getBoundingClientRect().width / bar.getBoundingClientRect().width) * 100,
                )
              : null,
          ariaPct: bar ? Number(bar.getAttribute('aria-valuenow')) : null,
          valText: val ? val.textContent : null,
          labelText: label ? label.textContent : null,
          // 底部安全区：iPhone Home 横条约 34px，最底下的按钮必须在它上面
          ghostBottom: (() => {
            const el = document.querySelector('.k-btn-ghost');
            return el ? el.getBoundingClientRect().bottom : null;
          })(),
          // R10：同屏有几个「大实底」按钮（宽 > 80 且不是透明底）
          bigSolid: Array.from(document.querySelectorAll('button')).filter((b) => {
            const r = b.getBoundingClientRect();
            const cs = getComputedStyle(b);
            const bg = cs.backgroundColor;
            const transparent = bg === 'transparent' || /rgba\(0,\s*0,\s*0,\s*0\)/.test(bg);
            return r.width > 80 && r.height > 30 && !transparent;
          }).length,
        };
      });

      // ── R11：项目名必须完整显示，不许截断 ──
      if (m.nameScroll !== null && m.nameScroll > m.nameClient + 1) {
        bad('R11', `${vp.name}: 顶栏项目名被截断（需 ${m.nameScroll}px，只有 ${m.nameClient}px）`);
      }

      // ── R11：整页不许超出一屏（主操作被顶出去就等于藏起来） ──
      if (m.pageH > m.vp + 2) {
        bad('R11', `${vp.name}: 页面高 ${m.pageH}px > 视口 ${m.vp}px，底部内容被推出屏幕`);
      }
      if (m.sendBottom !== null && m.sendBottom > m.vp + 2) {
        bad('R11', `${vp.name}: 「加盖」按钮底部 ${Math.round(m.sendBottom)}px 在视口外`);
      }

      // ── R9：悬着的事不许自己内滚，也不许限高藏内容 ──
      if (m.leScroll !== null && m.leClient !== null && m.leScroll > m.leClient + 2) {
        bad('R9', `${vp.name}: 「悬着的事」内部滚动（内容 ${m.leScroll}px，可视 ${m.leClient}px）——有内容看不见`);
      }

      // ── R11：进度条视觉比例必须和它自己声明的数字一致 ──
      // 容差 6 太松了：实测看到 69% 而声明 80%（差 11）时它居然报「通过」，
      // 于是这个真实的 R11 违规在自检里活了很久，是我手动量 DOM 才发现的。
      // 容差收紧到 2：像素风描边会让填充差 1–2px，
      // 但百分比不该差 2 个点以上 —— 差更多就说明分子分母不是同一把尺子。
      if (m.fillPct !== null && m.ariaPct !== null && Math.abs(m.fillPct - m.ariaPct) > 2) {
        bad(
          'R11',
          `${vp.name}: 进度条视觉 ${m.fillPct}% 与声明 ${m.ariaPct}% 不一致（容差 2）`,
        );
      }
      // 文字里的百分比必须等于 aria 值
      if (m.valText && m.ariaPct !== null) {
        const shown = Number(m.valText.replace('%', ''));
        if (Math.abs(shown - m.ariaPct) > 1) {
          bad('R11', `${vp.name}: 文字写 ${m.valText}，进度条却是 ${m.ariaPct}%`);
        }
      }

      // ── R11：底部必须让出安全区（Home 横条 34px） ──
      // 实测「封顶 · 完工」曾经落在 787px、视口 812px，只剩 25px，
      // 真机上会被横条盖住；CDP 模拟没有刘海，所以只能靠这个 34px 余量守。
      if (m.ghostBottom !== null && m.ghostBottom > m.vp - 34) {
        bad(
          'R11',
          `${vp.name}: 底部按钮距屏幕底只有 ${Math.round(m.vp - m.ghostBottom)}px，不足 34px 安全区`,
        );
      }

      // ── R10：一屏只允许一个主按钮 ──
      if (m.bigSolid > 1) {
        bad('R10', `${vp.name}: 同屏有 ${m.bigSolid} 个大实底按钮，主次不唯一`);
      }

      console.log(`  ${vp.name.padEnd(16)} ${vp.w}×${vp.h}  页高 ${m.pageH}  进度 ${m.valText}  ${m.labelText?.slice(0, 24)}`);
      await page.close();
    }
  } finally {
    await browser.close();
  }

  if (fails.length) {
    console.error('\n✗ 布局自检失败：');
    for (const f of fails) console.error('   ' + f);
    process.exit(1);
  }
  console.log('\n✓ 布局自检通过（R9 首屏不藏内容 / R10 主按钮唯一 / R11 数字口径一致）');
}

if (!existsSync(join(ROOT, 'src'))) {
  console.error('找不到 src/，请在项目根目录运行');
  process.exit(1);
}

main().catch((e) => {
  console.error('布局自检运行失败：', e.message);
  process.exit(1);
});

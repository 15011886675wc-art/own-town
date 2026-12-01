# Own Town

> 把每天做的事盖成楼。做完的住进小镇，没做完的一直在镇子上等你。

**当前状态：已上线，可装到手机主屏使用。**

🔗 **https://15011886675wc-art.github.io/own-town/**

数据存在这台设备的浏览器里，关掉再开还在；断网也能打开。没有账户、没有订阅、没有云同步、没有任何网络上传。

---

## 快速开始

```bash
npm install
npm run dev       # 开发服务器（不注册 service worker）
npm run preview   # 生产预览 —— 离线能力和安装提示只在这里能测
```

## 校验

```bash
npm run check        # 约束自检：扫源码，命中红线即失败
npm run check:layout # 布局自检：三档手机视口量 R9/R10/R11
npm run test         # 逻辑测试：320 项
npm run verify       # 以上全部 + 构建
```

---

## 这一版的核心：数据不丢

在此之前，这个应用关掉就清空。对 ADHD 用户来说，这意味着**不敢往里放真正重要的事**，于是它永远停在「试试看」的阶段。

现在：

| 能力 | 做法 | 验证 |
| --- | --- | --- |
| 数据留存 | `localStorage`，键 `own-town/v1`，启动同步读、变更防抖 400ms 写 | 关掉重开，待办/楼层/进度全在 |
| 离线可用 | 手写 service worker（`public/sw.js`），HTML/JS/CSS 走 stale-while-revalidate | 断网刷新，页面正常渲染且数据完整 |
| 装到主屏 | `manifest.webmanifest` + 192/512 图标 + `beforeinstallprompt` | 数据面板显示「装到主屏幕」按钮 |
| 不白屏 | `ErrorBoundary` + 存档逐字段校验 | 8 种损坏存档全部正常渲染 |
| 能带走 | 导出 Markdown（给人看）/ JSON（给应用读回来）/ 导入恢复 | 导出 140B 文件，导入后数据完整还原 |

**为什么要 ErrorBoundary**：存档来自 localStorage，可能被任何东西改坏。任何一处坏数据导致渲染抛异常，React 会卸掉整棵树，用户看到一片空白——而数据可能一字没丢。所以宁可停在一个「说得清 + 能导出原始数据」的界面。

**为什么必须导出 + 导入配套**：只有导出没有导入，那份备份只能把数据救出来，接不回去——用户换设备还得照着手打一遍。

---

## 六个区域

| 区域 | 做什么 | 关键实现 |
| --- | --- | --- |
| **小镇**（主屏） | 一栋正在盖的楼 + 悬着的事 | 进度按档位区间算，不按 30 层满算 |
| **图书馆** | 自然语言检索知识，术语点击即解释 | 只有 `authState === 'granted' && permissions.read` 的源，条目才可见可检索 |
| **工坊** | 一句自然语言发起任务，执行前披露将读取哪些源 | 状态机 `queued → running → done/failed/stopped`；`停止` 真实改写状态并冻结进度 |
| **档案馆** | 报告与历史成果 | 每份报告强制携带 `taskId` / `generatedAt` / `sourceIds`，可导出 Markdown |
| **设备区** | 仅占位 | 零控制按钮、零在线指示；`lastVerifiedAt` 恒为 `null` |
| **控制中心** | 权限矩阵、审计日志、数据导出 | 读/写/执行三列分开；导出 JSON + Markdown，无任何限制 |

## 悬着的事

对 ADHD 用户，**看不见 = 不存在**。所以：

- 这条带子常驻主屏进度条下方，不设关闭、不内滚动、不藏进菜单（CONSTRAINTS R9）
- 只显示挂得最久的那一件 —— 显示「你有 12 件事」只会制造压迫感导致用户关掉页面
- 三动作固定为「碰一下 / 做完 / 划掉」：碰一下刷新时间戳，让「还没忘」这件事本身可记录
- 空手时不显示空白，说「手上是干净的」

## 五条工程决定

**1. 设备模型里没有 `online` 字段。**

`authState`（授权状态）和「是否在线」是两个正交概念。MVP 阶段根本不引入后者，`lastVerifiedAt` 恒为 `null`，UI 显示"从未验证"。将来接入真实设备时，往 `lastVerifiedAt` 填真值即可，渲染逻辑不用改——不是靠承诺不显示假状态，是靠字段不存在。

**2. 所有状态变化集中在 `src/data/store.ts` 的纯函数 reducer 里。**

UI 只渲染和派发。所以"停止任务真的改状态"这件事可以被 `scripts/logic.test.ts` 直接验证，而不是靠肉眼点一遍。

**3. 待办时间用真实时间，不用模拟时钟。**

这条踩过坑：模拟时钟的起点是固定的，持久化装载时要校准到真实现在。如果待办用的是模拟时钟，校准后刚记的事会立刻显示成「5 天没碰」。测试 `[20j]` 守住这条。

**4. 存档合并必须逐字段，不能只做顶层 spread。**

`{ ...base, ...saved }` 只能保住「saved 里没有的顶层键」，保不住「saved 里有的嵌套对象」缺的字段。`project: { stage: 'idle' }` 会整体覆盖掉 `base.project` 的 `id` 和 `floors`，UI 第一步读 `floors.length` 就抛异常 → 白屏。测试 `[20k]` 守住这条。

**5. 撤销授权是「消失」而不是「灰掉」。**

用户点撤销，条目立即从图书馆检索结果中移除，而不是变成禁用的灰卡片。撤销同时把三档权限一并归零；恢复时只还原读取。

## 像素画布的四条经验

`src/components/BuildCanvas.tsx` 里全部是 `fillRect`，每条规则都是画错之后改出来的：

1. **逻辑分辨率先小再放大。** 180×130 的画布用 CSS 放大 + `image-rendering: pixelated`，比在大尺寸上画小方块更稳。
2. **塔吊要有塔头、拉杆、承台。** 少了这三样，横臂就是硬顶在杆子上，受力不成立，一眼看假。拉杆必须用 Bresenham 画连续实线——按 `t` 步长取点会断成虚线，被读成"标注线"而不是钢丝绳。
3. **语义方向不能反。** 档案馆最初用"档案柜"轮廓，被读成垃圾桶（归档=丢弃的反向隐喻），改成文件夹。吊钩必须明显悬空，贴着屋面会被读成"压在上面"。
4. **施工态与完工态不能混。** 未封顶时窗只是黑洞口，封顶后才装玻璃并点亮。

**图标里的暗窗必须比背景亮**（`#8a8272` 而非背景同值），否则楼体读作「墙被打了个洞」，体量感消失。

## 目录

```
src/
  data/
    types.ts     数据模型（含 Device 无 online 字段的注释说明）
    seed.ts      初始状态
    store.ts     纯函数 reducer + 检索 + 导出（无 React 依赖，可直达测试）
    persist.ts   存档：读/写/校验/统计/清空
    pwa.ts       registerSW / watchInstall
    AppCtx.tsx   React 上下文 + 自动推进定时器
  scene/
    loose.ts     悬着的事：digest / prioritize / heat / daysSince
    review.ts    回看摘要
  components/
    LooseStrip.tsx    主屏常驻「悬着的事」带子
    DataPanel.tsx     数据面板：在哪、多大、备份、装到主屏、清空
    ErrorBoundary.tsx 白屏兜底 + 原始数据导出
    TownMap.tsx / BuildCanvas.tsx / ...
  lib/download.ts    浏览器下载，纯前端
public/
  sw.js              手写 service worker
  manifest.webmanifest
  icon-192.png / icon-512.png
scripts/
  check-constraints.mjs   约束自检（红线词表 + 结构检查）
  check-layout.mjs        布局自检（三档视口量 R9/R10/R11）
  logic.test.ts           320 项逻辑断言
CONSTRAINTS.md            最高约束，任何改动与它冲突以它为准
```

## 部署

托管在 **GitHub Pages**，推送到 `main` 自动部署（`.github/workflows/deploy.yml`）。

```
https://15011886675wc-art.github.io/own-town/
```

工作流做三件事，任何一步失败就不上线：跑约束自检 + 320 项逻辑测试 → 用 `VITE_BASE=/own-town/` 构建 → 发布 `dist`。

**为什么 base 必须可配置**：项目站点挂在 `/<仓库名>/` 子路径下。写死 `'/'` 时 `/sw.js` 会去请求 `github.io/sw.js`（整个 GitHub Pages 的根），404 —— SW 装不上、离线能力消失、图标全裂。`vite.config.ts` 从 `VITE_BASE` 环境变量取，本地默认 `/`。

**为什么 sw.js 里的路径从 `self.location` 推**：同一个文件可能部署在 `/sw.js` 也可能在 `/own-town/sw.js`。用 `new URL('./', self.location.href).pathname` 算出自己的目录，再拼缓存路径，部署到哪都对。

**为什么 SW 注册不能写 `scope: '/'`**：SW 只能控制它所在目录及以下，声明更宽的 scope 会被浏览器拒绝（就算文件找得到也注册失败）。

本地构建子路径版本：`npm run deploy`（等价于 `VITE_BASE=/own-town/ npm run build`）。

**CI 必须用 Node 22+**：测试用 `--experimental-strip-types` 直接跑 `.ts`，这个 flag 在 Node 20 上不存在，会报 `bad option: --experimental-strip-types` 直接退出。

## 已知边界

- **没有云同步。** 换设备、清浏览器数据会丢。面板里给了「导出 Markdown / JSON」作为出口，需要用户自己做。
- **GitHub Pages 在中国大陆访问可能不稳定**，且 `github.io` 域名无法在国内备案。要正经卖，得换成自己的域名 + 国内可用的托管。
- 检索是关键词全匹配，不是语义检索。
- 图书馆/工坊/档案馆仍是模拟数据（`tasks: []`，无网络请求）。真正能打动人的东西目前是「记录质量」与「悬着的事」。

---

完整约束条款见 [CONSTRAINTS.md](./CONSTRAINTS.md)。

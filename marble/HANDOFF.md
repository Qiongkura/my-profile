# 「弹弹弹珠吧」完整转接文档

> 用途：把本文交给另一个 AI，使其能在不阅读原聊天的情况下继续开发、调试、构建、部署和验收。
>
> 快照基准：Git `c93891d` + 本地未提交的 `1.2.12` 稳定性修复；微信/抖音构建 `1.2.12 · 1216-1428`，线上网页仍为 `c93891d · 1130-2330`。
>
> **最重要的边界：1.2.12 已完成源码修改、27 个自动测试、fresh build 后的微信/抖音 smoke 以及本地 `402×874` 微信环境预览；尚未上传、未提交审核、未发布、未重新部署网页，也尚未拿到任何 1.2.12 真机验收截图。本地模拟通过不等于真机已修复。**

---

## 0. 给接手 AI 的直接指令

1. 先读本文，再读当前源码和 Git 状态，不要只凭本文假定工作区没有变化。
2. 当前优先事项是验收 `1.2.12` 的真机效果，不是继续重写排行榜；`1.2.12` 目前只在本地源码、构建产物和自动测试中，未上传/未发布。若没有真机新证据，不得宣称真机已修复。
3. 排行榜最终方案是“两个域使用同一等比系数缩放 + 主域 9 参数采样”。不要退回单纯 resize、整图拉伸或固定裁剪方案。
4. 用户已经多次遇到“测试说通过，但真机仍坏”的情况。后续汇报必须分清：
   - 静态/单元测试通过；
   - 浏览器模拟通过；
   - 微信开发者工具通过；
   - 真机预览通过；
   - 审核发布后的线上版本通过。
5. 页面版本号是排查链路的一部分。每次真机截图都要带上版本、共享画布真实尺寸和缩放系数。
6. 不要擅自 `git reset --hard`、`git clean -fd`、`git checkout -- .` 或全量提交。根目录存在大量与弹珠机无关的未提交改动。
7. 不要擅自提交审核、发布、推送或重新部署；这些是对外操作，应按用户当次指令执行。
8. 不要输出、提交或复制 `.env` 中的 SSH、AppID 私密配置或其他凭据。本文中的微信 AppID 是项目公开标识，不是登录凭据。
9. 如果另一个 AI 只拿到 Git 仓库而没有当前本地工作区，注意：`marble/dist/`、`marble/docs/` 和本地预览探针仍被 Git 忽略；构建入口、自动测试与共享 harness 已在 1.2.12 改为选择性纳入版本控制。

---

## 1. 项目与环境

### 1.1 路径

- Git 仓库根目录：`I:\projects\my-profile`
- 游戏目录：`I:\projects\my-profile\marble`
- 微信构建产物：`I:\projects\my-profile\marble\dist\wx`
- 抖音构建产物：`I:\projects\my-profile\marble\dist\douyin`
- 微信开发者工具 CLI：`I:\微信web开发者工具\cli.bat`

### 1.2 Git 与线上入口

- 分支：`main`
- 远程：`https://github.com/Qiongkura/my-profile.git`
- 当前 `HEAD`：`c93891d`
- 当前 `origin/main`：`c93891d`
- 当前工作区：`1.2.12` 全部修复已实施并通过本地测试/构建验收，但**尚未 commit 或 push**；`marble/dist/` 是 fresh build 产物。
- 网页版：`https://qiongkura.xyz/marble/`
- 微信 AppID：`wxb50c82e104da0f57`

### 1.3 技术形态

- 纯 Canvas 2D，自研逻辑与物理，无第三方游戏引擎。
- 一套主源码支持：浏览器、微信小游戏、抖音小游戏。
- 主域使用 `MG` 命名空间；微信开放数据域是独立 JS 环境，不能直接读取主域的 `MG`、对象或变量。
- 主域与开放数据域通过微信消息通信。
- 逻辑宽度 `DESIGN_W = 750`，高度按屏幕比例计算，限制在 `1200～1560`。
- 物理引擎按 720 Hz 固定步长推进。60 帧时每帧 12 步，按实际帧间隔累计不足一步的时间。
- 待发珠与洞口中心齐平。倍率键上排为 ×2、×3、×4，下排为 ×5、×6。按住右侧握把下拉，375 像素宽的竖屏下约 96 像素到满力，杆头和握把跟随手指等距移动，弹簧压缩，弹珠留在托珠口。停住保持，上推减力，推回起点松手取消且不扣珠。松手后弹簧推动杆头回弹，触珠时才发射并播放撞击音。GO 同样支持下拉，行程会根据底部剩余空间缩短。GO 和键盘保留长按计时蓄力，满力停留 0.1 秒。
- 普通局进入钉区后可以在球台横划，或按 ← / → 拨球一次。拨完再触发大弹柱可以多拨一次，每球最多两次。进入洞口分隔板后不能再拨。每日挑战和演示局不开放拨球。
- 演示模式采用固定步长 `DEMO_DT = 1/60`，单帧最多补 `DEMO_MAX_STEPS = 3` 步；1.2.12 起每日挑战的整套玩法更新也使用 `1/60` 固定步长，普通模式保留真实 `dt`。

---

## 2. 当前状态总表

| 项目 | 当前事实 | 证据强度 |
|---|---|---|
| 游戏源码 | `HEAD` 和 `origin/main` 仍是 `c93891d`；`1.2.12` 全部修复都在本地工作区，尚未 commit/push | 已核对 Git |
| 弹珠机已跟踪源码 | `src/game/config.js`、`marble-game.js`、`renderer.js`、`ui.js`、`src/open-data/index.js`、`src/platform/platform.js` 有未提交修改 | `git status` |
| 自动测试 | **27 个** `tools/test-*.js` 全部通过（`MG_TEST_TARGET=src`，约 6.0s） | 本次执行 |
| 主域 smoke | 最新源码 smoke 通过；fresh build 后微信/抖音 smoke 全部通过，零异常 | 本次执行 |
| 微信构建产物 | `dist/wx` 为 `VERSION: '1.2.12'`、`BUILD_AT: '1216-1428'`，27 个测试对构建产物全部通过 | 已读取并执行 |
| 抖音构建产物 | `dist/douyin` 为 `VERSION: '1.2.12'`、`BUILD_AT: '1216-1428'`，smoke 通过 | 已读取并执行 |
| 构建同步 | `src/open-data/index.js` 与 `dist/wx/openDataContext/index.js` MD5 同为 `01caad26a50e434df503c854b16bef9c` | 已核对 |
| 微信上传 | **本次未上传**；微信后台仍停留在上一轮 `1.2.11` | 未执行 |
| 微信审核/发布 | 未提交审核、未发布 | **未完成** |
| 1.2.12 真机验收 | 尚无任何 1.2.12 真机截图 | **未完成** |
| 本地 402×874 真机环境模拟 | 锁死共享画布 `402×874` 时，单次最高/玩具球/今日挑战三个榜单分数列完整、文字不溢出、比例不压扁 | 本次浏览器验收 |
| 每日跨视口一致性 | `1280×720` 与 `430×932` 进入同一日期每日挑战，棋盘摘要均为 `fnv1a=2189925406` / 2027 字节 | 本次浏览器验收 |
| 网页部署 | 线上仍是 `c93891d · 1130-2330`，**未部署 1.2.12** | 未执行 |
| 本地预览服务 | 本次交接时 `8766` 已启动并通过浏览器访问；`8765` 未启动 | 已访问 |
| 根目录部署脚本 | `tools/deploy-ecs.mjs` 的已有未提交修改仍保留，未 commit/push | 已核对 |

---

## 3. 源码地图

| 文件 | 责任 |
|---|---|
| `marble/src/game/config.js` | 逻辑分辨率、机台参数、倍率、主题、版本号字段 |
| `marble/src/game/marble-game.js` | 游戏状态机、发射、对局、演示模式、存档、排行榜消息 |
| `marble/src/game/ui.js` | 菜单、排行榜外框、共享画布贴图、版本角标 |
| `marble/src/game/renderer.js` | 主游戏绘制 |
| `marble/src/game/board.js` | 棋盘与亮灯洞布局 |
| `marble/src/game/collection.js` | 玩具球、图鉴、装扮和解锁 |
| `marble/src/core/physics.js` | 确定性物理 |
| `marble/src/core/util.js` | 通用函数、日期 key 等 |
| `marble/src/platform/platform.js` | 平台检测、触摸、生命周期、存储、云成绩上报、开放数据域桥接 |
| `marble/src/open-data/index.js` | 微信好友榜独立开放数据域：拉取、排序、文字、滚动、缩放 |
| `marble/tools/build-minigames.js` | 本地构建微信和抖音包，注入版本，处理 BGM 分包 |
| `marble/tools/smoke-minigame.js` | 主域全流程 smoke |
| `marble/tools/viz/` | 本地排行榜和微信环境可视化验收工具 |
| 根目录 `tools/deploy-ecs.mjs` | 主站与网页版弹珠机的 ECS 增量部署 |

**修改源码后不要只改 `dist`。`dist` 是构建产物，应重新构建。**

---

## 4. 最近相关提交

```text
c93891d fix(marble): 排行榜按画布实际比例等比缩放,修分数列被裁 + 压扁
3484015 feat(marble): 排行榜页显示版本号 + 画布尺寸;主域改 9 参数采样防压扁
462e9f7 fix(marble): 排行榜文字与分数列改用自算坐标,彻底不用 textAlign/measureText
73a6479 fix(marble): 排行榜不再被压扁(画布尺寸方向搞反了)
c87f8c9 fix(marble): 排行榜文字被裁的真因 + 中途退出丢存档
6634275 fix(marble): 排行榜失败时显示真实错误码,并兜底画出自己的成绩
fb31539 fix(marble): 演示模式力度真实化 + 排行榜错误文案不再溢出
c28bfa4 feat(marble): 结算页与暂停页补上「返回主界面」
```

其中 `3484015` 的“只按声明区域裁剪采样”后来被证明仍不完整；`c93891d` 才是目前最终的等比方案。

当前工作区在 `c93891d` 之上还有一批**未提交**的 `1.2.12` 稳定性修复：奖励账本/演示隔离、每日挑战确定性、开放数据域云同步与缓存、排行榜失败保底与跨零点、测试补齐等。接手时先看 `git diff`，不要误以为仓库 HEAD 已包含这些改动。

---

## 5. 已完成的功能与修复

### 5.1 演示模式

文件：`src/game/marble-game.js`

- 三档真实蓄力：`DEMO_POWERS = [0.42, 0.7, 0.95]`。
- 每档独立轨迹表 `_demoTables`，不再让低、中、高力度共用同一结果。
- `_demoTable` 保留并集，兼容回放和旧测试。
- 每档同步建立约 6 个可达洞，建表约 39ms 的本地测量结果。
- 亮灯洞只从可达洞并集中选择，使命中由构造保证。
- 弹珠仍走真实物理，不是直接改终点。
- 固定步长解决不同刷新率和帧间隔抖动造成的轨迹漂移；演示+每日组合的选洞也使用日期玩法 RNG，不退回 `Math.random()`。
- `runIsDemo` 在开局时锁存整局来源；局内关闭菜单演示开关不会改变旧局性质。
- 演示模式不写存档、不上传排行榜、不计图鉴解锁；演示/每日局中侧边栏复访不加珠、不写 `mm_sidebar_date`，pending 保留到下一常规局发放。
- 演示局中奖只更新展示计数 `prizeBalls/giftCards`，不写权威 `prizeBallsTotal/giftCardsTotal`。

**旧错误认知：**“预测足够多就能覆盖全部 13 洞”不成立；某些洞需要极大量预测。现在不依赖这个假设。

### 5.2 中途退出和刷新丢进度

文件：`src/game/marble-game.js`

`Game.prototype.persistProgress()` 在以下路径保存：

- 切后台/onHide；
- 暂停；
- 返回主菜单；
- 对局结算。

1.2.12 起保存策略：

- 正式/每日局中奖时，玩具球和礼品卡立即且仅一次并入权威 `prizeBallsTotal/giftCardsTotal` 并落盘；演示局跳过；
- `prizeBalls/giftCards` 保留为整局展示计数，结算和续命不再清零；
- `persistProgress()` 只保存权威 Total，不再使用 `Total + 当前局`；`mm_prizes` 写入做单调取大，陈旧标签页不能覆盖更高总数；礼品卡是可消费余额，按当前余额保存，不按历史高水位回填；
- 最大单次纪录：常规模式才参与，新纪录徽章与开局快照比较；`beginRun()` 清空 `newRecord`，避免上一局状态跨局残留；
- 每日局按 `dailyKey` 记录当天最好成绩，`dailyNewRecord` 仅在正分且今天首次或超过本日旧最好时为真；0 分不标记新纪录；
- 每日局不写生涯 `bestWin/mm_bestwin`；`backToMenu()` 清除 `maxWin`、`runEarned`、`lastEarned`、`newRecord`、`dailyNewRecord`、`prizeBalls`、`giftCards`、wins/streak/bestShot/roundNewItems 等局内指标，防止每日最高单发经后续 `onHide` 泄漏到生涯纪录；
- 结算标题与每日最佳行共用锁定的 `resultDay`；跨天结算显示挑战日期，不出现“今日挑战结束”却配昨日日期；
- 总发射、总中奖、最佳连中：只增不减；
- 每局以 `runIsDemo` 锁存来源，演示/每日局中侧边栏复访不消费 pending，等待下一常规局。

主要本地 key：

```text
mm_prizes
mm_cards
mm_bestwin
mm_total_launches
mm_total_wins
mm_best_streak
mm_daily_best
mm_daily_best_key
mm_theme
mm_song
mm_mute
mm_vol_sfx
mm_vol_music
```

真机曾出现“我的纪录：最大单次 +2 · 累计玩具球 ×16”，说明该真机场景的存档链路已生效，但不能据此证明所有机型和所有退出路径都已覆盖。

### 5.3 云成绩上报

文件：`src/platform/platform.js`

三个排行榜 key：

```text
best_win       常规模式最大单次赢取
total_prizes   累计玩具球
daily_best     当天最好成绩
```

`daily_best` 的云端值不是纯数字，而是：

```text
YYYY-MM-DD|分数
```

不是当天就按 0 处理。

重要事实：

- `wx.setUserCloudStorage` 是覆盖写，不是自动取最大值。
- 1.2.12 起主域只发送完整成绩快照（单数消息类型 `syncScore`；`showRank` 也附带自身快照）；开放数据域统一执行 read-max-write，主域不再直接读写云 KV。
- 每轮先读云端，只写本地高于刚读到云端的 key；读失败绝不盲写。
- 开放数据域单 flight 合并最新快照，有界退避重试（`500/1000/2000ms`、最多 4 次尝试）也重新读取并重建 payload，避免旧 `12` 重试覆盖新 `30`；写入在途时保持 single-flight，完成后按最新快照 follow-up。
- 云 API 同步抛错也必须被捕获：读抛错保持零写并有界重试；写抛错不推进 confirmed；错误不冒泡中断消息处理。
- 每日快照带原始日期，跨天延迟消息不能冒充今天，0 分和显式空日期不上传；`daily_best` 云端值为 `YYYY-MM-DD|分数`。
- read-max-write 不是跨设备原子 CAS，只能作为 best-effort 防回退。

### 5.4 返回主界面

结算页和暂停页已补“返回主界面”。返回前先 `persistProgress()`，再清理局内统计/每日标记并重置状态，隐藏开放数据域、恢复普通模式和菜单棋盘；每日最高单发不会经 `maxWin` 泄漏到生涯统计。

### 5.5 每日挑战确定性（1.2.12）

- `CFG.daily.designH = 1334`，所有设备的每日物理场地统一为 `750×1334`，屏幕只影响显示缩放；普通局和菜单仍使用自适应高度。
- 每日与演示局的整套玩法更新使用 `1/60` 固定步长，包括物理、球龄、卡球解救、捕获、结束计时和快速点按判断；普通模式保留真实 `dt`。
- 每日玩法 RNG 与棋盘 RNG 分流，亮灯、发射抖动、演示选洞和解救冲量使用日期种子，不随屏幕尺寸或钉子数量变化。
- 每日 resize 只重算显示与背景，保留 `world/board/balls/bank/launched/litOrder`；微信/抖音已接入 `onWindowResize`。
- 旧版和新版每日棋盘不同，混合版本期间的历史每日成绩不宣称可直接比较。
- 回归证据：同一日期在 `1280×720` 与 `430×932` 视口进入每日挑战，棋盘摘要均为 `fnv1a=2189925406` / 2027 字节。

---

## 6. 好友排行榜：完整排障结论

### 6.1 浏览器显示“生涯战绩”不是好友榜被替换

文件：`src/game/ui.js`

```js
var rankLabel = game.platform.name === 'wechat' ? '好友排行' : '生涯战绩';
```

页面标题同样是平台分支：

- 微信：`好友排行 / 微信好友排行榜`
- 浏览器：`生涯战绩 / 生涯战绩看板`

浏览器没有微信开放数据域，因此显示生涯战绩是设计行为。此前用户看到 `8766` 浏览器预览后误以为好友榜被删除。

### 6.2 `game appid no privacy api permission` 的根因

这不是单纯的排行榜绘制 bug。

根因是微信小程序后台“用户隐私保护指引”默认声明“未处理任何用户信息”，导致好友数据接口没有权限。

用户后来在后台填写了好友关系、昵称/头像等声明，并补充使用规则的通知方式。随后好友数据能够拉取。

**不要重新用 `wx.authorize('scope.WxFriendInteraction')` 作为拉取前置闸门。**真机实测该 scope 在当前环境可能既不弹窗，也不产生权限记录。当前逻辑只是非阻塞尝试一次，真正数据仍直接拉取；失败时显示真实错误。

### 6.3 真机共享画布的 API 降级

真机证据表明：

- `ctx.textAlign` 写入可能无效；
- `ctx.measureText()` 可能返回垃圾值；
- 共享画布尺寸可能完全无法按代码 resize；
- 1.2.10 真机角标明确显示共享画布为 **`402×874`**。

因此不能按普通浏览器 Canvas 的假设写排行榜。

### 6.4 文字方案：完全不依赖对齐和测量 API

文件：`src/open-data/index.js`

当前使用：

- `estimateWidth()`：中文全角约 `1.0em`，半角约 `0.6em`；
- `textWidth()`：保证不会出现 NaN/0 宽；
- `drawLeft()`：直接给左起点；
- `drawCenter()`：自己算居中左起点；
- `drawRight()`：自己算 `rightX - textWidth`；
- `fillText(..., maxWidth)` 只作为超宽兜底。

分数列右边界为 `viewW - 32`，使用 `drawRight()`。

**不要改回 `textAlign='center'/'right'` + 直接给中心/右边界坐标，也不要用 `measureText` 决定布局。**

### 6.5 拉取失败、空态与限流

文件：`src/open-data/index.js`

- 拉取失败显示真实 `err.errMsg`，不再统一写“暂无好友成绩”。
- 拉取失败但主域提供了自己的正分成绩时，至少画出“我”这一行，并附错误提示。
- 全部 0 分与加载失败是不同状态。
- 同分时按昵称排序，避免名次跳动。
- 切 tab 使用 `tabOnly: true`，有缓存时只重画，不重新请求。
- 首次拉取后 5 秒节流：`FETCH_MIN_GAP = 5000`。
- 失败后 8 秒冷却：`FETCH_FAIL_GAP = 8000`。
- 这样处理真机出现过的 `meet frequency limit, please slow down`。

### 6.6 缓存、自身成绩与在途保护（1.2.12）

文件：`src/open-data/index.js`

- 好友请求在途使用 `friendFetching` 单飞保护：未回包前不并发第二发；成功/失败回调清除标志，失败并按冷却窗口重试。
- `getFriendCloudStorage` 的同步抛错用 `try/catch` 捕获，转成错误态并透传真实错误文案，不让消息处理中断。
- 行解析/排序缓存只在好友数据、自身快照或 tab 变化时失效；保存 `rowsDay`，每次 `getRows()` 校验本机日期，跨零点自动失效，昨日每日成绩不再显示为今日。
- 已有 `isSelf` 好友行时，主域权威 `selfScore` 会覆盖/并入该行（取较大值），不忽略旧行、不重复追加“我”；每日自身成绩校验日期。
- `showRank` 和 `syncScore` 都归一化自身快照；`syncScore` 到达时若榜单可见会立即重绘，**不触发好友重新拉取**。
- 头像只加载可见/部分可见行；`onload` 通过一个定时器合帧重绘，消息到达仍立即绘制；`drawImage` 只对已 ready 头像执行。
- 共享画布 `resize` 消息的宽高赋值加 `try/catch`，基础库抛错不阻断后续绘制。

---

## 7. 排行榜最终尺寸方案（最重要）

### 7.1 真机症状和根因

主域排行榜贴图框典型尺寸为 `600×520`。真机共享画布却是 `402×874`，并且代码设置成 `600×520` 不生效。

旧方案会产生两个问题：

1. 按 600 宽排版时，右侧分数约在 x=568；真实画布只有 402 宽，所以分数整列被画到画布外。
2. 主域把整个 `402×874` 拉伸到 `600×520`，横向约 ×1.49、纵向约 ×0.595，文字又矮又宽。

此前根据行距估算过 `600×875`，那只是中间推断；最终可信事实是版本角标直接读出的 **`402×874`**。

### 7.2 开放数据域：按真实画布等比缩放

文件：`src/open-data/index.js`

逻辑：

1. `TW/TH` 是主域声明的目标逻辑尺寸，通常 `600×520`。
2. 先尝试把共享画布设成目标尺寸，但允许平台拒绝。
3. 立即读回真实尺寸 `AW/AH`。
4. 计算统一比例：

```js
var k = Math.min(AW / TW, AH / TH);
if (!(k > 0) || !isFinite(k)) k = 1;

usedW = Math.round(TW * k);
usedH = Math.round(TH * k);
```

5. 用真实尺寸清屏，再设置：

```js
ctx.setTransform(1, 0, 0, 1, 0, 0);
ctx.clearRect(0, 0, AW, AH);
if (k !== 1) ctx.setTransform(k, 0, 0, k, 0, 0);
```

6. 后续所有布局仍按 `TW×TH` 逻辑坐标计算，因此完整内容都落在真实画布中。

### 7.3 主域：只采样缩放后的区域

文件：`src/game/ui.js`

```js
var kk = Math.min(sc.width / boxW, sc.height / boxH);
if (!(kk > 0) || !isFinite(kk)) kk = 1;

var sw = Math.min(sc.width, Math.round(boxW * kk));
var sh = Math.min(sc.height, Math.round(boxH * kk));

ctx.drawImage(sc, 0, 0, sw, sh, bx, by, boxW, boxH);
```

两个域各自根据同一实际尺寸和同一目标尺寸计算 `k`，不依赖额外消息同步缩放系数。

### 7.4 真机尺寸下的数值

当目标为 `600×520`、真实画布为 `402×874`：

```text
k = min(402/600, 874/520) = 0.67
usedW ≈ 402
usedH ≈ 348
主域采样 ≈ 402×348
再贴满 600×520
```

采样区域与目标框宽高比一致，因此不会压扁；分数也已通过开域缩放落入 402 宽以内。

### 7.5 不得退回的旧方案

- 不要只执行 `sharedCanvas.width = 600; sharedCanvas.height = 520` 就认为成功。
- 不要把整张共享画布用 5 参数 `drawImage` 直接拉伸。
- 不要无条件固定采样 `600×520`，因为真实宽度可能只有 402。
- 不要只修开放数据域或只修主域，两边公式必须一致。
- 不要再根据共享画布高度反推行布局；布局使用主域目标框的逻辑尺寸。

### 7.6 本地可视验收结果（1.2.12）

在 `wx-preview.html?cw=402&ch=874` 锁死共享画布下实际打开页面并点击验证：

- `1280×720` 浏览器视口：三个榜单（单次最高/玩具球榜/今日挑战）均可见，名次、头像、昵称、右侧分数完整，文字未向右溢出，比例未压扁。
- `402×874` 手机视口：同一页面重新构建并点击“好友排行”，排行榜面板与分数列完整显示，未出现拉伸或右侧裁切；右上角版本角标可读。
- 该验证属于本地降级环境模拟，仍不能替代发布后的真机截图。

---

## 8. 版本号与构建注入

### 8.1 源码与微信包

`src/game/config.js` 保持：

```js
VERSION: 'dev',
BUILD_AT: '',
```

这样浏览器直接运行源码时能明确看出不是构建产物。

`tools/build-minigames.js` 构建时注入：

```js
VERSION: '<MG_VERSION>',
BUILD_AT: '<MMDD-HHmm>'
```

当前 `dist/wx` 与 `dist/douyin`：

```text
1.2.12 · 1216-1428
```

菜单页显示版本；排行榜右上角显示版本、共享画布尺寸和比例，例如：

```text
v1.2.12 画布402×874 ×0.67
```

这个角标是后续真机验收的必要信息，不要删除。

### 8.2 网页版

根目录 `tools/deploy-ecs.mjs` 的当前本地修改会：

- 用 Git 短 SHA 注入网页 `VERSION`；
- 用当前时间注入 `BUILD_AT`；
- 按注入后的内容计算 MD5，避免错误判定“远端已最新”；
- 把变更复制到临时 stage 后打包，不直接改源码。

线上已确认：

```text
VERSION: 'c93891d'
BUILD_AT: '1130-2330'
```

**但这段部署脚本修改尚未 commit/push。**如果另一个 AI 只克隆 `c93891d`，不会自动获得该版本注入实现。

---

## 9. 测试与预览

### 9.1 全部自动测试

在 Git Bash 中运行源码行为测试和源码 smoke：

```bash
cd /i/projects/my-profile/marble
node tools/run-tests.js
node tools/smoke-minigame.js .
```

`tools/run-tests.js` 默认设置 `MG_TEST_TARGET=src`，行为测试直接加载根目录 `game.js` 与 `src`，不会因为忘记重建而误测旧 `dist`。只有明确的打包验收才在 fresh build 后运行：

```bash
MG_VERSION=1.2.12 node tools/build-minigames.js
MG_TEST_TARGET=wx node tools/run-tests.js
node tools/smoke-minigame.js dist/wx
node tools/smoke-minigame.js dist/douyin
```

最终通过数量以当次 runner 的 Summary 为准。本次 1.2.12 实测结果：

```text
node tools/run-tests.js
  Summary: 27 passed, 0 failed, 0 not run (MG_TEST_TARGET=src)

MG_TEST_TARGET=wx node tools/run-tests.js
  Summary: 27 passed, 0 failed, 0 not run

node tools/smoke-minigame.js .
  ✓ 启动、菜单、图鉴、主题、排行渲染、对局、连中、生命周期、暂停、结算、续命
  全部通过, 零异常

node tools/smoke-minigame.js dist/wx       → 全部通过, 零异常 (约 5.2 万 drawCalls)
node tools/smoke-minigame.js dist/douyin   → 全部通过, 零异常 (约 5.5 万 drawCalls)
```

当前共有 28 个测试文件。

```text
test-back-home.js
test-cloud-sync.js
test-daily-boards.js
test-daily-determinism.js
test-demo-framerate.js
test-demo-mode.js
test-demo-natural.js
test-demo-power.js
test-demo-table.js
test-marble-feel.js
test-menu-demo-entry.js
test-menu-layout.js
test-music-resume.js
test-open-rank.js
test-persist.js
test-rank-aspect.js
test-rank-auth.js
test-rank-blit.js
test-rank-overflow.js
test-rank-render-cache.js
test-rank-resize-fail.js
test-rank-scale.js
test-rank-tabs.js
test-rank-throttle.js
test-reward-ledger.js
test-streak-daily-replay.js
test-tier-lock.js
test-version-tag.js
```

1.2.12 新增/补强的回归覆盖：

- `test-cloud-sync.js`：11 组；read-max-write、读失败零写、有界退避、single-flight、旧重试失效、每日日期规则、同步抛错、`showRank` 重试云同步。
- `test-reward-ledger.js`：奖励结算显示、续命、礼品卡余额、跨天标题、每日不写生涯 best、`newRecord` 清空、0 分不标新纪录、演示/每日侧边栏不消费 pending。
- `test-daily-determinism.js`：棋盘/玩法 RNG 分流、30/60/120Hz 蓄力输入一致、演示+每日选洞随机源。
- `test-rank-render-cache.js`：行缓存失效点、可见头像加载与合帧、已有 `isSelf` 行合并、`syncScore` 实时刷新不拉好友、跨零点缓存失效。
- `test-rank-throttle.js`：A–J 组，包含在途好友请求不并发、冷却计时、同步抛错捕获与真实错误显示。
- `test-rank-resize-fail.js`：修正采样公式与 `600×300` 画布期望 `346×300` 下采样。
- `test-rank-tabs.js`：切 tab 必须 `tabOnly` 重画，不重新拉好友。
- `test-persist.js`：旧日期每日成绩仍按日期保留，不显示成今日由其他测试覆盖。

排行榜重点测试：

- `test-rank-overflow.js`：文字不依赖错误字宽，长提示与右对齐分数不互相误伤。
- `test-rank-aspect.js`：尺寸/宽高比回归。
- `test-rank-resize-fail.js`：共享画布 resize 不生效的场景。
- `test-rank-scale.js`：`402×874` 锁死画布、`k≈0.67`、内容不出界、分数列存在、两域公式一致。
- `test-rank-blit.js`：真实执行 `renderRank` 并拦截 `drawImage` 参数。
- `test-rank-throttle.js`：切 tab 和冷却期不重复拉取。

`test-rank-blit.js` 当前采样契约：

| 共享画布 | 期望采样 |
|---|---|
| `402×874` | `402×348` |
| `600×520` | `600×520` |
| `900×520` | `600×520` |
| `300×260` | `300×260` |

**测试曾出现“假绿”。**新增或修改测试时，要确认旧错误实现确实会失败，不要只写一个任何实现都能通过的断言。

### 9.2 本地完整微信环境预览

本次已启动 `8766` 并通过浏览器实际访问验收；若下次交接时已停止，重新启动：

```bash
cd /i/projects/my-profile/marble
node tools/viz/serve-root.cjs
```

打开：

```text
http://127.0.0.1:8766/tools/viz/wx-preview.html?cw=402&ch=874
```

该预览默认：

- 锁死共享画布尺寸，模拟真机无法 resize；
- `textAlign` 写入无效；
- `measureText` 返回垃圾值；
- 提供好友数据、触摸、存储、音频、分包等 wx API mock。

可用 `&lock=0` 关闭尺寸锁，但调真机问题时应保持默认锁定。

实现注意：

- 第一次 `wx.createCanvas()` 必须返回页面 `#game`，否则主画面画到离屏画布，页面黑屏。
- 开放数据域脚本必须在主域启动后加载，否则平台可能误判为 browser。

### 9.3 排行榜专用对比预览

需要时启动：

```bash
cd /i/projects/my-profile/marble
node tools/viz/serve.cjs
```

默认端口 `8765`，入口为 `tools/viz/frame.html`。本次未启动该对比服务；`8766` 的微信环境预览已实际使用。

相关本地文件：

```text
tools/viz/frame.html
tools/viz/compare.html
tools/viz/wx-preview.html
tools/viz/old-open-data.js
tools/viz/old127.js
tools/viz/README.md
```

旧版本文件用于新旧对比，不是当前生产源码。

---

## 10. 微信构建、上传、发布

### 10.1 构建

Git Bash 示例：

```bash
cd /i/projects/my-profile/marble
MG_VERSION=1.2.12 node tools/build-minigames.js
```

PowerShell 示例：

```powershell
Set-Location I:\projects\my-profile\marble
$env:MG_VERSION = '1.2.12'
node tools\build-minigames.js
```

注意：

- 版本号只是示例，实际使用下一个真实版本。
- 构建会重建 `dist/wx` 和 `dist/douyin`。
- 脚本需要 ffmpeg；可用 `FFMPEG` 环境变量覆盖默认路径。
- 主包和两个 BGM 分包都有 4MB 限制，构建脚本会检查。
- 脚本会推进构建文件 mtime，避免微信开发者工具秒级缓存导致“磁盘新代码、预览旧代码”。

构建后至少核对：

```bash
grep -n "VERSION:\|BUILD_AT:" dist/wx/src/game/config.js
md5sum src/open-data/index.js dist/wx/openDataContext/index.js
node tools/smoke-minigame.js
```

### 10.2 上传

微信开发者工具 CLI 位于：

```text
I:\微信web开发者工具\cli.bat
```

上传项目目录为 `dist/wx`。使用 CLI 上传时传与构建一致的版本号和清晰的版本描述。

**上传只把包放进后台版本管理。**之后仍需用户在微信后台提交审核、审核通过后发布。没有后台结果就不能说已经上线。

### 10.3 1.2.12 当前验收状态

已完成：

- 源码稳定性修复与 27 个测试补齐；
- 源码测试 27/27、微信 dist 测试 27/27；
- `MG_VERSION=1.2.12 node tools/build-minigames.js` fresh build，`dist/wx` 与 `dist/douyin` 均注入 `1.2.12 · 1216-1428`；
- `src/open-data/index.js` 与 `dist/wx/openDataContext/index.js` MD5 一致；
- 双平台 dist smoke 全部通过，零异常；
- `402×874` 锁死画布的本地微信环境预览：三个榜单、文字/分数列、比例、跨视口每日棋盘均通过。

未完成：

- **未上传**微信/抖音后台；
- **未提交审核、未发布、未部署网页**；
- 用户拿到新包后的真机截图验收；
- 真机三个 tab、滚动、反复切换、退出重进、跨零点等完整验收。

---

## 11. 网页部署

从仓库根目录执行：

```bash
cd /i/projects/my-profile
node tools/deploy-ecs.mjs
```

脚本：

- 读取根目录 `.env` 的 `DEPLOY_HOST` 等配置；
- 默认站点目录 `/www/wwwroot/my-profile`；
- 默认弹珠目录 `/www/wwwroot/marble-machine`；
- 对比本地/远端 MD5，只同步变化文件；
- 同步主站和弹珠网页版；
- 当前本地版本会注入 Git SHA 和构建时间。

**本轮 1.2.12 未运行部署脚本**：线上网页仍是 `c93891d · 1130-2330`。此外 `tools/deploy-ecs.mjs` 的版本注入修改仍未 commit/push。

不要把 `.env` 内容写进日志、文档或 Git。

### `publish.cmd` 警告

根目录 `publish.cmd` 会依次：

1. bump 静态资源版本；
2. `git add -A`；
3. 用 `Update site` 提交；
4. push；
5. ECS 部署。

当前工作区存在许多未提交的主站文件，**不要不经检查直接运行 `publish.cmd`**，否则会把所有改动一次性提交。最近更新弹珠机时只运行了定向部署，没有运行完整 `publish.cmd`，也没有更新主页介绍文案。

---

## 12. 当前工作区卫生

当前 `git status --short`（仓库根目录）：

```text
 M .gitignore
 M 404.html
 M README.md
 M fonts/inter-400.woff2
 M fonts/inter-600.woff2
 M fonts/noto-400.woff2
 M fonts/noto-600.woff2
 M hidden.html
 M index.html
 M marble/src/game/config.js
 M marble/src/game/marble-game.js
 M marble/src/game/renderer.js
 M marble/src/game/ui.js
 M marble/src/open-data/index.js
 M marble/src/platform/platform.js
 M portfolio/index.html
 M script.js
 M styles.css
 M tools/deploy-ecs.mjs
 M tools/make-fonts.py
?? .gitattributes
?? assets/audiotransfer.webp
?? assets/marble-game.webp
?? assets/og-cover.jpg
?? fonts/jbmono-400.woff2
?? fonts/jbmono-500.woff2
?? fonts/jbmono-600.woff2
?? marble/HANDOFF.md
?? marble/game.js
?? marble/tools/
```

其中：

- `marble/` 下的 6 个已跟踪源码文件是 `1.2.12` 稳定性修复，尚未 commit/push。
- `marble/game.js`、`marble/tools/`（选择性白名单）与 `marble/HANDOFF.md` 是本次新增、尚未提交；`marble/tools/` 中只有构建入口、测试入口和测试被 `.gitignore` 放行，`tools/viz/` 等本地探针仍忽略。
- `.gitignore` 的本轮修改只是放行 `marble/game.js` 与必要测试/构建工具，尚未提交。
- `tools/deploy-ecs.mjs` 的已有网页版本注入修改尚未提交，本轮未再改动。
- 其他主站改动不能假定都属于弹珠机任务，也不要擅自还原或提交。
- `marble/dist/` 为 fresh build 产物，被忽略，不在 Git 中。

### Git 忽略规则

根目录 `.gitignore` 包含：

```text
marble/dist/
marble/docs/
marble/assets/bgm/*.wav
marble/assets/bgm/README.txt
marble/assets/sounds/
marble/game.json
marble/project.config.json
.env
.env.*

marble/tools/*
!marble/tools/build-minigames.js
!marble/tools/smoke-minigame.js
!marble/tools/run-tests.js
!marble/tools/test-target.js
!marble/tools/test-*.js
```

所以：

- 自动测试、构建脚本和共享 harness 已通过 `.gitignore` 白名单放行，但当前仍是未提交文件；预览工具和其他本地探针仍默认忽略。
- 微信/抖音构建产物不在 Git 里。
- 如果交接给另一台机器，除了仓库还要单独交接这些本地工具，或者有意识地调整忽略规则并审核后提交。
- 根目录 `tools/deploy-ecs.mjs` 与 `marble/tools/` 不是同一目录，前者不受 `marble/tools/` 规则影响。

---

## 13. 真机验收清单

拿到 `1.2.12`（需先由用户上传/发布）或之后版本的真机后，按以下顺序验收并保留截图：

1. **版本**
   - 菜单页显示目标版本。
   - 排行榜右上角显示同一个目标版本，不是 `dev`、旧版或 `unversioned`。
2. **尺寸证据**
   - 记录右上角“画布宽×高”和 `×k`。
   - 若仍是 `402×874`，典型目标框下应约为 `×0.67`。
3. **最高单次榜**
   - 名次、头像占位/头像、昵称、右侧 `+N 颗` 全部可见。
   - 分数不能整列消失。
4. **比例**
   - 行高正常，文字不能又矮又宽。
   - 排行榜内容不能被九行压成一小团。
5. **其余 tab**
   - 累计玩具球、今日榜正常。
   - 反复切换不重新频繁拉取，不出现 `meet frequency limit`。
6. **失败态**
   - 若拉取失败，要显示真实错误，不得伪装成“暂无好友成绩”。
   - 若自己有正分，至少应出现“我”这一行及错误提示。
7. **滚动**
   - 超过一屏时滚动不越界，分数和昵称仍不出框。
8. **存档**
   - 中奖后切后台/回菜单/暂停再重进，玩具球、图鉴、最高成绩不回退。
   - 结算后重复保存不能把同一批奖励翻倍。
9. **上报**
   - 低分或另一台设备的低本地值不能覆盖云端更高历史成绩。
   - 今日榜跨天后不把昨天成绩当今天成绩。

真机验收汇报建议格式：

```text
版本：
设备/微信版本/基础库：
排行榜右上角画布与 k：
最高单次榜：通过/失败（截图）
累计玩具球：通过/失败（截图）
今日榜：通过/失败（截图）
反复切 tab：是否限流
存档：通过/失败
仍存在的问题：
```

---

## 14. 推荐下一步

### 首选：先验收，不继续重写

1. 本工作区当前 `HEAD` 仍是 `c93891d`，`1.2.12` 改动未 commit/push、未上传、未审核、未发布、未部署；若用户要求上线，再按第 10/11 节执行。
2. 由用户先确认 `1.2.12` 构建包已上传、提交审核并发布（或提供真机预览包）。
3. 在真机打开排行榜，提供包含右上角版本/画布/k 的截图。
4. 对照第 13 节验收。
5. 如果仍坏，先依据新截图定位，不要退回旧方案或凭猜测量尺寸。

### 若用户要求整理代码

1. 单独审查 `marble/` 下 `1.2.12` 的 6 个已跟踪源码改动与新增的 `game.js`、`tools/`、`HANDOFF.md`。
2. 单独审查根目录 `tools/deploy-ecs.mjs` 的未提交修改；不要与弹珠机改动混在一起提交。
3. 单独决定是否提交 `marble/HANDOFF.md`。
4. 决定是否把 `marble/tools/` 白名单中的构建/测试文件纳入提交；不要直接 `git add -A`。
5. 主站其他未提交改动保持独立处理。

### 若需要继续本地演示

重启 `8766` 的 `serve-root.cjs`，使用锁死 `402×874` 的微信环境预览。不要假定旧服务仍在运行。

---

## 15. 后续可选性能项（不在本轮 1.2.12 稳定性验收内）

以下审查建议当前仍保留为可选优化，不要误以为本轮已经完成：

- 分享卡片截图仍通过 `captureShareCard()` 在结算/续命/中奖等关键点同步调用 `toTempFilePathSync`，尚未做节流/异步化/脏缓存；
- BGM 仍沿用现有分包按需加载加后台静默预载策略，没有新增启动空闲时机调度；
- 菜单/图鉴/暂停等静态页仍主要依赖已有背景烘焙与对象缓存，没有引入整页离屏快照脏标记。

这些不属于本轮 P0/P1/P2 稳定性修复与双平台验收的阻塞项；后续若要继续优化性能，应单独立项并用 smoke/真机帧率验证。

---

## 16. 一句话交接结论

当前仓库基线为 `c93891d`；工作区已实施尚未提交的 `1.2.12` 稳定性修复，并完成 27 个自动测试、fresh build 后的微信/抖音构建与双平台 smoke、以及本地锁死 `402×874` 共享画布的三个榜单和跨视口每日棋盘验证。`1.2.12` **尚未上传、未审核、未发布、未重新部署网页、未真机验收**；线上网页仍是 `c93891d · 1130-2330`。

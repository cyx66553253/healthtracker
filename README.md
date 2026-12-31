# Health（健康记录）

一个装到 iPhone 主屏幕上使用的 PWA（主屏幕名称 **Health**，猫爪图标，可爱浅色风格），部署在 Vercel。

- **切换用户**：页面最上面的小胶囊开关，可以在 **Bro**（男生头像）和 **Baby**（女生头像）之间切换，默认 Bro，选择会保存在手机上。切换时黑色 toast 会演一小段：Bro 戴上掉下来的墨镜、身边蹦出小闪电（"Bro 上线！"）；Baby 软软地弹出来左右摇、身后飘起小爱心（"Baby 驾到～"），下面随机一句趣味文案。Bro 和 Baby 的界面完全一样，所有功能都接好了，Baby 的数据都在同一张表格的第二个标签页（"Baby"）（Baby 的类别是 早餐 / 午餐 / 晚餐 / 零食，按时间自动预选：6:00–10:59 早餐、11:00–14:59 午餐、17:00–20:59 晚餐、其他时间零食；运动是 健身房 和 走路）。以后新加的接口如果 Baby 还没有，在 Baby 模式下不会发出任何请求，显示"Baby 的接口还没接上，先占个位～"。待记录的卡片、上次体重、趋势图缓存按用户分开保存（Bro 沿用原来的 key，Baby 用 `ht:baby:…`）。正在记录时不能切换，避免结果记到另一个人身上。
- **偏好设置（右上角齿轮）**：目前只有「推送 → 记录体重」。默认开启、8:30，打开后可按 15 分钟一档调时间，关掉后会记住原来的时间。第一次要点「允许通知」（iPhone 只在点按时弹授权框），之后每天到点收到 Health 的通知；当天已经记过体重就不再提醒。需要从主屏幕打开、iOS 16.4 以上。设置在手机本地（`ht:prefs`），服务器只存这台手机的推送订阅。
- **体重**：输入体重（kg，最多两位小数；输入框灰字是上一次成功记录的值，−/+ 每次 0.05 kg），点"记录体重"通过 API 写入健康表格；成功时屏幕中间弹出黑色 toast，失败时在按钮下方显示原因。
- **体重趋势**："今天的体重"右边的"趋势"小按钮，点开弹窗看体重折线图（7 天 / 30 天 / 全部）。有缓存时立刻显示上次的图，后台静默更新（右上角小标签显示"更新中 / 已是最新 / 暂时用上次的数据"）；没有缓存时显示小猫爪沿着折线走的加载动画。手指在图上滑动可以看每天的数值和比前一天的变化，最新一天挂着猫爪小牌子，最低点有标注；浅色点线是趋势线：从这段时间第一天的体重出发，按线性回归算出的斜率走到最后一天（左上角写着"趋势 每周 −0.4 kg"）；图下面写着这段时间的起始体重和现在的体重。只读，不写表格。
- **还能吃多少？**：标题右边的馋猫按钮（以家里那只奶油色长毛猫为原型），点开弹窗看今天的热量缺口和"运动一下"后的缺口。加载时筷子从饭碗里一粒粒夹米、数字像老虎机一样翻滚；结果出来后每一位数字像里程表一样滚到实际值，并折算成几碗米饭、用对比条显示锻炼多出的那一截；两张卡配有图标小标签和角落里淡淡的大图标。只读，不写表格。
- **添加运动**：和"添加食物"并排的蓝色按钮。Bro 选跑步机（爬坡跑）或哑铃弯举，Baby 选健身房（综合训练，新卡默认 300 kcal，可直接填消耗的千卡，也可每次 ±50）或走路（慢走，10 分钟起每次 ±5，按每 5 分钟 14 kcal 换算）。每种都有自己的插画（Baby 的两种是戴发带的奶油色长毛猫：健身房举哑铃、走路大步走，图片在 `public/art/`），先建运动卡，练完在卡上确认数值，再逐张点"记录"。
- **添加食物**：每顿饭先拍照建卡（没拍照就点「从相册选择」旁边的「我忘了拍照」，直接填这一餐的卡路里、点「记录食物」，生成一样的食物卡，名字是"手动记录"，图片是固定的饭碗和铅笔；类别照样自动选好，不需要备注）（选类别：早餐 / 午餐 / 其他，按时间自动选好、可手动改；可填备注），估算热量后每样食物生成一张食物卡，排在"添加食物"按钮下面等待；吃完后在每张卡上确认份数，再逐张点"记录"。待记录的卡片保存在手机本地（localStorage），关掉 App 也不会丢。点"记录"会把这张卡的热量加到表格里今天对应类别的格子上，确认写入后卡片飞走。

## 结构

```
public/            静态前端（直接由 Vercel 托管）
  index.html       页面 + iOS PWA meta
  app.js           体重：输入校验、调用 /api/weight、显示结果
  food.js          添加食物：拍照/压缩、调用 /api/food、食物卡（份数、本地保存）和记录动画
  toast.js/.css    公共组件：屏幕中间的黑色 toast（success / error / info）
  trend.js         体重趋势：调用 /api/weight-trend、本地缓存、折线图（SVG）、滑动查看和趋势线
  user.js          当前用户（Bro / Baby）、按用户分开的本地存储 key、所有 /api 请求的统一入口
  user-switch.js   页面顶部的 Bro / Baby 切换开关
  settings.js      偏好设置（齿轮）：体重提醒的开关、时间、通知授权和推送订阅
  gap.js           还能吃多少：调用 /api/calorie-gap、数字滚动、米饭碗数和对比条
  exercise.js      添加运动：选类型、运动卡（时长 / 组数、今天累计）和记录
  cards.js         食物卡和运动卡共用：排序、收起动画、写入队列
  loaders.js       "记录"按钮的加载动画（米饭冒热气 / 爬坡跑步 / 弯举练二头肌）
  styles.css       可爱浅色风格样式（始终浅色）
  sw.js            Service Worker（网络优先，离线时回退缓存；/api 不缓存）
  manifest.webmanifest
  icons/           由 scripts/gen-icons.mjs 生成
  art/             Baby 运动卡的猫咪图片（已去白底、缩到 420px 的 WebP）
api/
  weight.js        Vercel Function：POST /api/weight，转发到体重写入工作流
  food.js          Vercel Function：POST /api/food，转发到食物热量估算工作流
  food-record.js   Vercel Function：POST /api/food-record，把一张食物卡的热量累加到表格
  calorie-gap.js   Vercel Function：GET /api/calorie-gap，读取今天的热量缺口
  weight-trend.js  Vercel Function：GET /api/weight-trend，读取历史体重记录
  push.js          Vercel Function：/api/push，保存 / 删除这台手机的提醒设置，可发测试通知
  push-cron.js     Vercel Cron（每 15 分钟）：给到点的手机发体重提醒
  exercise.js      Vercel Function：POST /api/exercise，写入今天某项运动的总量
lib/
  kv.js            Upstash Redis（REST，无依赖；本地没配置时用内存）
  webpush.js       Web Push：VAPID 签名 + aes128gcm 加密，只用 node:crypto
  reminder.js      提醒的存储 key、文案、时区换算
scripts/
  gen-vapid.mjs    生成推送用的 VAPID 密钥和 CRON_SECRET（npm run push-keys）
  dev.mjs          本地开发服务器（模拟 Vercel：静态文件 + /api 路由）
  gen-icons.mjs    生成 PNG 图标（无依赖）
```

前端只调用自己的 `/api/*`，由 Vercel Function 带上 token 转发到真实 API，token 不会出现在浏览器里。

## 公共组件：toast

```js
import { toast } from './toast.js';

toast.success('记录成功', '70.5 kg');        // 粉色圆章 + 画出的对勾 + 小火花
toast.error('保存失败', '网络错误');          // 红色圆章 + 叉 + 轻微抖动
toast.info('还没保存', '记录功能还没接入');   // 灰色圆章 + i
toast.success('标题', '说明', { duration: 3000 }); // 默认 2.2 秒后消失
```

新的 toast 会替换屏幕上正在显示的那个；它不挡点击。样式在 `toast.css`，系统开启"减少动态效果"时动画会被跳过。

## API 约定

前端 → `/api/weight`（所有 `/api/*` 请求都带 `X-Health-User: bro | baby`，由 `public/user.js` 的 `api()` 统一加上）

```http
POST /api/weight
Content-Type: application/json
X-Health-User: bro

{ "weightKg": 70.5, "recordedAt": "2026-12-30T08:00:00.000Z" }
```

返回：

```json
{ "ok": true, "weightKg": 70.5, "recordedAt": "...", "requestId": "..." }
{ "ok": true, "mock": true, ... }          // 未配置 WEIGHT_API_TOKEN 时
{ "ok": false, "error": "表格没有确认写入（今天的日期行可能不存在）" }  // 失败
```

`/api/weight` → 真实 API：Alpha Intelligence 上的 "Health - Write Weight" 工作流。

```http
POST https://ai.insea.io/api/workflows/31965/run
Authorization: Bearer <WEIGHT_API_TOKEN>
Content-Type: application/json

{ "weight_kg": 70.5 }
```

工作流按新加坡日期找到健康 Google 表格第一个标签页 A 列的今天，把体重写进同一行的 B 列，回读核对后返回 `data.outputs.result`。只有 `data.status === "succeeded"` 且 `result === true` 才算写入成功。

Baby（`X-Health-User: baby`）用的是 "Health - Write Weight BB" 工作流，接口格式完全一样，写进同一张表格的**第二个标签页**：

```http
POST https://ai.insea.io/api/workflows/32006/run
Authorization: Bearer <BABY_WEIGHT_API_TOKEN>

{ "weight_kg": 50.2 }
```

`weight_kg` 为 0 时工作流不写入、返回 `result: false`，可用于安全测试。

### 食物热量

前端 → `/api/food`（multipart/form-data）：`food_photo`（前端先压缩成最长边 1280px 的 JPEG）、`note`（选填）。

```json
{ "ok": true, "foodType": "煎鸡蛋（每个）", "kcalPerServing": 90, "servings": 0.5, "note": "吃了一半", "requestId": "..." }
{ "ok": true, "mock": true, ... }          // 未配置 FOOD_API_TOKEN 时
{ "ok": false, "code": "not_food", "error": "没认出照片里的食物，换个角度再拍一张试试" }
```

`/api/food` → 真实 API：Alpha Intelligence 上的 "Health - Add Food" 工作流（只分析，不写任何地方）。

```http
POST https://ai.insea.io/api/workflows/31967/run
Authorization: Bearer <FOOD_API_TOKEN>
Content-Type: multipart/form-data

food_photo=<图片文件>, note=<备注>
```

工作流返回 `food_type`、`kcal_per_serving`（完整一份的热量）、`servings`（按照片和备注估算实际吃了几份，例如"吃了一半"为 0.5）。认不出食物时返回 `food_type: "无法识别"`、热量 0。

类别按添加时的本地时间预选：6:00–10:59 早餐，11:00–14:59 午餐，其余时间其他；存在卡片的 `meal` 字段（值为"早餐"/"午餐"/"其他"），以后接记录接口时一起提交。

食物卡上的份数初始为工作流估算的 `servings`，吃完后可在卡片上按 0.5 调整；热量 = `kcal_per_serving × 份数`，随份数实时更新。待记录的卡片（含 240px 缩略图）存在 `localStorage` 的 `ht:pendingFoods`，记录或删除后移除。

### 记录食物卡

前端 → `/api/food-record`：`{ "calories": 270, "category": "午餐" }`（calories = 卡片上显示的总热量，category 为 早餐 / 午餐 / 其他）。

`/api/food-record` → 真实 API：Alpha Intelligence 上的 "记录卡路里" 工作流。

```http
POST https://ai.insea.io/api/workflows/31972/run
Authorization: Bearer <FOOD_RECORD_API_TOKEN>
Content-Type: application/json

{ "calories": 270, "category": "午餐" }
```

工作流按新加坡日期找到第一个标签页 Record 里今天那一行，把热量**加到**对应列上（早餐 L、午餐 M、其他 N；空白按 0），回读核对后返回 `success`、`old_value`、`new_value`、`message`。`calories: 0` 只预览不写入，可用于安全测试。

Baby（`X-Health-User: baby`）用 "Health - Add Food BB" 工作流（`POST https://ai.insea.io/api/workflows/32007/run`，`Authorization: Bearer <BABY_FOOD_RECORD_API_TOKEN>`），写进 "Baby" 标签页今天那一行：早餐 J、午餐 K、晚餐 L、零食 M。类别只接受这四个，`calories: 0` 同样只预览。Baby 的食物估算用同一个 "Health - Analyze Food" 工作流（31967），只是换成她自己的 key（`BABY_FOOD_API_TOKEN`）。

因为是累加而不是覆盖，重复请求会重复计入：前端和 Vercel Function 都**不会自动重试**；超时、网络中断、5xx 或流程中断时提示"可能已经记上了，请先看一下表格"，卡片保留，由用户决定是否再点。

### 记录运动卡

前端 → `/api/exercise`：`{ "exercise": "跑步机" | "哑铃弯举", "amount": 65 }`。每张卡：跑步机按分钟（10–120，每次 ±5，新卡默认 30），哑铃弯举按组（3–60，每次 ±3，新卡默认 6）。`amount` 就是卡片上的数值，原样传给工作流，不做任何换算或累加（哑铃 12 组就传 12，跑步 55 分钟就传 55）。注意：工作流本身目前仍要求跑步机至少 30 分钟，10–25 分钟的卡会被工作流拒绝，需要在工作流里把下限改成 10。

`/api/exercise` → 真实 API：Alpha Intelligence 上的 "Add Exercise" 工作流。

```http
POST https://ai.insea.io/api/workflows/31976/run
Authorization: Bearer <EXERCISE_API_TOKEN>
Content-Type: application/json

{ "exercise": "跑步机", "amount": 65 }
```

工作流自己换算，并把今天那一行的对应格子**覆盖**成比例：跑步机 分钟 ÷ 60 写 H 列，哑铃弯举 组数 × 0.05 写 I 列（工作流 v1.2）；不合规的数量（如 25 分钟、1.5 组）在碰表格之前就被拒绝，可用于安全测试。

因为是覆盖，同一天同一种运动记了两张卡，表格里只保留后一张的数值。同样的数值重发不会重复，所以没收到确认时可以直接再点。运动卡的标签：跑步机为"有氧运动"，哑铃弯举为"重量训练"；标签旁显示估算消耗（跑步机约 6 kcal/分钟，哑铃弯举约 4.5 kcal/组），只用于展示，不写入表格。

Baby（`X-Health-User: baby`）的运动卡发 `{ "exercise": "健身房" | "走路", "amount": … }`：健身房 amount 是千卡（1–3000 的整数），走路是分钟（10 起、5 的倍数）。服务器换算成千卡后发给 "Add Exercise BB" 工作流（`POST https://ai.insea.io/api/workflows/32008/run`，`Authorization: Bearer <BABY_EXERCISE_API_TOKEN>`）：健身房 → `{ "exercise": "运动消耗", "amount": 千卡 }`，走路 → `{ "exercise": "走路消耗", "amount": 分钟 ÷ 5 × 14 }`。工作流把千卡**加到** "Baby" 标签页今天那一行（运动消耗 H、走路消耗 I），所以和食物记录一样不能自动重试，没收到确认时提示先看表格；`amount: 0` 会被工作流拒绝、不写入，可用于安全测试。

所有写表格的请求（食物记录、运动记录）都排队一个一个发，避免同时累加时丢数据，也保证运动总量在上一笔写完后再计算。

### 还能吃多少

前端 → `GET /api/calorie-gap` → 真实 API：Alpha Intelligence 上的 "Health - Check Calorie Deficit" 工作流（无输入、只读）。

```http
POST https://ai.insea.io/api/workflows/31980/run
Authorization: Bearer <CALORIE_GAP_API_TOKEN>
```

工作流读取今天那一行的 C 列（卡路里变化）：负数取绝对值作为缺口，正数或 0 返回 0；"正常锻炼"再加 250。返回 `calorie_deficit`、`calorie_deficit_with_regular_exercise`。弹窗里"约等于几碗米饭"按一碗米饭约 230 kcal 折算。热量一律显示到个位（服务器和页面都会四舍五入，表格里可能算出 1751.1999… 这样的数）。

Baby（`X-Health-User: baby`）用 "Health - Check Calorie Deficit BB" 工作流（`POST https://ai.insea.io/api/workflows/32012/run`，`Authorization: Bearer <BABY_CALORIE_GAP_API_TOKEN>`），读 "Baby" 标签页今天那一行的 C 列，返回格式一样。

### 体重趋势

前端 → `GET /api/weight-trend` → 真实 API：Alpha Intelligence 上的体重记录工作流（无输入、只读）。

```http
POST https://ai.insea.io/api/workflows/32001/run
Authorization: Bearer <WEIGHT_TREND_API_TOKEN>
```

工作流返回 `records: [{ "date": "2026-12-31", "weight_kg": 68.5 }, …]`。`/api/weight-trend` 只保留日期格式正确、体重大于 0 的记录，同一天取最后一条，按日期升序返回：

```json
{ "ok": true, "records": [{ "date": "2026-12-31", "weightKg": 68.5 }] }
```

Baby（`X-Health-User: baby`）用 "Health - Return Trend BB" 工作流（`POST https://ai.insea.io/api/workflows/32009/run`，`Authorization: Bearer <BABY_WEIGHT_TREND_API_TOKEN>`），读同一张表格的第二个标签页，返回格式完全一样。

前端把结果按用户缓存在 localStorage（Bro：`ht:weightTrend`，Baby：`ht:baby:weightTrend`）；记录体重成功后也会把这一天的新值写进缓存，下次打开趋势图马上能看到。

### 体重提醒推送

iPhone 主屏幕 App 不能自己定时弹通知，提醒走 Web Push：

1. 偏好设置里点「允许通知」→ 手机向苹果推送服务订阅，订阅连同开关、时间（`08:30`）、时区和当前用户 `POST /api/push` 存进 Upstash Redis（`ht:push:*`）。改开关 / 时间、换用户、每次打开 App 都会同步一次。
2. Vercel Cron 每 15 分钟调一次 `GET /api/push-cron`（带 `Authorization: Bearer <CRON_SECRET>`）。当地时间到了设定时间（晚到 1 小时内都算），且今天还没提醒过、这个用户今天也还没记体重（`/api/weight` 成功时会记下 `ht:push:weighed:<user>`），就发一条「该记体重啦」。订阅失效（404 / 410）会自动删除。
3. 偏好设置里的「发一条测试通知」会立刻发一条，用来确认整条链路。

## 环境变量

| 变量 | 说明 |
| --- | --- |
| `WEIGHT_API_TOKEN` | 工作流的 API key，作为 `Authorization: Bearer <token>` 发送。不设置时 `/api/weight` 进入模拟模式，只返回成功、不写入。 |
| `WEIGHT_API_URL` | 可选，覆盖默认的体重工作流地址。 |
| `BABY_WEIGHT_API_TOKEN` | Baby 的体重工作流（32006）的 API key。不设置时 Baby 记录体重进入模拟模式，不写入。 |
| `BABY_WEIGHT_API_URL` | 可选，覆盖默认的 Baby 体重工作流地址。 |
| `FOOD_API_TOKEN` | 食物热量工作流的 API key。不设置时 `/api/food` 返回模拟结果。 |
| `FOOD_API_URL` | 可选，覆盖默认的食物工作流地址。 |
| `BABY_FOOD_API_TOKEN` | Baby 估算食物用的 key（同一个 31967 工作流）。不设置时 Baby 的估算返回模拟结果。 |
| `BABY_FOOD_API_URL` | 可选，覆盖 Baby 的食物估算地址。 |
| `FOOD_RECORD_API_TOKEN` | 记录卡路里工作流的 API key。不设置时 `/api/food-record` 进入模拟模式，不写入。 |
| `FOOD_RECORD_API_URL` | 可选，覆盖默认的记录工作流地址。 |
| `BABY_FOOD_RECORD_API_TOKEN` | Baby 的记录食物工作流（32007）的 API key。不设置时进入模拟模式，不写入。 |
| `BABY_FOOD_RECORD_API_URL` | 可选，覆盖 Baby 的记录食物工作流地址。 |
| `EXERCISE_API_TOKEN` | 运动工作流的 API key。不设置时 `/api/exercise` 进入模拟模式，不写入。 |
| `EXERCISE_API_URL` | 可选，覆盖默认的运动工作流地址。 |
| `BABY_EXERCISE_API_TOKEN` | Baby 的运动工作流（32008）的 API key。不设置时进入模拟模式，不写入。 |
| `BABY_EXERCISE_API_URL` | 可选，覆盖 Baby 的运动工作流地址。 |
| `CALORIE_GAP_API_TOKEN` | 热量缺口工作流的 API key。不设置时 `/api/calorie-gap` 返回模拟数字。 |
| `CALORIE_GAP_API_URL` | 可选，覆盖默认的热量缺口工作流地址。 |
| `BABY_CALORIE_GAP_API_TOKEN` | Baby 的热量缺口工作流（32012）的 API key。不设置时返回模拟数字。 |
| `BABY_CALORIE_GAP_API_URL` | 可选，覆盖 Baby 的热量缺口工作流地址。 |
| `WEIGHT_TREND_API_TOKEN` | 体重记录工作流的 API key。不设置时 `/api/weight-trend` 返回模拟的 18 天数据。 |
| `WEIGHT_TREND_API_URL` | 可选，覆盖默认的体重记录工作流地址。 |
| `BABY_WEIGHT_TREND_API_TOKEN` | Baby 的体重趋势工作流（32009）的 API key。不设置时 Baby 的趋势图显示模拟数据。 |
| `BABY_WEIGHT_TREND_API_URL` | 可选，覆盖默认的 Baby 体重趋势工作流地址。 |

推送还需要：

| 变量 | 说明 |
| --- | --- |
| `KV_REST_API_URL` / `KV_REST_API_TOKEN` | Upstash Redis（在 Vercel Storage 里连上 `healthtracker-push` 时自动添加）。本地没有时用内存代替。 |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | 推送签名用的密钥对，`npm run push-keys` 生成。换了密钥，手机要重新点一次「允许通知」。 |
| `CRON_SECRET` | 保护 `/api/push-cron`，Vercel Cron 会自动带上。也由 `npm run push-keys` 生成。 |
| `VAPID_SUBJECT` | 可选，推送联系地址，默认是网站地址。 |

本地开发：复制 `.env.example` 为 `.env.local` 并填写。线上：Vercel → Project → Settings → Environment Variables。

## 本地运行

需要 Node 18+，没有任何 npm 依赖。

```bash
npm run dev        # http://localhost:3000
```

## 部署到 Vercel

1. 在 Vercel 导入这个 GitHub 仓库，Framework Preset 选 **Other**，不需要 Build Command。
2. `vercel.json` 已指定输出目录为 `public/`，`api/` 下的文件会自动成为 Functions。
3. 填好环境变量后重新部署。

## 安装到 iPhone

用 Safari 打开部署后的地址 → 分享 → **添加到主屏幕**。

已经添加过的话，改了图标或名称后需要先从主屏幕删除，再重新"添加到主屏幕"，iOS 才会用新的图标和名称。

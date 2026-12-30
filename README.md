# Health（健康记录）

一个装到 iPhone 主屏幕上使用的 PWA（主屏幕名称 **Health**，猫爪图标，可爱浅色风格），部署在 Vercel。

- **体重**：输入体重（kg），通过 API 写入健康表格，并根据 API 返回显示是否成功。
- **添加食物**：每顿饭先拍照建卡（可填备注），估算热量后每样食物生成一张食物卡，排在"添加食物"按钮下面等待；吃完后在每张卡上确认份数，再逐张点"记录"。待记录的卡片保存在手机本地（localStorage），关掉 App 也不会丢。保存记录的接口还没有，"记录"目前只播放动画、不会真正保存。

## 结构

```
public/            静态前端（直接由 Vercel 托管）
  index.html       页面 + iOS PWA meta
  app.js           体重：输入校验、调用 /api/weight、显示结果
  food.js          添加食物：拍照/压缩、调用 /api/food、食物卡（份数、本地保存）和记录动画
  styles.css       可爱浅色风格样式（始终浅色）
  sw.js            Service Worker（网络优先，离线时回退缓存；/api 不缓存）
  manifest.webmanifest
  icons/           由 scripts/gen-icons.mjs 生成
api/
  weight.js        Vercel Function：POST /api/weight，转发到体重写入工作流
  food.js          Vercel Function：POST /api/food，转发到食物热量估算工作流
scripts/
  dev.mjs          本地开发服务器（模拟 Vercel：静态文件 + /api 路由）
  gen-icons.mjs    生成 PNG 图标（无依赖）
```

前端只调用自己的 `/api/*`，由 Vercel Function 带上 token 转发到真实 API，token 不会出现在浏览器里。

## API 约定

前端 → `/api/weight`

```http
POST /api/weight
Content-Type: application/json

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

食物卡上的份数初始为工作流估算的 `servings`，吃完后可在卡片上按 0.5 调整；热量 = `kcal_per_serving × 份数`，随份数实时更新。待记录的卡片（含 240px 缩略图）存在 `localStorage` 的 `ht:pendingFoods`，记录或删除后移除。

"记录"按钮目前调用 `public/food.js` 里的 `recordFood()`，它只等待动画播放、返回 `saved: false`；有了记录接口后替换这个函数即可。

## 环境变量

| 变量 | 说明 |
| --- | --- |
| `WEIGHT_API_TOKEN` | 工作流的 API key，作为 `Authorization: Bearer <token>` 发送。不设置时 `/api/weight` 进入模拟模式，只返回成功、不写入。 |
| `WEIGHT_API_URL` | 可选，覆盖默认的体重工作流地址。 |
| `FOOD_API_TOKEN` | 食物热量工作流的 API key。不设置时 `/api/food` 返回模拟结果。 |
| `FOOD_API_URL` | 可选，覆盖默认的食物工作流地址。 |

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

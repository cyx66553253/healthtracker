# Health（健康记录）

一个装到 iPhone 主屏幕上使用的 PWA（主屏幕名称 **Health**，猫爪图标，可爱浅色风格），部署在 Vercel。第一个功能：输入体重（kg），通过 API 写入，并根据 API 返回显示是否成功。

## 结构

```
public/            静态前端（直接由 Vercel 托管）
  index.html       页面 + iOS PWA meta
  app.js           输入校验、调用 /api/weight、显示结果
  styles.css       可爱浅色风格样式（始终浅色）
  sw.js            Service Worker（网络优先，离线时回退缓存；/api 不缓存）
  manifest.webmanifest
  icons/           由 scripts/gen-icons.mjs 生成
api/
  weight.js        Vercel Function：POST /api/weight，转发到真实数据 API
scripts/
  dev.mjs          本地开发服务器（模拟 Vercel：静态文件 + /api 路由）
  gen-icons.mjs    生成 PNG 图标（无依赖）
```

前端只调用自己的 `/api/weight`，由 Vercel Function 带上 token 转发到真实 API，token 不会出现在浏览器里。

## API 约定

前端 → `/api/weight`

```http
POST /api/weight
Content-Type: application/json

{ "weightKg": 70.5, "recordedAt": "2026-12-30T08:00:00.000Z" }
```

返回：

```json
{ "ok": true, "weightKg": 70.5, "recordedAt": "...", "upstream": { } }
{ "ok": true, "mock": true, ... }          // 未配置 WEIGHT_API_URL 时
{ "ok": false, "error": "数据接口返回 500" }  // 失败
```

`/api/weight` → 真实 API 的请求格式在 `api/weight.js` 的 `buildUpstreamRequest()` 里，拿到真实 API 文档后只需改这一个函数。

## 环境变量

| 变量 | 说明 |
| --- | --- |
| `WEIGHT_API_URL` | 真实写入接口地址。不设置时 `/api/weight` 进入模拟模式，只返回成功、不写入。 |
| `WEIGHT_API_TOKEN` | 可选，作为 `Authorization: Bearer <token>` 发送。 |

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

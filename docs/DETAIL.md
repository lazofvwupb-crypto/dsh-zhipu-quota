# 实现说明

## 结构

```
index.js           宿主半：注册 /zhipu-quota 路由，持有 Key，代发请求
client.js          客户端半：注册 sidebar.panellist 条目 + main 面板
cordis.patch.yml   bundle 层：插入 { id: zhipu-quota, name: dsh-zhipu-quota }
locale/*.json      插件列表里的标题与描述
```

## 为什么宿主半自己写 HTTP/1.1

Node 的全局 `fetch` 不读 `HTTP(S)_PROXY`，而这台机器访问 `open.bigmodel.cn` 常常只有经 Clash 才能通。所以 `index.js` 里是一段手写的最小 HTTP/1.1 GET：

1. `openTls()` 直连 `open.bigmodel.cn:443`；
2. 直连失败时 `openTunnel()` 先向代理发 `CONNECT`，再在隧道上跑同一个 TLS 套接字；
3. 两条链路的结果都在 `preferredTransport` 里记住，下一次先试上次成功的那条。

`decodeChunked` / `parseHttpResponse` 负责把 `Transfer-Encoding: chunked` 的响应解出来。

## 路由

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/zhipu-quota/status` | Key 是否已配置、掩码、采样文件路径 |
| GET | `/zhipu-quota/overview` | 账户报告 + 资源包 + 限额 + 实测速度 |
| POST | `/zhipu-quota/key` | 写入 `ZHIPU_API_KEY` |
| DELETE | `/zhipu-quota/key` | 清除 `ZHIPU_API_KEY` |

## 采样与推算

`recordSample(totals.tokenRemaining)` 每次 `/overview` 调一次：

- 距上一采样 ≥ 3 分钟、或剩余量变化了才追加；
- 文件 `~/.dsh/zhipu-quota-history.json` 最多留 1000 条；
- 取最近 7 天样本，用首尾两点算斜率 `burned / hours`；
- `daysLeft = 剩余 tokens / 每日消耗`，余额下降为 0 时给 `Infinity`（界面显示「10 年以上」）。

## 错误口径

智谱控制台接口在 Key 无效时返回 **HTTP 200 + `{success:false, code:401}`**，所以除了看状态码还要看 `success` 字段；插件把这种情况翻译成「智谱拒绝了这个 Key（令牌已过期或验证不正确）」。

## 测试

`test-harness.mjs` 用一个假的 Cordis Context 直接调 `apply()` 注册出来的路由，覆盖：已配置 Key、无 Key、无效 Key 三条路径。运行：

```powershell
$env:ELECTRON_RUN_AS_NODE=1
& "C:\Users\31348\AppData\Local\Programs\DeepSeek Harness\DeepSeek Harness.exe" test-harness.mjs
```

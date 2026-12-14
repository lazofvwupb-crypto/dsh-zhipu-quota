# dsh-zhipu-quota · 智谱 GLM 额度

DeepSeek Harness 插件：在左栏挂一个常驻页面，把**智谱 GLM 的余额、资源包剩余量、实测消耗速度和预计可用时间**放在一屏里。

> 智谱没有公开的「用量查询」接口，也没有和 OpenRouter 那种 Provisioning Key 对应的东西。这个插件用的是开放平台网页控制台自己用的两个接口（`query-customer-account-report`、`tokenAccounts/list/my`），再由插件记录剩余额度的采样，算出一个**实测**消耗速度——所以「预计可用」那一栏头 30 分钟会显示「采样中」，之后才出数。

## 它显示什么

![智谱 GLM 额度页](docs/screenshots/01-overview.png)

| 区块 | 内容 |
| --- | --- |
| 三张头图 | **资源包剩余**（token 总量与剩余比例）、**账户余额**（可用 / 充值 / 赠送）、**预计可用**（按实测消耗推算的天数与用尽日期） |
| 资源包使用进度 | 所有 token 类资源包合起来的「已用 / 总量」进度条，以及最近到期日与倒计时 |
| 资源包（N） | 逐个列出：名称、剩余 / 总量、剩余进度条、到期倒计时、适用模型（`glm-5.3-flash`、`glm-5.3-flashx`、搜索包、图片/视频包……） |
| 账户余额 | 可用余额、充值总额、赠送总额、累计消费、今日消费、信用额度状态 |
| 消耗速度（实测） | 测量窗口与采样数、日均消耗 tokens、按此速度可用多久、预计用完日期 |
| GLM Coding Plan | 只有订阅了 Coding Plan 的账号才有：每个限额窗口的用量条与重置时间 |
| 密钥设置 | 粘贴 / 清除智谱 API Key（写进 DSH 凭据库，页面读不到明文） |

## 安装

**方式 A：本机工作区（开发者）**

```powershell
New-Item -ItemType Junction -Path "$env:USERPROFILE\.dsh\profiles\desktop\node_modules\dsh-zhipu-quota" `
  -Target "<本仓库路径>"
```

再把 `dsh-zhipu-quota` 加进 `~/.dsh/profiles/desktop/package.json` 的 `dsh.profile.bundles`，重启 DSH 或在「插件」页刷新。

**方式 B：从 Git 安装**

```bash
dsh plugin --profile desktop add git+https://github.com/lazofvwupb-crypto/dsh-zhipu-quota
```

已提交到 dsh.so 注册表（2026-12-14，条目审核中），收录后可以在 DSH 的「插件市场」里直接搜 `zhipu-quota` 安装。

## 配置

打开左栏「智谱 GLM 额度」→ 右上角「密钥设置」→ 粘贴 API Key（[bigmodel.cn/usercenter/proj-mgmt/apikeys](https://bigmodel.cn/usercenter/proj-mgmt/apikeys)）。

- Key 存进 DSH 凭据库的 `ZHIPU_API_KEY`，只由宿主进程发往 `open.bigmodel.cn`。
- 宿主进程会先直连、再走 `HTTPS_PROXY` 里的代理（部分网络只能走 Clash）。
- 页面每 60 秒自动刷新。

## 数据来源与口径

| 字段 | 接口 |
| --- | --- |
| 余额 / 充值 / 消费 | `GET https://open.bigmodel.cn/api/biz/account/query-customer-account-report`（Bearer） |
| 资源包剩余与到期 | `GET https://open.bigmodel.cn/api/biz/tokenAccounts/list/my`（Bearer） |
| Coding Plan 限额 | `GET https://open.bigmodel.cn/api/monitor/usage/quota/limit`（鉴权头不带 `Bearer`；非订阅账号返回 `当前用户不存在coding plan`，插件按「无」处理） |
| 消耗速度 | 插件自己每 3 分钟记一次 token 剩余量，写入 `~/.dsh/zhipu-quota-history.json`，用最近 7 天的样本线性推算 |

- 资源包按量纲分两类：数量级 ≥ 10000 的按 **tokens** 计（`1500万 GLM-5.3-Flash` 等），否则按 **次** 计（搜索包、图片/视频包）。
- 「预计可用」用最近 7 天窗口内的实测斜率；余额停止下降时显示「10 年以上」。
- 这些是控制台内部接口，字段可能变；插件对缺失字段一律显示 `—`，不会崩。

## 隐私

- 页面（前端）永远拿不到 Key 明文，只能拿到掩码（如 `ed63cf…UgQH`）。
- 宿主只向 `open.bigmodel.cn` 发请求，响应只保留上面列出的白名单字段。
- 采样历史只写在 `~/.dsh/zhipu-quota-history.json`（时间戳 + token 剩余量），不含 Key。

## 已知限制

- 智谱账号的「用量明细」没有公开接口，插件只能推算速度，不能回填历史日消耗（所以没有 OpenRouter 那样的 14 天柱状图）。
- Coding Plan 的 `quota/limit` 接口只在订阅账号上可用。
- 只在 web 端（桌面版 DeepSeek Harness）验证过。

## 许可

MIT。

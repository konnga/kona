# 用量看板与状态栏额度

[English](../usage-dashboard.md) · **简体中文**

Kona 将**历史消耗统计（用量看板）**与**订阅剩余额度 / 账号余额（底部状态栏）**分开呈现，均坚持基于真实本地记录或官方读数，不虚构百分比或账单。

## 用量看板

侧栏「用量」展示总 Token、预估费用、模型请求数、缓存命中率、年度热力图、每日/按小时堆叠趋势（区分非缓存输入、缓存读取、输出、缓存写入与未分类）、项目模型构成、多 Agent 协作节省估算以及工具/模型分布。

- **筛选与对比**：支持今天 / 7 天 / 30 天 / 90 天及点击热力图单日按小时钻取，支持多选来源、按项目筛选与「本机用量 / Kona 会话」范围切换，右侧显示等长上一周期环比。
- **多币种展示**：费用保留美元原值并在下方换算显示本地货币（默认跟随系统区域，可在「设置 → 通用」修改），汇率来自 Frankfurter 并带日期与 30 天离线缓存。
- **明细与自定义计价**：点击任意图表或「用量明细」可分层钻取到单条记录并直达对应会话；在「调整计价」或「设置 → 用量与价格」可为任意来源/模型映射价格表型号或自定义美元/百万 Token 单价，保存前可预览影响并重算历史预估费用（来源已上报费用优先保留）。

## 采集来源与计价规则

已接入 **42 个本地采集来源**（完整清单见 [`packages/shared/src/usage-sources.ts`](../../packages/shared/src/usage-sources.ts)）：
- **Kona 原生读取（7）**：Codex、Claude Code、Pi、DeepSeek Harness、WorkBuddy（国内/国际）、ZCode、Antigravity。
- **IDE / 编辑器与 CLI（35）**：Cursor、Trae、GitHub Copilot、Gemini CLI、OpenCode、Kimi、Qwen Code、CodeBuddy、Kiro、Cline、Roo Code、Zed、Warp、Goose、Oh My Pi、Hermes 等（移植自 MIT 许可格式适配，见 [`NOTICE.md`](../../packages/service/src/usage-adapters/NOTICE.md)）。

- **增量采集与隐私边界**：在独立受限进程中分页/分段读取（支持超过 64 MB 的大 JSONL 断点续读），SQLite 仅保存时间、来源、模型、项目、数字统计与文件指纹，**绝不写入对话正文、Prompt、API Key 或工具输出**。
- **价格目录**：内置 506 项标准文本价格快照（[`packages/service/src/usage-prices.json`](../../packages/service/src/usage-prices.json)），定时从 Models.dev 公开目录刷新有效厂商价格（不上传本地用量）；估算值仅供参考，不代表实际账单或渠道优惠。
- **统计口径**：缺失缓存分项或仅含总量的记录归入「未分类」，文本估算标为「含估算」且不混入真实缓存命中率样本，原生明细优先于 Kona 轮次统计，避免重复计数。

## 底部 Agent 状态栏（剩余额度与余额）

窗口底部状态栏展示本机已安装 Agent 的运行状态与剩余配额，点击可查看各模型组窗口、更新时间与重置时间：

| Agent | 额度 / 余额来源 |
| --- | --- |
| Codex | `app-server` `account/rateLimits/read`（ChatGPT 订阅显示剩余百分比；API 配置显示 `API`） |
| Claude Code | 原生 OAuth 凭据读取 `/api/oauth/usage`（仅订阅账号；不自动刷新凭据） |
| Antigravity | 本机 `agy -p /usage --output-format json`（CLI ≥ 1.1.11，独立读取槽不阻塞其他 Agent） |
| DeepSeek Harness | 只读官方账号 grant 或官方 API Key 读取 `api.deepseek.com/user/balance`（按原币种显示赠送与充值余额） |
| 其他 Agent | 显示执行状态与「未提供额度」 |

- **刷新与退避**：窗口前台可见时每 15 分钟轮询、切回窗口超过 5 分钟补读，失焦/最小化自动暂停，支持手动即时刷新；连续失败按 30s → 900s 指数退避（遵守服务端 `Retry-After`），过期窗口自动清除而不补造 `100%`。

# Agent Note: 本地货币换算与 DeepSeek 账号余额

Status: implemented

## Problem

用户要求用量费用按所在区域默认换算成本地货币，在设置中可以修改；同时指出 juejin 能读取 DeepSeek 赠送／充值余额，而 Kona 的 DeepSeek Harness 显示未提供额度。

## Decision

[货币主进程模块](../../../../src/main/currency.ts)使用 Electron 系统区域优先、locale 回退，结合[内置常见地区映射表](../../../../src/shared/currency.ts)选择默认币种（覆盖 Frankfurter 实际支持的 30+ 主流货币及 TWD，其余地区回退 USD）。用户可以选择自动或显式币种，原子保存到独立偏好文件，通过具名 IPC 更新所有窗口，未读取 IP 或精确位置。

[设置页](../../../../src/renderer/src/components/SettingsPage.vue)提供费用换算货币选项，[用量页](../../../../src/renderer/src/components/UsageDashboard.vue)在原始 USD 下方显示本地换算。Frankfurter 的公开 USD 参考汇率带日期，有 5 秒／1 MB 响应边界，校验后缓存；12 小时刷新门槛、失败 5 分钟重试门槛、最多 30 天缓存。不可用不制造金额，日期在设置和金额提示中可查。换算只用于显示，不改变历史 Token 或原始估价。

[DeepSeek 余额读取](../../../../src/service/agents/deepseek-balance.ts)只使用 version 1 官方 DSH grant 或官方 API Key，分别请求固定平台摘要与 API 余额端点。独立配置只用绑定账号环境；自定义 endpoint 不发官方查询，独立目录不可读时不回退其他账号。主进程只在实际需要绑定 API 配置时恢复加密密钥，原生账号不依赖无关密钥库。读取文件、响应大小与时间有界，禁止重定向，原始凭据不返回界面。

[共享余额结构](../../../../src/shared/agent-usage.ts)保留供应商原始币种、总额、赠送与充值金额，独立于百分比窗口。沿用现有[额度调度](../architecture/2026-12-06-native-agent-usage.md)、账号隔离、退避、到期与取消；凭据元数据变化失效缓存，读取期间变化丢弃结果。余额统一在底部[状态栏](../../../../src/renderer/src/components/AgentStatusBar.vue)展示，复用现有窗口订阅。

## Alternatives considered

- 按界面语言硬编码人民币：语言与系统区域可能不同，优先地区并允许覆盖。
- 固定 USD/CNY 7：无法覆盖区域货币且易过时，采用实际有日期的汇率；缺失时保留不可用。
- 用 Token 消耗倒算余额：充值、赠送和套餐无法由本机消耗准确推算，直接读官方余额接口。
- 将金额塞入 5h／1w 百分比：量纲不同，使用独立金额结构和展示。
- 每个页面轮询一次 DeepSeek：增加重复请求与账号切换竞争，复用现有主进程额度订阅。

## Consequences

费用本币显示符合系统区域与用户覆盖，预估仍不等于实际支付结算价。系统地区变更在下次应用初始化重新判定。DeepSeek 账号余额端点来自本机 Harness／参考项目的兼容格式，未来变化时保持失败状态，不发模型请求代替。

2026-12-08 已用真实官方接口核对本机 DSH：赠送 CNY 0、充值 CNY 8.60059124；界面显示 ¥0.00／¥8.60，与用户截图一致。真实汇率接口返回当天 USD/CNY 约 6.6605，UI 核验了系统默认、人民币／欧元覆盖、重载保留及桌面／深色／窄屏。数字与缓存／过期／账号隔离通过针对性测试；真实余额验证没有模型调用。完整行为见[设置](../../../../docs/settings.md)与[额度说明](../../../../docs/usage-dashboard.md)。

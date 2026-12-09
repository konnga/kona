# 用量看板

侧栏「用量」显示 Token、预估费用、模型请求数和缓存命中率。支持今天、7 天、30 天、90 天，工具多选与搜索、项目筛选，以及本机／Kona 会话范围。今天或选择热力图中的某一天时，趋势按小时显示；清除日期恢复区间。指标右侧显示相同长度上一周期的变化率，上期为零时不制造百分比。

页面参考 juejin-usage：四张指标卡与迷你趋势、年度热力图、双列趋势、项目模型构成，以及工具／模型分布。明细将非缓存输入、输出、缓存读取、缓存写入和未分类总量分别显示，避免重复相加。热力图浮层含日期、总量、费用、请求、缓存和模型占比，支持鼠标、触摸与键盘。按用户要求不显示最近会话、完整性横幅和底部来源折叠区。

「本机用量」包含所有已支持来源；「Kona 会话」仅包含可与 Kona 原生会话标识关联的记录，也包括关联前历史。日期使用设备时区。订阅剩余额度仍在独立状态栏，本模块不把累计消耗推算成账号余额。

费用卡片在美元下方显示本地货币换算，默认跟随系统区域，可在「设置 → 通用 → 费用换算货币」修改。汇率有日期并支持离线缓存，见[设置说明](settings.md)。DeepSeek 账号余额在底部 Agent 状态栏查看；赠送／充值金额来自官方余额读数，不受用量日期／项目筛选影响，也不按显示币种擅自改变供应商余额的原始货币。

模型分布、Agent 分布和热力图详情使用本地打包的 LobeHub 品牌图标。模型先按家族识别，再按供应商命名空间补充，兼容多层路由、大小写、空格和下划线；显式 WorkBuddy 路由保留 WorkBuddy 标识。单色图标跟随主题文字颜色。图标库没有对应品牌的 Agent 和无法识别的模型使用中性图标。

## 采集来源

已注册本地参考项目的全部 **42 个来源**，清单在 [usage-sources.ts](../src/shared/usage-sources.ts)。WorkBuddy 国内／国际作为同一来源的两个原生变体，独立账号配置仍分开。

| 类别 | 来源 |
| --- | --- |
| Kona 原生读取 | Codex、Claude Code、Pi、DeepSeek Harness、WorkBuddy、ZCode、Antigravity |
| IDE 与编辑器 | Cursor、Qoder、Trae、DevEco Code、GitHub Copilot、Roo Code、Kiro、Cline、CodeBuddy、Kilo Code、Zed、Warp |
| CLI 与其他本地工具 | Gemini CLI、OpenCode、OpenClaw、AutoClaw、Hermes、KinetAios、Pi Desktop、Kimi、Droid、Amp、Qwen Code、Grok Build、MiMo、Every Code、Oh My Pi、Kilo CLI、Goose、Qwen Work、Command Code、MiniMax Code、WPS Comate、TeleAgent、CodeArts Agent |

注册适配不等于本机已安装、已登录或有可读记录。未安装来源通常返回空数据；登录、格式、权限或网络失败保留上次统计。Cursor 读取已有原生登录的用量 CSV；Trae 国际版读取已有登录的用量接口，国内加密库需要已有可用解密配置。不会为了取得统计自动登录或改写原客户端账号。

Kona 原生读取覆盖默认目录和独立账号目录。Claude 额外发现 XDG、`.claude-*` 和桌面沙箱；DSH 支持 Beta 与桌面应用数据目录定位。WorkBuddy 优先 JSONL，SQLite 提供 cwd 与无明细时的总量回退；ZCode 优先 model_usage，兼容旧消息表。Codex 原生 ledger 只补充日志未解释的累计差额。

Antigravity 只读取各变体的 `brain/<session>/.system_generated/logs/transcript.jsonl`，不重复扫描 `transcript_full.jsonl` 与 `chunks/` 镜像。刷新成功后自动移除旧索引中误收的镜像记录；不修改原生日志。

## 采集与持久化

打开页面先显示 SQLite 中已采集的统计，再后台更新来源；已有采集进行中也不阻塞查询。当前区间与年度热力图独立读取，切换筛选保留已有图表。窗口内最多保留 12 个查询视图，60 秒内再次打开或切回同一范围复用缓存；日期、时区、来源、项目与统计范围均进入缓存键，采集完成或项目／会话关联变化使旧视图失效。页面可见期间每分钟更新，手动刷新绕过刷新间隔，相同进行中的采集合并。首次无索引时等待真实采集，不把未采集当作零消费；旧请求不会覆盖新筛选。后台退出会取消采集并等待子进程回收。

数字索引按来源复用已解析快照，按序列化大小设置 32 MB 的淘汰预算，写入／删除／快照替换时立即失效。每次聚合按来源和模型复用查价结果，每条记录的费用只计算一次用于各统计维度，不改变去重、未知数值或费用口径。

普通 JSONL 不再因超过 64 MB 被跳过。每文件每轮读取至多 32 MB，持久化完整记录边界、文件身份、首尾指纹和纯数字解析状态，下轮继续。截断、替换和检测到的重写会重建；不完整尾行留待下一轮。超过 8 MB 的单条记录跳过并记录内部状态，不使整份文件永久卡住。压缩 DSH 文件按版本重读，解压结果最多 512 MB。原生采集轮限时 40 秒，未完成部分在后续刷新继续。

其余 35 个格式适配来自按 MIT 许可移植并本地维护的 [format snapshot](../src/service/usage-adapters/NOTICE.md)。未安装 `jusage-core`，没有引入其上传、网关、Hooks 或 UI。适配器在独立进程中运行，最多两个并发、单次请求至多 30 秒、整轮至多 45 秒，未轮到的来源在下轮接续。Cursor／Trae 网络读取至少间隔 10 分钟。

格式适配每次从原生数据生成完整的当前统计快照，原始游标只保留在子进程内存，避免把某些格式的未完成消息文本存入 Kona。成功后原子替换该来源数字索引，不增量叠加旧快照；失败保留旧值。SQLite 锁回退或 Trae 解密使用私有临时目录，采集进程结束／超时后由父进程清理。

数字索引仍在 `kona.sqlite` 的 `usage_files`、`usage_sources` 表。只保存时间、来源、模型、项目、数字与文件指纹；不保存对话正文、Prompt、API Key 或工具输出。具名 preload 方法和后端 schema 限制查询，渲染端不能指定扫描路径。解析器版本变化会重新读取旧数字索引，不需清空用户数据库。

## 统计口径与对账差异

- 内部输入包含缓存，推理属于输出；图表明细才拆成互斥分类。缓存不完整时按可确认样本加权计算并标注“已知样本命中率”。
- 原生会话明细优先于 Kona 每轮运行统计。WorkBuddy 镜像按原生标识去重，独立账号不合并。
- Codex 优先原生 last_token_usage，以累计差额兜底；重复累计通知不重复计数。分叉仅排除与明确祖先一致的记录，缺少父数据时保持未确认。
- Codex ledger 只能补累计缺口，没有输入／输出／缓存分项或请求数。若 ledger 记录仍包含模型名，预估费用按该模型的输入单价折算，同时保持 Token 为未分类；缺失模型或价格仍为未知。
- 原生 ledger 或 Warp 等只有总量的记录进入“未分类”，不伪造成输入、不推算请求数和缓存命中率。
- Antigravity、Qwen Work 和部分 Kiro 格式依赖文本估算。相关总量标为“含估算”，估算值不参与真实缓存命中率样本。
- 来源仅有项目标签时，只有标签唯一对应 Kona 项目才关联；不猜测同名项目或缺失会话标识。
- CodeBuddy 参考格式把未上报的可选缓存计数按零处理；Kona 保留该格式契约用于费用估算，但不把一次助手循环的 conversation_count 当作模型请求数。
- 已知请求与请求完整性分别保留；累计总量或不明事件不冒充一次模型调用。

同一份真实静态输入的验证报告位于 `.verification/usage-parity-native.json`：WorkBuddy 国内／国际、ZCode、Antigravity 总量与参考解析一致。约 324 MB 的 Codex 样本中，参考实现在模型变化但累计值未变时多计一次 430,313 Token，Kona 保留去重；报告明确列出原始差额与原因，不声称所有数字无条件相同。

参考面板保存的历史 bucket 与当前原生日志重新解析的结果可能不同，特别是曾补采过累计账本、随后又读到对应明细的情况。对账分别检查保存汇总、当前解析与 Kona 数字索引；不将参考缓存中已经由日志解释的累计量再次加回 Kona。Codex 的推理用量属于输出，估价仍按完整输出计费；参考解析未保留的 `cache_write_input_tokens` 在 Kona 中保留为缓存写入，因此费用也可能存在可解释的差异。

## 价格

内置与参考提交一致的 **506 项价格表**，包含来源别名与匹配规则，见 [usage-prices.json](../src/service/usage-prices.json)。首次采集及距离上次检查一小时后读取参考项目同一公开价格接口。响应有 4 秒和 4 MB 限制，校验通过才原子保存到 `usage-pricing.json`；网络／格式失败继续使用最后有效缓存或内置表。该 GET 只取公开价格，不携带本机统计或凭据。

506 个完整模型标识和 411 个不带供应商前缀的标识已逐项对比匹配结果。对于明确的 WorkBuddy 路由，Kona 优先匹配底层具体模型，而非参考实现可能命中的宽泛家族模糊规则，因此部分路由报价会不同。未知型号继续未计价，不套用通用默认费用。

WorkBuddy 的紧凑标识 `hy4flash-free`（包括 DSH 记录中的 `workbuddy/hy4flash-free`）明确映射到 `tencent/hy4-flash`，使用该型号的标准价。别名与参考价格快照分开维护；远端提供原标识专属价格时优先使用，更新 HY4 Flash 标准价时别名同步生效。`free` 是渠道标识，不将标准价折算结果当作渠道实际收费。

预估费用是标准文本价格折算，不代表订阅账单，也不包括长上下文／服务等级加价或代理优惠。来源明确提供的费用优先使用；Claude 未给缓存 TTL 时采用价格表的默认缓存写入价。价格快照和格式适配的 MIT 许可随应用分发。

## 验证

- `node --import tsx --test tests/usage-dashboard.test.ts tests/usage-parity.test.ts tests/usage-adapter-boundary.test.ts tests/usage-loading.test.ts`：数字语义、日期／小时、多选、环比、分叉、镜像、数据库、超过 64 MB 的日志、断点恢复、隐私边界、价格缓存、慢采集期间查询与缓存失效。
- `pnpm verify:usage-dashboard`：真实 Electron／preload／后台及明确人工日志，检查桌面／深色／窄屏、日期联动、筛选、浮层、环比和已删除 UI。
- `KONA_PI_BINARY=/path/to/pi pnpm verify:usage-dashboard-native`：真实 Codex／Claude／Pi／DSH 程序与隔离本地模型端点，各两轮 30 Token、共 120 Token，重复刷新和重启一致。
- `pnpm verify:usage-parity`：在临时原生记录副本上运行 Kona 与相邻 juejin-usage 的独立解析器，记录原始差异。需要参考仓库。
- `pnpm verify:usage-formats`：临时复制参考格式测试，并覆盖为 Kona 的本地适配代码；安装仅用于验证的依赖后执行，完成删除临时目录。176 项参考契约检查通过；Command Code 另有 Kona 格式测试。
- `pnpm verify:usage-adapter-worker`：检查生产构建的隔离采集进程、数字投影与未知来源拒绝。

2026-12-08 本机只读扫描实际遍历全部 42 个来源入口。存在记录的来源已产生用量；Cursor／Trae 因当前本机登录或可读条件未满足保留未完成状态，其他未安装来源没有伪造数据。格式测试、实际历史对账和真实运行时验证是不同证据，不把人工样本描述成全部工具的真实账号验证。

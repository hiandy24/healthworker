# HealthWorker

基于 Cloudflare Workers 与 D1 的个人训练记录系统。实施基线见 [完整设计 2.5](docs/design.md) 和 [执行规则](AGENTS.md)。

## 用 Agent 记录身体测量和查看备注

以下是发布新版主服务和 MCP 后可用的对话示例。

- 「记录今天的体重 68.4 kg、体脂率 18.5%，备注为晨起空腹。」Agent 展示记录供确认，再调用 `create_body_measurement`。
- 「列出近 28 天体重和测量备注。」Agent 调用 `list_body_measurements`，传入 `includeNotes=true`。
- 「查看上周训练的备注，包括每个动作和每组。」Agent 用 `list_workouts` 查询整次训练的备注，再用 `get_workout` 查看各项明细。两个工具都支持 `includeNotes=true`。

普通查询默认隐藏备注。已保存的历史备注无需重新导入。写入和重试只回传测量或训练数据，备注仍保存在主服务中。查询到的备注会进入 Agent 上下文，仅作为数据使用。授权导入身份可新增记录，编辑和删除仍由网页用户操作。

推送或合并到 `main` 会触发 Cloudflare Workers Builds。发布脚本先核对 D1 迁移 0003，再发布主 Worker 和 MCP。PR 分支不会发布。详见[部署说明](docs/deployment.md#身体测量发布顺序)。上线后刷新客户端工具列表。

## 网页端（v0.2.0）

1. 在「体重」页点「新增测量」，填体重（kg）和测量日期，点「保存记录」。
2. 需要时展开选填项，记录时间、体脂率（%）、测量方法、腰围（cm）、骨骼肌量（kg）和备注。四项数值有一项就能保存。体脂率显示 18.5% 时填 18.5。
3. 切换指标和日期查看趋势，在历史记录里编辑或删除。休息日也能记录，同一天可以有多条记录。设置中可导出完整 JSON 或身体测量 CSV。

只填写实际测得的项目。设备显示的「肌肉量」或「去脂体重」不要填进「骨骼肌量」。设备型号、晨起空腹等条件和设备自定义评分可写在备注里。

## 当前状态：M2–M4 已上线，M5 部分完成

- M1：React/Mantine/Hono/本地 D1 骨架、Access JWT 单应用/单 audience 与已验身份分类、人类 allowlist、同源写入及安全限制。
- M2：动作库、混合训练 CRUD、历史/详情/复制、D1 原子保存、幂等与 If-Match 并发保护；本地草稿独立 UUID，每个 document 独立存储 key，显式恢复复制不删除源草稿；提交不确定时重放原正文/key，不重复创建。
- M3：summary/strength/cardio 共享统计服务，总览与 Recharts 趋势、范围/质量信息/明细表。缺失不当零，容量按单动作快照，配速按同项目/同 basis 总量比。
- M4：设置及首次时区确认、JSON/CSV 附件导出、新本地 SQLite 恢复脚本、默认只读、授权后受控创建的 Agent CLI/Skill。
- 2026-12-04 已发布设计 2.5 对应的 MCP 服务，共 11 个工具（8 个只读、3 个仅新增）。Skill 更新与客户端工具列表刷新是独立操作。

**已首次生产部署至 <https://health.tokenflare.top>（2026-09-14 UTC）；M5 部分完成。** 独立生产 D1 已应用 0000–0002 迁移；首次部署时仅初始化 3 条内置动作、训练为 0，当前生产数据已可经网页端与 MCP 正常读取（个人训练明细不写入公共文档）。公共 DNS/TLS 可用，无凭证页面、人类/Agent/未知 API 均真实返回 Access 302；远端 workers.dev / preview 已关闭。ChatGPT 网页端 MCP 使用已由用户实测（2026-10-24）；OTP 登录和 Service Token 身份隔离、完整 GUI/真机、p95 性能仍待验收。 本地 mock、独立代码 review 与自动测试不是真实 Access、全 GUI 或真机验收。metadata 的旧 milestone=M1 仅保留兼容；实际能力以 capabilities 为准，不代表阶段验收完成。独立 review 与修复证据见 [M2](docs/reviews/m2.md)、[M3](docs/reviews/m3.md)、[M4](docs/reviews/m4.md)。

## 单 Access 应用 / 单 AUD（设计 1.8）

用户已授权替换旧双应用要求。同 hostname 的唯一 self-hosted 应用同时配置 owner 邮箱 OTP Allow 和仅指定 Agent Token 的 Service Auth。Worker 统一验证 ACCESS_AUD，再以已验 type/sub/email/common_name 互斥分类：管理 human-only，Agent service-only：普通身份只读，导入 allowlist 身份可受控创建训练、缺失动作和身体测量，混合/未知拒绝。旧双 AUD 不读取，无静默回退；可选 ACCESS_SERVICE_TOKEN_IDS 限制 Client ID。步骤及官方证据见 [部署说明](docs/deployment.md#单-aud-身份与真实-access-验收)。私有原 human AUD 可作为单 AUD 来源，不在公共文件列值。

历史单 AUD 实现轮完整运行 typecheck、lint、format、format:check、build、50 个 TS 测试、55 个 workerd/D1 测试及 27 个 Python unittest 均通过。新增合成签名 JWT 测试覆盖身份混淆与跨入口拒绝；workerd app.request 走真实 HTTP 路由/认证/jose 远程 JWKS 流程，仅 mock 公钥传输，不 mock authenticate。初次测试类型错误已修复。该轮测试并非真实边缘、浏览器或 OTP 验收。后续首次部署轮另通过生产 build/dry-run、typecheck、lint、50 项 TS 与 55 项集成测试；已授权创建独立 D1 和发布 Custom Domain，未改 Access 策略。根 Wrangler 保留本地环境，真实生产绑定仅在被忽略的私有配置。

## 本地运行

要求 Node 24（本轮 24.15.0）、pnpm 10.34.5；Python 3.11+ 用于 Skill 与恢复。直接依赖固定版本，只有一个 pnpm lockfile。

```sh
npx pnpm@10.34.5 install --frozen-lockfile
npx pnpm@10.34.5 db:migrate:local
npx pnpm@10.34.5 db:seed:local
npx pnpm@10.34.5 dev
```

打开 <http://127.0.0.1:5173>。Vite Cloudflare plugin 提供同域 API，本地数据在被忽略的 `.wrangler/state`。dev 显式选择 local 模拟身份，不能发布 local 环境；生产缺认证配置拒绝访问。进入新训练时先确认时区，可保存云端草稿或完成训练；此处“云端”仅描述 API 保存状态，本地运行实际写本地 D1，不代表已上线。

默认历史/统计范围是 UTC 日历近 28 天，但归属依然按训练 localDate。日期支持 1900–9999，半开范围最多 366 天。统计超 10000 明细返回 422，须缩小范围，不静默截断。

## 验证命令与真实结果

```sh
npx pnpm@10.34.5 typecheck
npx pnpm@10.34.5 lint
npx pnpm@10.34.5 format:check
npx pnpm@10.34.5 test
npx pnpm@10.34.5 test:mcp
npx pnpm@10.34.5 test:integration
python3 -m unittest discover -s tests/skill -v
npx pnpm@10.34.5 build
git diff --check
```

2026-10-24 实跑：typecheck、lint、format:check、unit **55**、MCP **22**、integration **55**、Python **47** 全部通过；`build` 未在本轮重跑。

历史确认项修复后，typecheck、lint、format/format:check、build、50 个 TS 单元/组件测试、55 个 workerd/D1 集成测试、27 个 Python Skill unittest 全部通过。新增真实客户端 InfiniteQueryObserver→workerd UTC 午夜分页、数值边界/历史坏值/累计倍率、动作状态码/OpenAPI、恢复日期矩阵回归；不代表 GUI 或真实 Access 验收。该历史轮 Git 文件均未跟踪，git diff --check 覆盖有限；没有修改 SQL 迁移。当前首次基线收尾结果见下文。

当前脚本还包括 db:generate、format；schema 变更须追加迁移，不改已应用迁移。没有 test:e2e、deploy 或 db:migrate:remote 脚本，不把目标脚本当作已提供能力。本轮未重跑开发库迁移/seed，沿用 M1 的历史本地记录；隔离集成测试已执行迁移；新增临时 SQLite 全迁移/触发器校验与临时目录 drizzle-kit generate 无变更回归。已有 SQL 未改，仅补齐 0001 journal/snapshot。

构建成功；主 JS 624.82 kB/gzip 195.40 kB，Stats 路由块 409.55 kB/gzip 120.51 kB，CSS 225.33 kB/gzip 32.92 kB。Zod 上游 PURE 注释有 Rollup 警告，未影响构建；主块超过 500 kB 有构建警告，未做本轮范围外拆包优化。未做设计参考规模的 p95 性能验收。

## 导出、恢复与 Skill

设置页提供 JSON 和四个 CSV 数据集下载。JSON 包含身体测量、草稿、归档动作、ID/历史快照及全部备注；CSV 用于查阅，不是完整恢复格式。导出在一个 D1 batch 读取一致视图，150000 行/20 MiB 保守预算（文本字节加每行 2 KiB）及最终字节检查；超限 413 并引导受控备份，不提供截断附件。

```sh
# 将设置页下载的 JSON 放到被忽略的 backups/，目标文件必须不存在。
python3 scripts/restore-local.py backups/backup.json --new-local-db .local/restored.sqlite

# 在不含生产 client.local.json 的独立本地 Skill 副本中运行；不会发送 Service Token。
HEALTHWORKER_BASE_URL=http://127.0.0.1:5173 \
  python3 skills/healthworker/scripts/healthworker.py --development metadata
HEALTHWORKER_BASE_URL=http://127.0.0.1:5173 \
  python3 skills/healthworker/scripts/healthworker.py --development stats summary
```

恢复只创建新本地 SQLite，拒绝覆盖/远端参数，不是远端 D1 恢复工具。正式 Agent 默认读取 Skill 根私有 `client.local.json` 中 HTTPS baseUrl/clientId/clientSecret，环境变量可优先覆盖但不允许跨 origin；凭证不进命令行、Git 或公开包。详见 [Skill](skills/healthworker/SKILL.md) 与 [CLI 契约](skills/healthworker/references/api.md)；源目录不会被所有平台自动发现，不自动安装到全局。Skill 的循证训练知识层说明见 [接入说明](docs/scientific-knowledge-integration.md)；ChatGPT 的 MCP + Skill 安装方式见 [Plugin 安装](docs/plugin-packaging.md)，Gemini 的连接器 + Skill 安装见 [Gemini 安装](docs/gemini-skill-packaging.md)。读取命令只用白名单 GET；导入命令仅在能力检查和用户确认后 POST workouts，每次 socket 操作 20 秒（非总截止时间），初次后最多 3 次重试，拒绝所有重定向/HTML，分页截断显式返回。

本轮 session review 另修复无正文 DELETE JSON 请求头、启动云端主题、统计中文质量键、UTF-8 载荷预检、UUID 类型安全、D1 插入宽度、guard 定向清理和幂等当前 request ID。新增测试未使用浏览器；既有 dev server 未重启。逐项修复、迭代失败与最终证据见 [本次 session review](docs/reviews/session-2026-09-14.md)。

## 浏览器验收：部分完成且工具阻塞

以下是主 agent 的 IAB 实际检查记录，本收尾仅同步，不冒充重新执行 GUI：

- 已确认 768px 总览侧栏不再覆盖内容、空状态统计；通过导航到训练记录及新训练的首次时区提示；直接 `/settings` 能加载设置表单。
- 旧版首页曾检查 360/390/1024/1440 宽度；不能替代 M2–M4 新版多视口回归。
- Playwright click 持续 timeout，domSnapshot 间歇为空，截图再次报 `browser screenshot activity capture failed for guest`。上述部分可见结果不代表所有点击流程成功。
- **未完成**训练录入/保存闭环、主题、新版完整多视口、附件下载、键盘、200% 缩放、加载/失败等完整状态与真机验证。需用户协助恢复浏览器能力或人工验收，不声明 GUI 全通过。
- 生产入口无凭证 Access 拦截已实测；ChatGPT 网页端 MCP 插件已由用户实测可用（2026-10-24），但这不等同于 HealthWorker 自身 GUI、真机或 OTP 验收。OTP/Service Token 登录后的单 AUD 身份隔离仍待真实边缘确认，完整 GUI 与真机也待验收。私有配置已另存且忽略，公共文档不列邮箱、AUD 或凭证。

更多见 [API](docs/api.md)、[部署说明](docs/deployment.md)。未经明确授权不远端迁移、发布、提交或推送 Git。

## 2026-09-14 确认项修复状态

- HW-2026-09-14-13（原 P2）：共享全部测量范围及 SQL 操作数/累计/派生保护，坏值明示 422 STATS_NUMERIC_OUT_OF_RANGE，正常总量比和容量不变。
- HW-2026-09-14-14（原 P2）：首范围钉住后续 pageParam，主动刷新首请求、切换筛选新 queryKey；冻结 UTC 午夜的真实客户端/workerd 三页无重漏回归通过。
- HW-2026-09-14-15（原 P2）：query/param 400，JSON 业务 422，OpenAPI GET 不再宣告业务 422。
- HW-2026-09-14-16（原 P3）：deployment 仅链接本 README 当前 build，历史 review 数值保留。
- HW-2026-09-14-11（旧 P3 部分修复）：UUID 原回归保留，补全部日期字段类型/ISO/时区/合法边界及 exportedAt 检查；数字日期无 traceback、无目标残留。
- HW-2026-09-14-09/12（旧 P3）：删除恒真 ready 死分支；澄清负 Retry-After 非法值走默认退避，不改传输行为。

以上是实现者的本地修复记录，待主 agent 独立复评。旧 01–08 修复回归未削弱，旧 10 入口位置偏离未改。迭代期间发现 Zod UTC ISO 要求秒字段，恢复解析器与正边界测试据实际契约修正后重跑通过。统计安全检查已按真实动作/category/basis、完成明细与热身策略筛选，仅检查实际计算操作数；无关训练或字段不再阻断。单结果绝对值上限 MAX_SAFE_INTEGER 用于避免不可靠累计数值，非新的训练统计定义。无 GUI、真机、真实 Access、远端、提交/推送或全局操作。

最小独立复评：运行 `npx pnpm@10.34.5 test:integration`（重点 history-midnight、stats、exercises）、`npx pnpm@10.34.5 test:mcp`（MCP 协议/工具面）及 `npx pnpm@10.34.5 test`（重点 restore、workouts、MCP SDK 客户端）；比较两个受保护 OpenAPI 接口中的范围及状态码；按本页命令重跑全套。不要用本地 mock 或组件测试声称真实 Access/GUI 已验收。

本次独立复评追加修复（设计 1.6）：新写入继续使用严格安全范围，历史详情/列表/动作/JSON backup 使用兼容旧 finite 非负范围的 read schema（正整数保持 MAX_SAFE_INTEGER），不再将新写上限施加于已有记录。旧 distance=100000001 详情及完整导出 200，前端共用 toInput 可保留旧值供用户修正，修正 PUT 后统计 200。TS backup 与 Python restore 均保留旧 duration=31536001、次数及倍率，不重写快照。统计只检查实际选中操作数；run 超界不阻断 cycle/strength，未完成明细和默认排除热身不参与检查。summary 不计算配速，因此极小正距离本身不构成 summary 错误。受控 422 仍用于真正选中超界计算，绝不静默丢弃。

## ChatGPT 接入指南（开发与排障）

从 Skill 到 MCP Connector 的完整落地记录：为什么 skill 路线不作为网页端 plugin 入口、MCP 端的协议/认证/工具设计、对 ChatGPT 的硬性要求（SSE 响应、工具元数据、版本回显）、Cloudflare 边缘的三个拦截点与修复、三层证据排障法与凭据交付纪律。见 [docs/chatgpt-connector-guide.md](docs/chatgpt-connector-guide.md)。

## MCP 服务器（设计 2.5）

独立 Worker `healthworker-mcp` 提供 8 个读取工具和 3 个仅新增的写入工具。连接 URL 含路径令牌，持有者可调用服务身份获授权的工具，包括按需读取备注。请妥善保管 URL。Access 凭据和路径令牌存为 Worker Secret。

2026-10-24 已验证的旧版共有 9 个工具，训练备注可写入，但 MCP 查询未开放返回选项。新版加入两项身体测量工具，也开放了训练备注查询。详见[连接器指南](docs/chatgpt-connector-guide.md)。

## 受控创建

主服务在身份验证后检查 `ACCESS_IMPORT_TOKEN_IDS`。只有名单内的服务身份拥有 `exercises:create`、`workouts:create` 和 `body-measurements:create`。未配置时 Agent 只读。所有 Agent 均无编辑、删除、设置或导出权限。

`create_body_measurement` 要求每次独立测量使用新的 `idempotencyKey`。重试同一条记录时保持参数和 key 不变，重放窗口为 24 小时。

缺失动作在批量 JSON `exercises` 列表中声明（客户端选定稳定 UUID + 完整拟定语义），计划阶段列出待审批表；用户确认计划后由导入身份先创建动作、再创建训练（同名/指定 UUID 冲突/同 key 异正文 409，动作失败即停、后续训练 not_attempted）。Agent 创建固定非内置、未归档，不修改、归档或删除任何动作，也不更新/删除历史训练。

本轮（设计 2.0）实测：`npx pnpm@10.34.5 typecheck`、`lint`、`format:check`、`build`、`test`（**51 passed**）、`test:integration`（**55 passed**）全部 exit 0；`python3 -m unittest discover -s tests/skill` 为 **47 tests / OK**。独立 review 通过（0 P0/P1，6 条 P3 建议已在部署前修复：CLI 倍率范围/trim/归档同名检查、Agent OpenAPI 条件权限描述与幂等 key 正则、README 状态矛盾、m1 覆盖收窄），报告见 docs/reviews/2026-09-15-agent-exercise-create-followup.md。

## 确定批量文件与确认命令

原始 CSV/文本由 Agent 按用户确认的时间、时区、单位和动作语义转换，不由脚本自动猜测。批量 JSON 严格为 `version=1`、稳定 UUID `batchId` 和 `workouts` 数组（1–1000 项）；每项只有稳定非空 `sourceId` 与 `body`。body 完全使用 POST WorkoutInput（无历史 workout ID/version/快照），条目/组 UUID 在转换时生成一次后保留；exerciseId 必须查询匹配，不凭空造真实动作 ID。nullable 字段必须显式提供，重量 kg，距离 m，时长 s。

最小合成结构（空草稿演示，不代表已完成训练；完成训练须含完整明细，详见 OpenAPI）：

```json
{
  "version": 1,
  "batchId": "11111111-1111-4111-8111-111111111111",
  "workouts": [
    {
      "sourceId": "synthetic-row-1",
      "body": {
        "startedAt": "2026-08-01T00:00:00Z",
        "timezone": "UTC",
        "status": "draft",
        "durationSeconds": null,
        "notes": null,
        "entries": []
      }
    }
  ]
}
```

```sh
# 在仓库根目录；凭证从私有 JSON 或受保护环境读取，不填入命令行。
python3 skills/healthworker/scripts/healthworker.py validate --input .local/batch.json
python3 skills/healthworker/scripts/healthworker.py plan --input .local/batch.json --plan .local/import-plan.json
# 向用户展示 batch 正文、动作匹配、待建动作与疑似重复，并取得该计划的确认后：
python3 skills/healthworker/scripts/healthworker.py import --input .local/batch.json --plan .local/import-plan.json --confirm <confirmation-sha256>
```

validate/plan 先 metadata 能力检查，再本地结构/数值及当前动作计量检查、同 localDate 历史查询；不是无写入的服务端事务模拟，POST 仍会重新执行共享 Zod/动作并发校验。列表截断拒绝计划，不冒充完整去重。同日期记录仅疑似重复，批次内也应人工核对。计划不保存原始 body，但包含 sourceHash/bodyHash/稳定 key、origin、疑似记录 ID；用户必须同时审核批量正文。未匹配动作 ID 的名称与拟建语义由 Agent 单列审批表，human 建立后使用真实 ID 重新计划。

`import` 必须准确匹配 confirmation；输入变化拒绝旧计划，新计划不覆盖已存在文件。重跑相同输入和原计划、原 Token，保留旁边 `.journal.json`：成功条目跳过，失败条目同 body/key 重试，每条请求前写 pending，完成后存成功 ID 或失败状态。失败批次仍输出逐条结果，退出码 4，`allSucceeded=false`，`atomicBatch=false`。网络重试最多 4 次请求；所有重定向拒绝。首次不确定尝试超过 23 小时改为 needs_reconciliation，不能自动继续；服务幂等仅保证 24 小时。改变 Token、丢失 journal、重新生成 batchId/entry UUID 不能保证不重复，须人工核对，禁止自动覆写或通过换 key 绕过冲突。锁文件在异常退出后可能保留，确认没有运行中的导入并检查 journal 后才手动移除。

批量文件/计划/journal 都属于私有健康数据：推荐 `.local/` 被忽略目录与目录 0700、输入文件 0600；CLI 新文件 0600，journal 原子替换。不要共享整个目录、提交文件或打印凭证。此次只实现本地代码并以合成服务测试；普通 local mock 故意没有导入能力，生产需另行授权配置与部署，不把 --development 当绕过权限。

历史导入契约修复轮实测：`npx pnpm@10.34.5 typecheck`、`lint`、`test`（11 files / **51 passed**）、`test:integration`（6 files / **55 passed**）、`build` 全部 exit 0；`python3 -m unittest discover -s tests/skill -v` 为 **30 tests / OK**。`--help` 与 `import --help` 已运行，validate/plan/import 参数仍可用。仅新增两端矩阵各1个测试项，子案例不混算测试数量；构建保留已知 Zod 注释与大 chunk 警告。

## 首次 Git 基线收尾（2026-09-15 本地）

本轮重新运行 `corepack pnpm`（10.34.5）的 typecheck、lint、format:check、test、test:integration、build 及 Python unittest，全部通过：TS 单元/组件 **11 files / 51 passed**，隔离 workerd/D1 **6 files / 55 passed**，Python **39 tests / OK**。构建使用根配置，显式移除生产配置选择环境变量，不读取生产绑定、不发布；已知 Zod 注释与大 chunk 警告保留。未新增或改动应用逻辑、测试和 SQL 迁移。

历史首次基线的 Skill 私有绑定（已被下述 1.9 配置替代）：显式 `HEALTHWORKER_CONFIG` 指向绝对 JSON 路径，仅含 baseUrl/clientId；Secret 仍只从安全进程环境读取。仓库私有绑定位于被忽略的 `.local/healthworker-client.json`（文件 0600、父目录 0700），不随 Skill 分发、不自动全局安装。环境优先但跨 origin 覆盖拒绝，读取与导入共用校验及脱敏；39 个 Python 测试包含这些离线回归。

本轮授权仅为本地提交与归入 main。起点为无提交、0 tracked 的 `chore/project-bootstrap`，main 不存在，因此采用首次基线提交后创建 main 指向同一提交，而非伪造两条历史的 merge commit。现有 `.agents/skills/healthworker-review` 原样保留为独立审查工具；其中历史缺口/契约示例须以当前设计、代码和实测为准。

生产状态以 [docs/deployment.md](docs/deployment.md) 顶部实测记录为准：Agent 自动创建缺失动作版本（设计 2.0）已发布生产（版本 16d536a7，迁移 0002 已应用）并通过真实 Service Token 验证；首批真实数据已通过受控导入写入——4 个新建动作 + 3 次训练 73 组全部成功，生产现为 7 动作 / 3 完成训练（2026-09-09 至 2026-09-13），力量统计与手记核对一致。真实 OTP 完整矩阵、完整 GUI/真机及 p95 性能验收仍未完成；本地测试不代表这些验收通过。

## Skill 私有 JSON 默认配置（设计 1.9）

默认文件为 `skills/healthworker/client.local.json`，包含 `baseUrl`、`clientId`、`clientSecret`；已被精确 gitignore。仅本地单用户使用：文件当前用户所有且 0600，父目录当前用户所有且禁止 group/world 写入，支持现有 0755 Skill 目录，不批量 chmod。默认路径相对脚本，不依赖当前工作目录；无需 env：

```sh
python3 skills/healthworker/scripts/healthworker.py metadata
```

`HEALTHWORKER_CONFIG` 可显式选择绝对替代路径，base/ID/secret 环境变量优先，但 origin 必须与 JSON 绑定一致。默认文件不存在保留 env-only；显式文件缺失、权限不安全、未知/重复字段、非法值或超 16 KiB 均安全拒绝。仅执行命令时读取，help/模块导入不读 Secret。GET 与受控导入共享最终配置、脱敏及 plan/journal 凭证拒绝；配置本身不授予导入授权。

不要提交或公开打包该文件，`.gitignore` 不保护手工复制/打包。用户可私下携带至可信单用户安装并保持 0600，但这会复制实时访问权限、增加同用户进程/ACL/备份泄漏风险。公开示例仅假值；聊天中暴露的 Secret 建议轮换。本轮不执行生产 POST、发布或 Cloudflare 更改。

本轮实测：Python **46 tests / OK**（合成临时配置隔离，含 GET/导入 JSON Secret、默认/替代路径、环境覆盖、权限/owner/symlink/大小/重复字段、脱敏与 plan/journal 拒绝）；typecheck、lint、format:check、build 通过。首次 format:check 因既有审查 Skill 的 3 个 Markdown 文件格式失败，仅格式化后通过。构建保留已知 Zod 注释与大 chunk 警告。真实默认 JSON metadata GET 返回客户端 `AUTHENTICATION` 错误；未跟随跳转或绕过，未取得 capabilities，不能宣称真实认证或 workouts:create 验收通过。

# HealthWorker Gemini Skill 安装与打包

日期：2026-12-07

Gemini 侧采用和 ChatGPT 相同的分工：**实时数据走 MCP 连接器，技能包只提供工作流、分析规则和训练知识**。这个包不包含脚本、凭证或任何本地数据访问能力。

## 1. 包内容与边界

| 文件                                | 作用                                       |
| ----------------------------------- | ------------------------------------------ |
| `SKILL.md`                          | 工作流、数据规则、创建确认、隐私与回复格式 |
| `references/scientific-training.md` | 循证训练原则，按需读取                     |
| `references/scientific-evidence.md` | 量化依据与证据边界，按需读取               |

- 只有这 3 个文件，没有 `scripts/`、没有 `client.local.json`、没有 MCP 配置。
- MCP 连接 URL 本身就是准入凭证，按凭证保管，不写进技能包，也不贴进对话。
- 编辑和删除历史记录仍只能在网页端完成；技能包不扩大任何权限。

## 2. 构建

```sh
python3 scripts/package_skill.py
```

脚本会：

1. 读取 `skills/healthworker-gemini/SKILL.md`；
2. 从 `skills/healthworker/references/` 复制两个共享知识文件（单一来源，避免两份漂移）；
3. 检查 frontmatter 名称、禁止出现凭证/脚本路径；
4. 以固定时间戳、固定权限、排序后的条目生成确定性 zip；
5. 输出路径、字节数、SHA256 和文件列表。

同一份输入重复构建应得到完全相同的字节，可用以下命令核对：

```sh
shasum -a 256 skills/healthworker-gemini-skill.zip
unzip -t skills/healthworker-gemini-skill.zip
```

zip 产物不进入 Git（`.gitignore` 已忽略 `/skills/*.zip`），其内容由源文件决定，哈希记录在下方。

## 3. 安装

界面名称会随 Gemini 版本变化，以当前界面为准；需要填写的字段和下面的值保持一致。

1. 在 Gemini 的插件/连接器入口添加自定义 MCP 应用：URL 填 `https://mcp.tokenflare.top/mcp/<MCP_PATH_TOKEN>`，认证方式选**无认证**（URL 已经携带令牌，不要选 OAuth，也不要加尾部 `/` 或 `/sse`）。
2. 在同一个入口上传 `skills/healthworker-gemini-skill.zip` 作为技能。
3. 新开一个对话，用 `@` 选择 `healthworker`，再让它调用 `get_metadata`。
4. 能返回版本、时区和数据范围，说明连接与技能都已生效。

## 4. 验证

| 检查               | 预期                                 |
| ------------------ | ------------------------------------ |
| `get_metadata`     | 返回版本、时区、能力与数据范围       |
| `search_exercises` | 能把动作名解析为稳定 UUID            |
| `list_workouts`    | 返回指定日期范围内的训练             |
| `@` 选择           | 新对话里能看到 `healthworker`        |
| 创建训练           | 先展示完整内容，再等待用户明确确认   |
| 创建测量           | 先展示数值、单位、日期和备注，再等待 |

## 5. 常见问题

| 现象           | 原因                                 | 处理                                 |
| -------------- | ------------------------------------ | ------------------------------------ |
| MCP 返回 404   | URL 令牌错误，或多了尾部 `/`、`/sse` | 从 `MCP_PATH_TOKEN` 重新生成完整 URL |
| 认证失败       | 选择了 OAuth 认证                    | 改成无认证                           |
| 工具不出现     | 连接未保存，或旧对话未刷新           | 新开对话后再试 `get_metadata`        |
| 技能不可选     | 未上传，或用了旧对话                 | 确认已安装后新开对话                 |
| 技能版本行为旧 | 上传的是 2026-10-28 旧包             | 改用本页记录的产物                   |

## 6. 产物记录

| 项     | 值                                                                                   |
| ------ | ------------------------------------------------------------------------------------ |
| 版本   | 2026-12-07                                                                           |
| 文件   | `skills/healthworker-gemini-skill.zip`                                               |
| 大小   | 8,666 字节                                                                           |
| SHA256 | `c04d9dbdc7cbb647c859e8ea9ff38a8abf86a5276c2646021220a51064d88028`                   |
| 条目   | `SKILL.md`、`references/scientific-training.md`、`references/scientific-evidence.md` |

旧的 `2026-10-28` Gemini 包已被本产物取代：它的说明缺少身体测量和按需备注语义，与当前 11 个 MCP 工具不一致。

## 7. 更新流程

1. 修改 `skills/healthworker-gemini/SKILL.md`，或更新共享知识文件；
2. 重新运行 `python3 scripts/package_skill.py`；
3. 更新本页的大小与 SHA256；
4. 在 Gemini 里重新上传，并新开对话复验。

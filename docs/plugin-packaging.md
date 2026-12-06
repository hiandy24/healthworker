# HealthWorker ChatGPT 安装方式

日期：2026-10-28

最终形态是 **MCP 和 Skill 分开安装**：

- **MCP**：在 ChatGPT 里添加自定义 MCP server，负责实时数据、统计和 create-only 操作。
- **Skill**：上传 `healthworker-skill-plugin-2026-10-28.zip`，负责工作流、训练知识和安全边界。

不要把 MCP 和 Skill 再合成一个带本地 Python CLI 的 Plugin；那种包会被标成 **Desktop only**，Web Chat 不能安装。

## 1. 添加 MCP server

在 ChatGPT 的 **Plugins** 页面点 **Add custom MCP server**，填写：

| 字段           | 值                                                                       |
| -------------- | ------------------------------------------------------------------------ |
| Icon           | 可留空                                                                   |
| Name           | `HealthWorker`                                                           |
| Description    | `Personal training history, statistics, and confirmed workout creation.` |
| Connection     | `Server URL`                                                             |
| URL            | 见下方命令生成                                                           |
| Authentication | **No authentication**                                                    |

URL 格式：

```text
https://mcp.tokenflare.top/mcp/<MCP_PATH_TOKEN>
```

从本机私有令牌生成：

```sh
TOKEN=$(tr -d '\r\n' < .local/mcp-secrets/MCP_PATH_TOKEN)
printf 'https://mcp.tokenflare.top/mcp/%s\n' "$TOKEN"
```

**Authentication 必须选 `No authentication`，不要选 OAuth。**

当前 MCP 只校验 URL 路径里的令牌，不提供 OAuth 流程。URL 不要加 `/sse`，也不要加尾部 `/`。

填完点 Create。然后新建 chat，测试：

```text
用 get_metadata 看一下我的训练数据范围。
```

能返回 metadata，说明 MCP 连接成功。

## 2. 安装 Skill Plugin

在 **Plugins** 页面选择上传插件，上传：

```text
skills/healthworker-skill-plugin-2026-10-28.zip
```

这个包只包含：

```text
.codex-plugin/plugin.json
skills/healthworker/SKILL.md
skills/healthworker/references/scientific-training.md
skills/healthworker/references/scientific-evidence.md
```

它：

- 没有 MCP
- 没有 `scripts/`
- 没有 `credentials.json`
- 没有 `CHATGPT-SETUP.txt`
- 没有本地 Python CLI

Skill 只负责指导模型如何调用已经连接的 MCP 工具，不直接持有数据访问凭据。

## 3. 在 Chat 里使用

1. 确认 MCP 已添加并且 `get_metadata` 可用。
2. 确认 Skill Plugin 已安装。
3. **新开一个 chat**（旧 chat 不会自动加载新安装的插件）。
4. 输入 `@`，选择 `healthworker` / `HealthWorker Skill`。
5. 直接问，例如：
   - `看一下我最近的训练频率`
   - `分析我深蹲最近的进展`
   - `根据我最近 4 周的训练，给一个下周的训练思路`

## 4. 验证

| 检查               | 预期                            |
| ------------------ | ------------------------------- |
| MCP `get_metadata` | 返回版本、时区、数据范围        |
| `search_exercises` | 能解析动作 UUID                 |
| `list_workouts`    | 返回最近训练                    |
| Skill `@` 选择     | 新 chat 里能看到 `healthworker` |
| 创建训练           | 先展示完整内容，再要求用户确认  |

## 5. 常见问题

| 现象                          | 原因                                   | 修复                                            |
| ----------------------------- | -------------------------------------- | ----------------------------------------------- |
| MCP 404                       | URL 里令牌错误，或多了尾部 `/`、`/sse` | 重新从 `MCP_PATH_TOKEN` 生成完整 URL            |
| MCP 认证失败                  | Authentication 选了 OAuth              | 改成 `No authentication`                        |
| MCP 工具不出现                | 连接未保存，或旧 chat 未刷新           | 新建 chat，再测试 `get_metadata`                |
| Skill 卡片显示 `Desktop only` | 上传了旧的集成包/带 CLI 的包           | 改用 `healthworker-skill-plugin-2026-10-28.zip` |
| `@` 里没有 Skill              | 未安装，或用了旧 chat                  | 查看 Plugins → Installed，新开 chat             |
| Skill 安装后仍不可用          | 个人插件 surface 限制                  | 用 desktop app；Web 端继续用 MCP connector 取数 |

## 6. 为什么必须分开

官方规则：

- Standalone skill 主要面向 ChatGPT desktop、Codex CLI、IDE。
- **Web Chat 里的 Skill 必须放在 Plugin 里。**
- Plugin 里如果包含本地 Python CLI，会被标成 **Desktop only**。
- MCP 是远程服务，适合 Web；Skill 是工作流说明，适合作为独立 Skill Plugin。

所以最终组合是：

```text
Web ChatGPT
  ├─ MCP connector → healthworker-mcp → Health Worker API → D1
  └─ Skill Plugin  → 训练流程、分析规则、科学训练知识
```

参考：

- [Build skills](https://learn.chatgpt.com/docs/build-skills)
- [Plugins](https://learn.chatgpt.com/docs/plugins)
- [Submit desktop-only plugins](https://developers.openai.com/plugins/deploy/desktop-only)

## 7. 本地产物

只保留一个包：

```text
skills/healthworker-skill-plugin-2026-10-28.zip
```

- 大小：8.9K
- SHA256：`3a8924d3107ddc5db6300669bd262dcad9f262f6e0105c57aa80bae50ebbca39`
- 版本：2.4.0

MCP 不需要 zip，直接在 **Add custom MCP server** 里配置。

旧集成包、裸 skill 包和 MCP-only zip 已删除，不要再用。

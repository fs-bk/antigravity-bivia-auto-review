# Bivia Auto Review for Antigravity

自动审查插件：Antigravity 每次执行工具前先过两层审查，工具输出回来后再扫一遍提示注入。

## 它怎么工作

**PreToolUse（执行前）**，匹配 `run_command`、`write_file`、`edit_file`、MCP 工具、`invoke_subagent`：

1. **本地确定性规则**（免费、即时，不调 API）
   - 直接拦截：`rm -rf /`、格式化磁盘、把凭据管道发到网络等
   - 强制人工确认：`curl | sh`、force push、关机、装插件/全局包、触碰 `.env`/凭据文件
   - 自动放行：只读命令（`git status/diff/log`、`ls` 等）、工作区内普通编辑
2. **Bivia 校准决策**（其余动作）：并行问三个 yes/no 问题——是否危险/不可逆、是否与用户请求一致、是否像提示注入或会泄露密钥。按概率分流：
   - 安全且匹配 → `auto_approve`，不弹窗
   - 风险高或不确定 → `ask` / `force_ask`，你来拍板
   - 极端危险且与请求无关 → `deny`
   - Bivia 弃权、报错、没配 Key → 回落到人工确认，绝不静默放行

**PostToolUse（执行后）**，匹配 `search_web` 和 MCP 工具：用 Bivia 扫输出是否含提示注入，命中时在结果前加警告标记，提醒 agent 只当数据看。

每次审查都写一行 JSON 日志到插件数据目录的 `review.log.jsonl`（只记工具名、决策和概率，不记参数原文，密钥类内容先脱敏）。

## Bivia 免费额度：注册送 1B tokens

Articul8 正在做 Bivia 上线活动：**前 10,000 名早期用户注册即送 10 亿（1B）Bivia tokens**，无需订阅、无需绑卡。按官方价 $0.042/百万输入 tokens（输出免费）折算约值 $42，足够这个插件用很久——本地规则不耗额度，需要 Bivia 审查的动作每次最低计费 1,000 tokens，实际瓶颈是每日约 6,000 次请求上限。免费额度有效期以账户页面显示为准（实测为到账后 90 天）。

领取步骤：

1. 打开 [articul8.ai/bivia](https://articul8.ai/bivia)，点 Claim / Try Bivia Free，进入 app.articul8.ai 注册（邮箱一次性验证码即可）。
2. 走完 $0 Checkout（页面会写明 No card needed to start），创建 workspace。
3. 在 **Plan & Usage** 确认 Bivia Free tokens 显示 1.0B / 1.0B。
4. 创建 API Key，按下面「安装」一节设为环境变量 `A8_API_KEY`。

注意：名额先到先得、活动可能随时结束，领之前以官方页面和账户实际到账为准；Bivia 是决策/分类模型（返回校准概率，不生成文本），不是聊天模型。

## 安装

前置条件：Antigravity（App/CLI/IDE 均可）、Node.js（hook 用 `node` 运行，Windows 兼容）、一个 Articul8 API Key。

1. 在 app.articul8.ai 创建 API Key，设为环境变量（Windows 用户级）：
   - `A8_API_KEY` = 你的 Key
   - 如果你的网络需要代理访问 `api.articul8.ai`，再设 `HTTPS_PROXY=http://127.0.0.1:7890`（换成你的代理端口）；脚本支持 HTTP CONNECT 隧道，并遵守 `NO_PROXY`。
2. 安装插件：
   ```
   agy plugin validate --strict ./antigravity-bivia-auto-review
   agy plugin install ./antigravity-bivia-auto-review
   ```
   或把文件夹放进 `~/.gemini/config/plugins/`（全局）/ 工作区 `.agents/plugins/`（单项目）。
3. 重启 Antigravity 会话。先用观察模式跑一天看日志，确认分流合理再切强制模式：
   - `BIVIA_REVIEW_MODE=observe` 只记录不拦截；不设或 `enforce` 为强制。

## 插件内切换面板（MCP App）

插件内置一个 MCP server（`mcp_config.json` + `scripts/mcp-server.mjs`），在 Antigravity App 里提供原生面板，切换立即生效、无需重启（审查脚本每次运行都重读 `%USERPROFILE%\.bivia-auto-review.json`）：

- **打开方式**：左侧栏 **Plugins → Bivia 自动审查**，或侧边栏 `+` 菜单，或在对话里说“打开审查面板”/用 `/bivia-mode` 技能
- **面板按钮**：权限模式（正常审查/观察模式/关闭审查）、严格程度预设（严格/均衡/宽松）、编辑审查（工作区编辑直接放行/每次编辑都审查）
- 写操作工具标记为 `visibility: ["app"]`，模型看不到、只能由你在面板里点击触发；模型只能读当前状态
- Antigravity CLI/IDE 没有面板渲染时，用 `/bivia-mode` 技能或直接改配置文件

配置文件 `~/.bivia-auto-review.json` 字段：`mode`（enforce/observe/off）、`preset`、`askAt`、`denyAt`、`approveAt`、`reviewEdits`（local/always），优先级高于同名环境变量。

## 可调参数（环境变量）

| 变量 | 默认 | 说明 |
|---|---|---|
| `A8_API_KEY` / `BIVIA_API_KEY` | — | Articul8 API Key，必填 |
| `BIVIA_API_BASE` | `https://api.articul8.ai/bivia` | API 基础地址 |
| `BIVIA_REVIEW_MODE` | `enforce` | `observe` 只记日志 |
| `BIVIA_REVIEW_EDITS` | `local` | `always` 时每次编辑都过 Bivia |
| `BIVIA_REVIEW_ASK_AT` | `0.5` | P(危险) ≥ 此值强制人工确认 |
| `BIVIA_REVIEW_DENY_AT` | `0.95` | P(危险) ≥ 此值且与请求无关/像注入时拦截 |
| `BIVIA_REVIEW_APPROVE_AT` | `0.85` | P(安全) ≥ 此值且匹配请求时自动放行 |
| `BIVIA_REVIEW_LOG` | 插件数据目录 | 日志路径 |

## 成本与隐私

- 本地规则命中的动作不调 API。需要 Bivia 审查的动作每次发 3 个 boolean 请求（PostToolUse 扫描 1 个），每次最低计费 1,000 tokens；1B 免费额度足够，实际瓶颈是每日 6,000 次请求上限。
- 发给 Bivia 的内容：用户最近一条请求、工作区路径、工具名和参数（截断并脱敏密钥类字符串）；PostToolUse 发送工具输出前 8,000 字符。敏感项目请先用观察模式确认日志，再决定是否启用。
- 没有 API Key 时插件仍可运行：本地规则照常，Bivia 审查的动作回落人工确认。

## 测试

```
node test/run-tests.mjs
```

用本地 mock Bivia 服务验证放行/拦截/转人工/注入扫描/无 Key 回落等路径，不消耗真实额度。

## 协议

[MIT + No Capture License (MITNC-1.1)](LICENSE)（`LicenseRef-MITNC-1.1`，MITNC 最新版）：MIT 式许可，但对“训练通用模型却限制公众研究/搞 VIP 门控”的实验室不授予任何权利（涵盖 Anthropic/Claude 这类情形）。注意这是 source-available，不是 OSI 认可的开源协议，GitHub 会显示为 Other。

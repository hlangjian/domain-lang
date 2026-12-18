# 编辑器集成与发布调研

日期：2026-12-18

目标：让 `.domain` 在 VS Code 和 Zed 中得到 LSP 支持，并明确公开发布需要哪些账号、凭据和步骤。本轮已交付 **只有 grammar、没有 Rust 的 Zed 扩展** 与 `tree-sitter-domain`，并整理为公开的 pnpm + Turborepo monorepo：<https://github.com/hlangjian/domain-lang>。Zed registry PR 由仓库作者本人按 Zed 的 AI policy 审阅和提交；LSP 扩展尚未创建。

## 当前可复用的基础

- `packages/compiler/src/lsp-server.ts` 已实现 LSP over stdio，支持 diagnostics、definition、references、completion、hover 和 formatting。
- 该 server 目前依赖仓库里的 TypeScript 源码和 `tsx`。对外分发前需要先打包成可直接由 Node 运行的 JavaScript，或提供独立可执行文件。
- 已把 toolchain 准备为 npm 包 `domain-lang-cli`，暴露：
  - JS 版 `bin`：`domain-lang`、`domain-lang-lsp`；
  - `exports`：`domain-lang-cli/codegen-sdk` 供自定义生成器使用的类型。
- 旧名字 `domain-lang` 在 npm 上只剩一个已撤回版本的历史记录，因此采用当前未占用的 `domain-lang-cli`。构建、首次发布和 Trusted Publishing 步骤见 [NPM-PUBLISHING.md](NPM-PUBLISHING.md)。

## VS Code

### 本地使用：不必先发布到 Marketplace

`@vscode/vsce` 的 `vsce package` 可以把扩展打成 `.vsix`，用户通过 VS Code 的 “Install from VSIX...” 或：

```powershell
code --install-extension domain-lang-0.1.0.vsix
```

安装。这个路径不需要 Microsoft 账号，也不需要 Marketplace publisher。适合先做本地验证或给少量测试用户。

### 扩展形态

建议目录结构：

```text
editors/vscode/
  package.json        # publisher、engines.vscode、contributes.languages/grammars
  src/extension.ts    # 用 vscode-languageclient 启动 stdio LSP
  server/             # 构建时产出的 JS LSP server（或引用打包后的 domain-lang）
```

`extension.ts` 典型逻辑：

- 创建 `LanguageClient`，`serverModule` 指向打包后的 LSP server 或附带 `domain-lang-lsp` 可执行；
- 通过 stdio 启动；
- `documentSelector` 绑定 `.domain` 文件的语言 ID（建议与 Langium 的 `domain` 保持一致）。

扩展发布前建议把 server bundle 进 `.vsix`，避免要求用户全局安装 Node 包。这条 LSP/编辑器打包链尚未在本项目中实现。

### 发布到 VS Code Marketplace

官方流程见 [Publishing Extensions](https://code.visualstudio.com/api/working-with-extensions/publishing-extension)。当前要点：

1. 在 [Marketplace publisher 管理页](https://marketplace.visualstudio.com/manage) 登录 **Microsoft 账号**，创建唯一 publisher ID/name。这个 ID 会写进 `package.json` 的 `publisher`，创建后不可修改。
2. 发布方式有两种：
   - **传统 PAT**：在 Azure DevOps 生成带 Marketplace `Manage` scope 的 Personal Access Token，`vsce login <publisher>` / `vsce publish`。
   - **推荐的 Trusted Publishing**：由 GitHub Actions 通过 OIDC 发布，不需要保存长期 PAT。在 publisher 设置的 Trusted Publishing 里登记 repository owner、repo、workflow 文件名和环境。
3. 官方文档明确提示 Azure DevOps **全局 PAT 将于 2027-01-27 退役**；现在建议直接采用 GitHub Actions Trusted Publishing。

**需要你办理：** 一个 Microsoft 账号，用于创建 Marketplace publisher；一个 GitHub 仓库（如果采用 Trusted Publishing，需要配置发布 workflow）。如果只做本地 `.vsix`，这两样都暂时不需要。

## Zed

### 已完成的 grammar-only 版本

- `tree-sitter-domain/`：已生成并提交 parser，`grammar.js` + 外部 scanner 支持单行和缩进块 `@description`（块内可含嵌套花括号）。
- `editors/zed/`：已包含 `extension.toml`、`languages/domain/config.toml`、`highlights.scm`、`brackets.scm`、`outline.scm`；**没有 `Cargo.toml`、Rust 代码或 `language_servers`**。
- `extension.toml` 把 `[grammars.domain]` 指向同一个 monorepo（`https://github.com/hlangjian/domain-lang`），用 `path = "tree-sitter-domain"` 和固定的提交引用 grammar；可直接作为 Zed **dev extension** 的候选目录。
- 已通过 `tree-sitter generate`、Tree-sitter corpus（2 个解析用例）及 `tree-sitter parse` 对三个示例文件的验证；highlight query 也已用 Tree-sitter CLI 加载验证。尚未在 Zed 窗口里实际安装 UI 验证，也未执行 Zed 的 WASM grammar 构建。
- 仓库使用 MIT 许可证，根目录和 `editors/zed/LICENSE` 都已包含许可证文本；`extension.toml` 的 `repository` 已指向公开 monorepo。

### 运行所需组成

Zed 的扩展是一个 Git 仓库，核心文件是 `extension.toml`；带语言和自定义 LSP 的扩展还需要 Rust/WASM 代码。官方文档见 [Developing Extensions](https://zed.dev/docs/extensions/developing-extensions) 和 [Language Extensions](https://zed.dev/docs/extensions/languages)。

建议目录骨架：

```text
editors/zed/
  extension.toml
  Cargo.toml
  src/lib.rs
  languages/domain/
    config.toml
    highlights.scm
```

关键点：

- `extension.toml` 声明 `language_servers.domain-lang`，并列出 languages；`languages/domain/config.toml` 必须指出 `@domain` 文件的 `path_suffixes = [".domain"]` 和一个 tree-sitter grammar。
- **Zed 需要 Tree-sitter grammar 才能注册语言。** 现在已有 `tree-sitter-domain`，并在公开 monorepo 中由 `[grammars.domain]` 的 `path` 和固定 `rev` 引用。
- Rust 侧实现 `zed::Extension` 的 `language_server_command` 返回启动命令。按 [Language Servers](https://zed.dev/docs/extensions/languages) 的 API，命令为 `zed::Command`，可以用 `--stdio` 启动我们的 server。
- Zed 发布规则要求 LSP 扩展**不要内嵌语言服务器二进制**，而应通过 API 下载或在用户路径里查找。因此需要一个可下载的发布物：
  1. 最省事：发布 npm 包，扩展用 Zed API 的 npm 安装/下载能力，或调用已有 `node` + 包内 JS；
  2. 更自包含：GitHub Releases 上传各平台独立可执行文件，扩展按 `current_platform()` 下载。
  当前我们的 server 依赖 Node/tsx，因此先发布 npm 包 + 假定用户有 Node 是最短路径；独立二进制是后续增强。Zed 对下载权限有 capability 限制，用户可在 `granted_extension_capabilities` 中收紧，相关说明见 [Extension Capabilities](https://zed.dev/docs/extensions/capabilities)。
- 本地开发不需要发布：安装 Rust via rustup（Zed 需要 `wasm32-wasip2` target，可能自动装），然后在 Zed 的 Extensions 页面用 **Install Dev Extension** 选择扩展目录。tree-sitter grammar、WASI SDK 在带 grammar 的开发中可能需要，Zed 可自动下载 wasi-sdk。

### 发布到 Zed 扩展市场

官方步骤见 [Publishing Guide](https://zed.dev/docs/extensions/publishing/publishing-guide) 和 [Publishing Prerequisites](https://zed.dev/docs/extensions/publishing/prerequisites)。当前要点：

1. 扩展代码必须在 **公开 GitHub 仓库**，ID 使用 kebab-case、唯一、不能包含 `zed` 或 `extension`；如果只是提供 LSP，ID 建议以 `-lsp` 或 `-language-server` 结尾。所有面向用户的文字应为英文，且需要选用允许的许可证。
2. 在 `zed-industries/extensions` 仓库 fork（推荐个人 GitHub 账号），把扩展仓库作为 submodule 加在 `extensions/{extension-id}`，在顶层 `extensions.toml` 添加条目并运行 `pnpm sort-extensions`。
3. 提交 PR，遵守每次 PR 只加/改一个扩展、最多三个 open PR、三周内响应维护者反馈等规则。
4. 合并后由 Zed 打包发布到扩展市场，无需另建 Zed 账号；需要 GitHub 账号和公开仓库。

**需要你办理：** 公开 GitHub 仓库与许可证选择是必需的；Rust 工具链用于构建（可以先本机安装，发布并不需要额外商业账号）。Zed 提交本身不需要购买或注册独立发布者服务。

## GitHub Actions 费用与低成本策略

依据 2026-12-18 可见的 GitHub 官方文档：

- **公开仓库**：标准 GitHub-hosted runner 的使用免费且不限量；larger runners 仍需付费，不能计入免费额度。[GitHub-hosted runners reference](https://docs.github.com/en/actions/reference/runners/github-hosted-runners)
- **私有仓库**：使用量会消耗账户包含的 compute 额度。当前 [Product usage included](https://docs.github.com/en/billing/reference/product-usage-included) 表显示 GitHub Free 每月包含 $12 USD compute usage、500 MB Actions storage；超出后会收费，除非设置了带“达到预算时停止使用”的预算。[Setting up budgets](https://docs.github.com/en/billing/how-tos/set-up-budgets)
- 目前 `tree-sitter-domain` 与 grammar-only Zed 扩展都没有 GitHub Actions workflow；只推送代码、提交 Zed registry PR 不会启动你名下的 Actions。Zed 合并后在自己的基础设施上构建扩展。
- **推荐策略**：把 `tree-sitter-domain` 和 Zed 扩展各自的仓库设为公开；不配置常规 CI，最多保留一个只在 tag / `workflow_dispatch` 时触发的发布 workflow，固定 `ubuntu-latest`、`timeout-minutes`、最小 `permissions`，不上传大型 artifact。再在个人 Billing 里配置一个低金额、达到即停止的预算作为保险。
- **VS Code 的 Trusted Publishing** 使用 GitHub Actions OIDC，需要发布 workflow；如果该 workflow 位于公开仓库，使用标准 runner 免费。若完全不想用 Actions，可以在本地运行 `vsce package`，再到 Marketplace publisher 管理页手动上传 `.vsix`。
- **Zed 发布首版不需要 LSP 构建**：现有 grammar-only 扩展只等待公开仓库、许可证文件（必须在扩展根目录，例如 `editors/zed/LICENSE`；MIT 是 Zed 接受的许可证之一）和 registry PR。
- npm 发布可用本地登录 + OTP，不必依赖 Actions；若以后改用 npm Trusted Publishing，再添加 workflow 即可。

2026-12-18：已创建公开仓库 <https://github.com/hlangjian/domain-lang>，把编译器、Tree-sitter grammar、Zed 扩展和 release 文档作为一个 monorepo 推送。现在唯一新增的 workflow 是 `.github/workflows/publish.yml`，只在 `v*` tag 或手动触发时运行 npm 发布（公开仓库标准 runner，无 `NPM_TOKEN`）。Zed registry 的贡献政策明确要求由人类提交和回复 PR，因此机器人不代写 PR 文案或直接向上游提交 PR。

## 建议的落地顺序

1. 先把 LSP server/CLI 编译成可直接执行的 JS 发行物，选定包名与发布账号（npm 发布需要 npm 账号及 2FA/自动化 token）。
2. 实现 `editors/vscode` 并用 `vsce package` 做本地 `.vsix` 验证；再决定是否办 Microsoft publisher 并配置 GitHub Actions Trusted Publishing。
3. grammar-only 的 `tree-sitter-domain` 与 `editors/zed` 已完成并推送到公开 monorepo；作者本人在 Zed 里验证 dev extension 后，按 Zed AI policy 审阅并提交 registry PR。
4. 之后再实现带 LSP 的 Zed 扩展与 VS Code 扩展；两者都不影响本地先用 dev extension 和 `.vsix`。

本轮已构建并验证 grammar-only Zed 扩展的 Tree-sitter 部分并推送到公开 monorepo；未执行账号注册、`.vsix` 构建、带 LSP 的 Rust Zed 扩展构建或 registry 提交。这些需要你提供/办理账号、公开仓库或本机安装 Rust 工具链后再继续。

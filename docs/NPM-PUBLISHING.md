# npm 工具链发布手册

## 当前状态

`packages/compiler` 已准备为 npm 包 **`domain-lang-cli`**（首次发布前确认名称仍可用；2026-12-18 查询为未占用）。

- 版本：`0.1.0`
- 要求：Node.js >= 22.18
- `bin`：`domain-lang`、`domain-lang-lsp`
- `exports`：`domain-lang-cli/codegen-sdk`
- 构建产物：`dist/`（不入库，`npm pack` 前由 prepack 构建）
- 依赖：运行时只保留 `langium` 与 `vscode-languageserver`
- 许可证：MIT
- 发布 workflow：`.github/workflows/publish.yml`

目前**还没有首次发布**。首次发布需要账号登录；之后的发布可以完全由 GitHub Actions 完成。

## 为什么需要一次人工登录

npm 的 Trusted Publishing 只能在包已存在后，在该包的 npmjs.com Settings 页面配置。因此第一次需要本地登录发布一次；之后 GitHub Actions 用 OIDC 短时令牌发布，不再需要密码或长期 token。

## 首次发布（本地，一次性）

在任意 PowerShell 中：

```powershell
npm login
npm whoami
```

按浏览器或终端提示完成登录和 2FA。如果忘记密码，在 npmjs.com 的登录页用邮箱重置；不要把密码或验证码发给我。

然后在仓库根目录：

```powershell
pnpm install
pnpm --filter domain-lang-cli build
pnpm --filter domain-lang-cli test
cd packages/compiler
npm publish --access public
```

`npm publish` 会触发 `prepack` 重新构建。首次发布会有一次性验证码/2FA 确认。发布后检查：

```powershell
npx -y -p domain-lang-cli domain-lang --help
```

## 配置 Trusted Publisher（首次发布后马上做）

在 npmjs.com 打开 `domain-lang-cli` 包 → **Settings → Trusted publishing → GitHub Actions**，填写：

- Organization or user: `hlangjian`
- Repository: `domain-lang`
- Workflow filename: `publish.yml`
- Environment name: 留空
- 允许直接 publish（否则只能 staged publish，需要人工批准）

也可以尝试 npm CLI（当前 npm 11.13 提供 `npm trust github`；字段以 npmjs.com 页面为准）：

```powershell
npm trust github domain-lang-cli --file publish.yml --repo hlangjian/domain-lang
```

**注意：** 新建的 trusted publisher 配置必须在 2 天内完成一次成功发布来验证，否则会过期。首次手工发布了 `0.1.0` 后，不要马上给 `v0.1.0` 推 tag —— 版本已经存在，workflow 的发布会失败。应当把版本改成 `0.1.1`（或其他未发布版本），提交后再配置 trusted publisher，并在 2 天内推送 `v0.1.1` tag 来验证。

配置完成后，建议在包 Settings → Publishing access 里选择 “Require two-factor authentication and disallow tokens”，进一步减少长期 token 风险。

## 后续自动发布

每次发布改 `packages/compiler/package.json` 的 `version`，提交并推送，然后：

```powershell
git tag v0.1.1
git push origin v0.1.1
```

`.github/workflows/publish.yml` 会在 `v*` tag 或手动 `workflow_dispatch` 时运行：

1. checkout；
2. 安装 pnpm 11.20.0 与 Node 24；
3. `pnpm install --frozen-lockfile`；
4. 构建并运行测试；
5. `npm publish --provenance --access public`。

Workflow 只有 `contents: read` 和 `id-token: write` 权限，**没有 `NPM_TOKEN`**。发布使用 GitHub OIDC 换来的短时 npm token，并带 provenance。

## GitHub Actions 费用

仓库是公开的，workflow 只用标准 `ubuntu-latest` runner；按 GitHub 当前文档，公开仓库的标准 runner 免费且不限量。Workflow 只在 tag 或手动触发时运行，不在普通 push 上运行。仍建议在 Billing 里设置一个低金额、达到即停止的预算作为保险。

参考：

- <https://docs.npmjs.com/trusted-publishers>
- <https://docs.npmjs.com/cli/v11/commands/npm-trust>
- <https://docs.github.com/en/actions/reference/runners/github-hosted-runners>

## 当前等待的下一步

1. 你在本机执行 `npm login` 并确认 `npm whoami` 成功（不要把密码或 OTP 发出来）；
2. 之后本地 `npm publish --access public` 首次发布、npmjs.com 配置 Trusted Publisher；
3. 提升版本并推 tag，让 Actions 完成带 provenance 的自动发布。

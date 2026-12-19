# npm 发布手册

## 当前状态

只有一个可发布包：**`domain-lang`**（位于 `packages/domain-lang`）。
builders、分析器、TypeScript/OpenAPI 生成器和 CLI 都在这个包里；它没有
运行时依赖。尚未发布到 npm，npm 账号的 2FA 恢复仍在等待用户处理。

注意：npm registry 里仍保留 `domain-lang@0.0.5` 于 2026-01-18 撤回留下的
unpublished 记录（`npm view domain-lang` 返回 E404 Unpublished）。首次发布前
请登录后确认该名称可重新发布；若不可用，使用 scoped 名称作为 fallback。

- 当前版本：`0.1.0`
- `bin`：`domain-lang`
- `exports`：根入口导出 builder、core API、TS/OpenAPI generators
- `files`：只打包 `dist`；npm 自动附带 README/LICENSE
- 要求 Node.js >= 22.18
- 发布 workflow：`.github/workflows/publish.yml`

## 发布脚本

`scripts/release-npm.mjs` 会：

1. 检查 tag（如果存在）等于 `v<version>`
2. 用 `pnpm pack` 生成 tarball，检查没有 `workspace:` 依赖残留
3. `publish` 模式执行 `npm publish <tarball> --access public`，CI 中加 `--provenance`

本地只打包验证：

```powershell
pnpm install --frozen-lockfile
pnpm run build
node scripts/release-npm.mjs pack
```

产物在 `tmp/npm-release/`（已忽略）。

## 首次发布（本地，一次性）

Trusted Publishing 只能在包已存在后配置：

```powershell
npm login
npm whoami
pnpm install --frozen-lockfile
pnpm run build
pnpm run test
node scripts/release-npm.mjs publish
```

本地发布不带 provenance；npm 可能要求一次 2FA 确认。

```powershell
npm view domain-lang@0.1.0 version
```

## 配置 Trusted Publisher

在 npmjs.com 打开 `domain-lang` → Settings → Trusted publishing → GitHub Actions：

- Organization or user: `hlangjian`
- Repository: `domain-lang`
- Workflow filename: `publish.yml`
- Environment name: 留空
- 允许直接 publish（不是 staged publish）

也可以尝试 CLI：

```powershell
npm trust github domain-lang --file publish.yml --repo hlangjian/domain-lang
```

**注意：** Trusted Publisher 配置需要 2 天内完成一次成功发布验证。首次发布
`0.1.0` 后，把版本改成 `0.1.1`，再推 `v0.1.1` tag 验证 OIDC + provenance 自动发布。

## 后续自动发布

```powershell
git tag v0.1.2
git push origin main v0.1.2
```

Workflow 运行：`pnpm install --frozen-lockfile` → `pnpm run build` →
`pnpm run test` → `node scripts/release-npm.mjs publish --provenance`。
Workflow 只有 `contents: read` 和 `id-token: write` 权限，没有 `NPM_TOKEN`。

参考：

- <https://docs.npmjs.com/trusted-publishers>
- <https://docs.npmjs.com/cli/v11/commands/npm-trust>
- <https://docs.npmjs.com/cli/v11/commands/npm-publish>

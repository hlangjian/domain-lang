# npm 工具链发布手册

## 当前状态

三个包均**尚未发布**，npm registry 尚未占用；npm 账号的 2FA 恢复仍在等待用户处理。

| 顺序 | npm 包 | 目录 | 运行时依赖 |
|---:|---|---|---|
| 1 | `domain-lang-core` | `packages/core` | 无 |
| 2 | `domain-lang-schema` | `packages/schema` | `domain-lang-core` |
| 3 | `domain-lang-codegen` | `packages/codegen` | `domain-lang-core`、`domain-lang-schema` |

当前版本都是 `0.1.0`：

- 版本必须一致；`scripts/release-npm.mjs` 遇到混合版本会失败
- `publishConfig.access = public`
- `files` 只打包 `dist`；npm 自动附带各包 README 和 LICENSE
- 每个包的 `repository.directory` 指向自己的目录
- 要求 Node.js >= 22.18
- 发布 workflow：`.github/workflows/publish.yml`

## 发布脚本

根目录脚本的依赖顺序：

```text
domain-lang-core → domain-lang-schema → domain-lang-codegen
```

`scripts/release-npm.mjs` 会：

1. 检查所有包版本一致，以及 tag（如果存在）等于 `v<version>`
2. 用 `pnpm pack` 生成全部 tarball，检查 `workspace:*` 已改写为精确版本
3. `publish` 模式按顺序逐个执行 `npm publish <tarball> --access public`，CI 中加 `--provenance`

本地只打包验证：

```powershell
pnpm install --frozen-lockfile
pnpm run build
node scripts/release-npm.mjs pack
```

产物在 `tmp/npm-release/`（已忽略）。

## 首次发布（本地，一次性）

Trusted Publishing 只能在包已存在后，在每个包的 npmjs.com Settings 页面配置。

```powershell
npm login
npm whoami
pnpm install --frozen-lockfile
pnpm run build
pnpm run test
node scripts/release-npm.mjs publish
```

本地发布不带 provenance；npm 可能为每个包要求一次 2FA 确认。发布后检查：

```powershell
npm view domain-lang-core@0.1.0 version
npm view domain-lang-schema@0.1.0 version
npm view domain-lang-codegen@0.1.0 version
```

## 为三个包配置 Trusted Publisher

每个包的 npmjs.com Settings → Trusted publishing → GitHub Actions：

- Organization or user: `hlangjian`
- Repository: `domain-lang`
- Workflow filename: `publish.yml`
- Environment name: 留空
- 允许直接 publish（不是 staged publish）

也可以尝试 CLI（字段以 npmjs.com 页面为准）：

```powershell
npm trust github domain-lang-core --file publish.yml --repo hlangjian/domain-lang
npm trust github domain-lang-schema --file publish.yml --repo hlangjian/domain-lang
npm trust github domain-lang-codegen --file publish.yml --repo hlangjian/domain-lang
```

**注意：** 新 Trusted Publisher 配置需要在 2 天内完成一次成功发布来验证。
首次发布 `0.1.0` 后，不要推 `v0.1.0` tag（版本已存在）。将三个包统一改成
`0.1.1` 再推 `v0.1.1` tag 验证 OIDC + provenance 自动发布。

## 后续自动发布

每次在同一提交中更新三个包的版本，然后：

```powershell
git tag v0.1.2
git push origin main v0.1.2
```

`.github/workflows/publish.yml` 在 `v*` tag 或手动 `workflow_dispatch` 时运行：

1. `pnpm install --frozen-lockfile`
2. `pnpm run build`
3. `pnpm run test`
4. `node scripts/release-npm.mjs publish --provenance`

Workflow 只有 `contents: read` 和 `id-token: write` 权限，没有 `NPM_TOKEN`。

## 当前等待的下一步

1. 用户找回 npm 账号 2FA 并完成 `npm login` / `npm whoami`
2. 首次发布三个 `0.1.0` 包
3. 在三个包上分别配置 Trusted Publisher
4. 统一升到 `0.1.1`，推 `v0.1.1` tag 验证自动发布

参考：

- <https://docs.npmjs.com/trusted-publishers>
- <https://docs.npmjs.com/cli/v11/commands/npm-trust>
- <https://docs.npmjs.com/cli/v11/commands/npm-publish>

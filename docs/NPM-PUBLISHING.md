# npm 工具链发布手册

## 当前状态（2026-12-19）

四个包均**尚未发布**，npm registry 查询均为 404；npm 账号的 2FA 恢复仍在等待用户处理。

| 顺序 | npm 包 | 目录 | 运行时依赖 |
|---:|---|---|---|
| 1 | `domain-lang-core` | `packages/core` | 无 |
| 2 | `domain-lang-schema` | `packages/schema` | `domain-lang-core` |
| 3 | `domain-lang-codegen` | `packages/codegen` | `domain-lang-core`、`domain-lang-schema` |
| 4 | `domain-lang-cli` | `packages/compiler` | `domain-lang-core`、Langium、VS Code LSP |

四包当前版本都是 `0.1.0`。共同的约定：

- 版本必须一致；`scripts/release-npm.mjs` 遇到混合版本会直接失败
- `publishConfig.access = public`
- `files` 只打包 `dist`；npm 会自动附带各包 README 和 LICENSE
- 所有包在 `package.json` 中声明同一 GitHub 仓库以及各自的 `repository.directory`
- 要求 Node.js >= 22.18
- 发布 workflow：`.github/workflows/publish.yml`

## 发布脚本

根目录脚本集中定义了严格的依赖发布顺序：

```text
domain-lang-core → domain-lang-schema → domain-lang-codegen → domain-lang-cli
```

`scripts/release-npm.mjs` 做三件事：

1. 检查四个包版本一致，以及 release tag（如果存在）等于 `v<version>`
2. 用 `pnpm pack` 生成所有 tarball，验证 `workspace:*` 已经改写成精确版本，并且内部依赖版本等于当前版本
3. `publish` 模式按上面的顺序**逐个**执行 `npm publish <tarball> --access public`（CI 中再加 `--provenance`）

所有 tarball 在**第一个包发布前**就全部打包并验证完毕，避免发布到一半才发现后面的包缺 dist 或 workspace 依赖没改写。

本地只打包、不发布：

```powershell
pnpm install --frozen-lockfile
pnpm run build
node scripts/release-npm.mjs pack
```

产物位于 `tmp/npm-release/`，该目录被 `.gitignore` 忽略。检查完成后可以删除。

## 首次发布（本地，一次性）

Trusted Publishing 只能在包已经存在后，在 npmjs.com 的包 Settings 页面配置。因此四个包的第一次发布需要本地登录：

```powershell
npm login
npm whoami
```

按浏览器或终端提示完成登录和 2FA。不要把密码或验证码发给我。

然后从仓库根目录执行：

```powershell
pnpm install --frozen-lockfile
pnpm run build
pnpm run test
node scripts/release-npm.mjs publish
```

`publish` 会先执行 `pack`，再按 core → schema → codegen → cli 的顺序发布四个 `0.1.0` tarball。本地发布不带 provenance，npm 可能会为每个包要求一次 2FA 确认。

发布后检查四个包：

```powershell
npm view domain-lang-core@0.1.0 version
npm view domain-lang-schema@0.1.0 version
npm view domain-lang-codegen@0.1.0 version
npm view domain-lang-cli@0.1.0 version
```

## 为四个包配置 Trusted Publisher

首次发布后，打开每个包的 npmjs.com **Settings → Trusted publishing → GitHub Actions**，都填写：

- Organization or user: `hlangjian`
- Repository: `domain-lang`
- Workflow filename: `publish.yml`
- Environment name: 留空
- 允许直接 publish（不是 staged publish）

也可以使用 npm CLI（字段以 npmjs.com 页面为准）：

```powershell
npm trust github domain-lang-core --file publish.yml --repo hlangjian/domain-lang
npm trust github domain-lang-schema --file publish.yml --repo hlangjian/domain-lang
npm trust github domain-lang-codegen --file publish.yml --repo hlangjian/domain-lang
npm trust github domain-lang-cli --file publish.yml --repo hlangjian/domain-lang
```

**注意：** 新建 Trusted Publisher 配置需要在 2 天内完成一次成功发布来验证，否则会过期。四个包都首次发布 `0.1.0` 后，不要马上推 `v0.1.0` tag——版本已经存在，workflow 会失败。应当把四个包的版本一起改成 `0.1.1`，提交后推送 `v0.1.1` tag 来验证。`scripts/release-npm.mjs` 会检查 tag 与版本是否一致。

配置完成后，建议在包 Settings → Publishing access 里选择 “Require two-factor authentication and disallow tokens”，进一步减少长期 token 风险。

## 后续自动发布

每次发布在**同一个提交**中更新四个包的版本，然后提交并推送：

```powershell
# 例如把四个 package.json 的 version 从 0.1.1 改成 0.1.2
git tag v0.1.2
git push origin main v0.1.2
```

`.github/workflows/publish.yml` 在 `v*` tag 或手动 `workflow_dispatch` 时运行：

1. checkout；
2. 安装 pnpm 11.20.0 与 Node 24；
3. `pnpm install --frozen-lockfile`；
4. `pnpm run build`；
5. `pnpm run test`；
6. `node scripts/release-npm.mjs publish --provenance`：
   - 检查四包版本一致和 tag 匹配；
   - 打包并验证所有 tarball；
   - 按 core → schema → codegen → cli 顺序用 `npm publish <tarball> --provenance --access public` 发布；
   - npm 通过 GitHub OIDC 换取短时发布 token。

Workflow 只有 `contents: read` 和 `id-token: write` 权限，**没有 `NPM_TOKEN`**。

## 当前等待的下一步

1. 用户找回 npm 账号 2FA 并完成 `npm login` / `npm whoami`；
2. 按“首次发布”顺序发布四个 `0.1.0` 包；
3. 在四个包上分别配置 Trusted Publisher；
4. 四包一起升到 `0.1.1`，推 `v0.1.1` tag 验证 OIDC + provenance 自动发布。

不要在本机执行第 2 步之前推任何 `v*` tag。

参考：

- <https://docs.npmjs.com/trusted-publishers>
- <https://docs.npmjs.com/cli/v11/commands/npm-trust>
- <https://docs.npmjs.com/cli/v11/commands/npm-publish>

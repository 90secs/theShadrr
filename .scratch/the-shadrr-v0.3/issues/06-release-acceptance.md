# 06 · 整体验收与版本同步

Status: resolved

**Blocked by:** 05

[0.3 规格](../spec.md)

**交付**　0.3 的浏览器主流程可以重复验收，界面、包版本和 README 同步说明新版行为。

- [x] 生产版真实 WebGL 2 浏览器验收覆盖签名场景、多图导入/拖入、编辑和撤销、缺图恢复与 0.2 迁移、三种格式实际下载及兼容性提示。
- [x] 单测、Lint、生产构建和 GitHub Pages 子路径构建均通过，记录运行环境和结果。
- [x] 包和界面显示 0.3.0，README 说明新图层规则和可复现的验收入口。

## Comments

- 验收环境为 Debian 13、Node.js 24.19.0、npm 11.9.0、Vite 8.3.0、Playwright 1.62.1 和 Chromium 154.0.8037.57。浏览器使用无头 Chromium 与 SwiftShader 运行 WebGL 2，兼容性用 Chromium 的 `--disable-webgl` 单独验证。
- `npm ci --cache /workspace/.cache/npm --no-audit --no-fund`、`npm test`、`npm run lint`、`npm run build` 和 `git diff --check` 均通过。54 项单测通过，生产构建包含 TypeScript 检查。新增的版本断言先在旧生产构建上检出了 `v0.2.0`。
- GitHub Pages 工作流的 `npm run build -- --base /theShadrr/` 通过。静态服务器将产物挂载到 `/theShadrr/`，首页、JavaScript、CSS 和图标均返回 HTTP 200，工作台首页链接指向 `/theShadrr/`。
- 根路径使用 `npm run preview -- --host 127.0.0.1 --port 5174 --strictPort`。子路径使用 Python 3.12.14 的 `http.server` 在 5175 端口提供静态目录。两个生产构建均通过同一验收入口的全部检查。

```sh
playwright_module='/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs'
PREVIEW_URL=http://127.0.0.1:5174/ BROWSER_EXECUTABLE_PATH=/usr/bin/chromium node scripts/verify-v03-release.mjs "$playwright_module"
PREVIEW_URL=http://127.0.0.1:5175/theShadrr/ BROWSER_EXECUTABLE_PATH=/usr/bin/chromium node scripts/verify-v03-release.mjs "$playwright_module"
```

- 浏览器验收覆盖透明 Logo 与抖动层换序、多选和拖入、图层与画布手势、撤销/重做、逐层恢复、0.2 设置迁移、实际下载 PNG/JPG/WebP、版本号和桌面兼容提示。逐层补图后对比恢复前后的预览与 PNG，迁移测试对比独立 0.2 构建的参考像素。另用已有的 0.2 对照文件核对迁移 PNG，结果逐字节一致。
- 状态栏从 `package.json` 读取版本。README 记录 0.3 功能及验收命令，并将历史验收命令指向 0.2 基线提交 `30b8784`。

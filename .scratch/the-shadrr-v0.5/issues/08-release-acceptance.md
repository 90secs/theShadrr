# 08 · 核对 0.5.0 发布、既有作品和实际下载

Status: resolved

**Blocked by:** 07

[0.5.0 规格](../spec.md) · 用户故事 1、10–13

**交付**　核对版本、使用说明、旧版回归、部署路径与实际成品，记录完整复验入口。

## 验收标准

- [x] 包版本与界面显示 0.5.0。更新 README 中的 ASCII 入口、主要操作和复验命令。
- [x] 运行单测、Lint、类型检查与生产构建。分别在根路径和 GitHub Pages 子路径运行生产版浏览器验收。
- [x] 执行 v0.4 回归，确认原作品恢复及旧效果流程。含透明素材的混排作品可刷新补图并复现。
- [x] 用常规尺寸素材实际下载并解码 PNG、JPG、WebP，核对固定画布尺寸、相同布局及各格式透明度行为。汇总通过项、环境、复验命令和未验证项。

## Comments

发布验收使用常规尺寸素材。4K 预览与导出延期，早期构建记录见 [工单 07](07-workbench-and-performance.md#comments)。

最终生产构建通过 75 项单测、Lint、两种基础路径下的 TypeScript 和 Vite 构建，以及 `git diff --check`。包和界面显示 0.5.0，README 已记录 ASCII 操作和复验入口。

使用 Chromium 154.0.8037.57 / SwiftShader WebGL 2，在根路径和本地模拟 GitHub Pages 的 `/theShadrr/` 子路径分别运行 `node scripts/verify-v05-release.mjs`。两次退出码均为 0，每个路径各通过 28 组，其中 12 组为 ASCII，16 组为版本、兼容性及旧功能回归。两份日志经 `cmp` 比较完全一致，见 `/tmp/theshadrr-v05-root-acceptance.log` 和 `/tmp/theshadrr-v05-pages-acceptance.log`。

旧作品复验覆盖 v0.4 Custom Dither 参数、补图后的预期 RGBA、新增 ASCII 后撤销回到原 PNG，以及 v0.3 黑白和 RGB 参考像素、v0.2 恢复、64 种 Dither 双图案组合、色板、取色和历史。混排作品刷新补回两张图后保持文档设置和 PNG 一致。实际下载并解码 PNG、JPG、WebP，核对固定尺寸及布局，PNG 与完整预览逐像素一致，JPG 以白色合成，WebP 保留 alpha。

复验时以 `npm run build` 构建并在 `http://127.0.0.1:5174/` 预览根路径。子路径用 `npm run build -- --base /theShadrr/ --outDir /tmp/theshadrr-v05-pages-dist` 构建，预览该产物后以 `PREVIEW_URL=http://127.0.0.1:5175/theShadrr/` 运行同一验收入口。浏览器路径使用 `BROWSER_EXECUTABLE_PATH=/usr/bin/chromium`，Playwright 模块可按 README 作为脚本参数传入。800×450 的性能与恢复记录见 [工单 07](07-workbench-and-performance.md)。

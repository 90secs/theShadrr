# 15 · 核对 0.4.0 版本与完整交付流程

Status: resolved

**Blocked by:** 14

[0.4.0 规格](../spec.md) · 用户故事 1–3、22–27

**交付**　从旧版作品或空白画布进入 0.4.0，编辑并下载成品，提供可复验的发布检查记录。

## 验收标准

- [x] 包版本和界面显示 0.4.0，使用说明覆盖 Dither、参数记忆、补图、验收入口与运行环境。对齐新名称的验收继续覆盖旧作品和其他七个效果。
- [x] 通过单元测试、Lint、类型检查和生产构建。在根路径及 GitHub Pages 子路径运行完整浏览器验收，包含 64 种组合、1023/1024 px 入口与无 WebGL 2 提示。
- [x] 对旧版样本复核迁移、透明 Logo 换序、保存后补图和固定画布导出。实际下载并解码 PNG、JPG、WebP，分别核对无损像素、白底、透明度和尺寸。
- [x] 汇总自动化、人工视觉与性能结果、使用的参考版本和未通过项。说明复验方式及任何与规格初值的差异。

## Comments

0.4.0 生产版在 Chromium 154.0.8037.57 / SwiftShader WebGL 2 上完成本地验收。执行 `npm test`（3 个文件、61 项通过）、`npm run lint`、`npm run build`（含 TypeScript）、`git diff --check`。另用 `npm run build -- --base /theShadrr/` 将产物挂载到本地子路径。按 README 指定 PREVIEW_URL，分别在根路径和 /theShadrr/ 运行 `node scripts/verify-v04-release.mjs`，两次均通过全部 16 组检查，日志一致。覆盖 1023/1024 px、无 WebGL 2、八个效果、0.2 补图、0.3 基线 93b2ffe 的三组 RGBA 摘要、混排、64 个图案组合、颜色、历史、吸管和 PNG/JPG/WebP 实际下载解码。

视觉与性能详见 [工单 14](14-workbench-acceptance.md)，可独立运行 `node scripts/verify-v04-performance.mjs` 复查。色板沿用规格推荐值，扰动校准见 [工单 07](07-seed-and-distortion.md)，加权采样见 [工单 12](12-randomize-all.md)。本轮未留下失败用例。大图采用拖动期快速预览，软件渲染下最终刷新仍较慢。未进行物理 GPU 测速或线上部署。

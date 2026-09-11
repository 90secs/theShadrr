# 11: 高质量图片导出

**What to build:** 用户可将完整效果链的结果导出为 PNG、JPG 或 WebP，并为 JPG/WebP 选择质量；导出在本地进行并呈现明确的处理状态。

**Blocked by:** 04: 半调效果; 05: 色彩映射效果; 06: 网格渐变效果与画布控制点; 07: 像素拉伸效果; 08: 高斯模糊效果; 09: 撤销、重做与效果层重置.

**Status:** resolved

- [x] 用户可选择 PNG、JPG 或 WebP 导出。
- [x] 用户可选择 JPG/WebP 的质量。
- [x] PNG 保留透明度，JPG 将透明区域合成到白色背景。
- [x] 导出采用完整效果链的高质量本地渲染，并在耗时时显示状态。

## Answer

- Editor Document 提供经过验证的导出设置和不可变文档快照导出计划；允许 PNG/JPG/WebP，质量范围为 0–1，输出尺寸采用导入后最高分辨率（最长边不超过 4096px）。
- 本地导出重新执行完整 WebGL 效果链，不包含预览缩放、平移和网格控制点；PNG/WebP 保留透明度，JPG 编码前合成白底。导出面板显示处理中、成功和失败状态，编码期间禁止重复下载，并清理 GPU 和下载 URL 资源。
- TDD 沿用 Editor Document seam，两轮先失败后通过；全部 35 项测试、`npm run build`、`npm run lint`、`git diff --check` 通过。
- `scripts/verify-export.mjs` 在真实 Edge 浏览器完成本地图片导入与 PNG/JPG/WebP 下载，验证文件签名、尺寸、方向、透明度与白底、六效果完整链和重排差异、JPG/WebP 质量差异、处理/完成状态、1024px 布局及无页面错误。
- 仅完成本地导出；任务 12 的视觉打磨和 Vercel 发布未开始。

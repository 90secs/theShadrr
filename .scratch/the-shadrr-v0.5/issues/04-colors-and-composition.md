# 04 · 独立着色并控制透明度和字符交叠

Status: resolved

**Blocked by:** 03

[0.5.0 规格](../spec.md) · 用户故事 6–10、12

**交付**　将格子的采样颜色和字形选择绘制为可堆叠的前后景，并允许透明与超出格边界的字符。

## 验收标准

- [x] 白字黑底作为默认。前景、背景可独立启用 Solid、Original、Palette 或 Transparent。用受控输入核对各模式及相互组合，Original 和 Palette 对同格使用统一的颜色。
- [x] 以不透明样本核对 Palette 的最近颜色和无抖动结果。内置与 Custom 由相同的最近色路径处理，两套 Custom 的实际渲染和恢复见 [工单 06](06-palette-and-eyedropper.md)。
- [x] 用大字符或旋转字符验证可跨格且背景先绘制。交叠时高亮度字形优先，同亮度下顺序固定且可复现。
- [x] 在透明、半透明、不透明区域核对 Preserve Alpha 默认开启及逐像素 alpha 上限。Transparent 前景产生字形镂空，Transparent 背景保留透明区域。关闭 Preserve Alpha 后可在原本透明处生成背景。

## Comments

阶段生产版 Chromium 154 / SwiftShader 的 `node scripts/verify-v05-ascii-composition.mjs` 通过。测试逐像素检查 16 种前景和背景模式组合、同格统一原图色、最近色无抖动、大字形跨格、亮盖暗及等亮绘制顺序。检查三档输入 alpha、前景镂空、透明背景与关闭 Preserve Alpha 后的背景覆盖。实际下载并解码确认 PNG 与全精度预览逐像素相同，JPG 使用白底，WebP 保留 alpha。缩放和平移后 PNG 字节不变。

最近色使用 OKLab 距离，相等时取数值较小的 RGB 色。交叠优先比较未经 Gamma 调整的 Rec.709 亮度，等亮时后面的格优先，按行再按列。启用 Preserve Alpha 时，由输入像素 alpha 限制效果像素覆盖，镂空和透明背景仍由各自遮罩决定。

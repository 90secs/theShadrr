# 03 · 用网格取样并按四种模式分配字符

Status: resolved

**Blocked by:** 01、02

[0.5.0 规格](../spec.md) · 用户故事 3–7

**交付**　可独立控制效果的采样网格和字符选择，并复现不同映射和阈值下的画面。

## 验收标准

- [x] 验证 Size、Aspect Ratio、Character Scale、整体旋转、单字符旋转及横纵偏移的默认与范围。最窄网格实际格宽至少 1 px，字符缩放与单字符旋转可独立调整。
- [x] 用格内不同亮度和颜色的受控输入检查 Center、Average、Min、Max。Min、Max 取得极值样本及其对应颜色。
- [x] 用灰阶样本核对 Density 和 Sequence 的暗到亮顺序、Levels 等间距保留首尾、Gamma 只影响字符映射和 Invert 反转映射。Binary 使用完整两字符映射。
- [x] Random 复用种子和坐标的确定性分配，阈值改变或 Invert 切换后同一可见格保留原先字符。Repeat 跨行延续序列，被隐藏格仍占顺序。用阈值两侧的样本核对显隐方向反转。

## Comments

阶段生产版 Chromium 154 / SwiftShader 通过 `node scripts/verify-v05-ascii-characters.mjs` 和 `node scripts/verify-v05-ascii-composition.mjs`。浏览器逐像素核对平移、网格与字形独立旋转、字符缩放及 1 px 最窄格。四种采样在已知格内得到预期颜色，Gamma 改变字形选择时保留采样色。灰阶、Binary、Random 同坐标阈值与种子历史、Repeat 跨行及隐藏格均通过。

网格以未旋转画布左上角为原点，绕画布中心顺时针旋转，X/Y 偏移按画布轴应用。Center 以预乘 alpha 双线性取样，边界钳位。Average 按 alpha 加权。Min 与 Max 跳过全透明样本，等亮时取扫描中先遇到的样本。Gamma 使用亮度的 `1 / Gamma` 次幂。Random 与 Repeat 在亮度大于等于阈值时显示，Invert 取其补集。Repeat 的行步长为画布宽除以格宽后向上取整。

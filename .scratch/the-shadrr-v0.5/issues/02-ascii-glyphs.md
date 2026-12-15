# 02 · 使用七个等宽字符集和两种字形渲染

Status: resolved

**Blocked by:** 无

[0.5.0 规格](../spec.md) · 用户故事 1–3、5

**交付**　提供渲染和只读预览共用的固定等宽字形与排序数据。

## 验收标准

- [x] 核对七个内置字符集，包括固定字符顺序、Extended 的 70 个字符、Classic/Extended/Minimal/Blocks 的前导空格和 Blocks 灰阶字形。两种掩模均有固定等宽字槽，空格的覆盖率为零。
- [x] Pixel 是默认字形风格，掩模只含零和最大覆盖值。Smooth 掩模包含中间覆盖值，两套字形的位置一致。
- [x] Density 次序按所选字形的实际覆盖面积从低到高，等覆盖结果稳定。Sequence 保留内置次序。渲染与预览调用相同字形和顺序接口，预览可取得映射与子集所需的数据。
- [x] 在生产版浏览器核对实际渲染、预览字形一致性、符号可辨识度与 Extended 换行。见 [网格工单](03-grid-and-mapping.md)和[面板工单](05-panel-and-modes.md)。

## Comments

字形专项 5 项通过，专项 TypeScript（`--ignoreConfig --noEmit --strict`）和 oxlint 检查通过。Pixel 使用 X.Org Misc Fixed 6×10，Smooth 使用 DejaVu Sans Mono 2.37 的 24×40 抗锯齿掩模。覆盖值从各自实际掩模累加，相同覆盖率时保留集合内顺序。Numeric 的 Pixel Density 顺序为 `7014236985`，Smooth 为 `7123546908`，Sequence 的 Levels 3 为 `059`，反转后为 `950`。Extended 完整列表见 `src/ascii-glyphs.ts`，源字体许可见 `public/ascii-glyphs.LICENSE.txt`，可使用 `scripts/generate-ascii-glyph-data.py` 重建掩模。字形实现验收报告记录生成物经 `cmp` 核对一致，本次复核的 `src/ascii-glyph-data.ts` SHA-256 为 `ec75103fb2fc4c4bb2ca0ef9b5f1ca71095584d2d00edd8bd124cb8f00e9adbf`。

生产版根路径的 `node scripts/verify-v05-ascii-characters.mjs` 通过。检查七套字符集和两种字形的等宽预览、非空字符掩模、抗锯齿边缘、Density 顺序以及 Extended 换行。原生掩模尺寸下比较 Pixel 和 Smooth 字形预览与实际画布像素。1024×768 和 1440×960 桌面字形检查见 [面板工单](05-panel-and-modes.md)。

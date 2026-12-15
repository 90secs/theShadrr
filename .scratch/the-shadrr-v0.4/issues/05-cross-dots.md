# 05 · 生成十字与聚集点纹理

Status: resolved

**Blocked by:** 03

[0.4.0 规格](../spec.md) · 用户故事 4、7、12

**交付**　设计师能从有棱角的十字调到圆头十字，也能选择交错排列的聚集点抖动。

## 验收标准

- [x] Cross 的臂长、粗细和圆角分别支持 0–100%，同时可通过通用旋转得到 X 形。各控件可单独改变可见结果。
- [x] Dots 支持 Grid、Staggered、圆度 0–100% 和 Cluster Size 2–16。能从方形过渡到圆形并观察有限精度的聚集阶梯。
- [x] 使用已知渐变检查极值、参数记忆、量化层次和 alpha。对照预览与实际 PNG，并回归独立 Halftone 的使用流程。

## Comments

`scripts/verify-v04-patterns.mjs` 从已知明度色块逐项改变臂长、粗细、圆角、排列、圆度与簇大小，确认两槽变化及记忆。几何文字样本可见十字轮廓，透明文字保持边缘覆盖率，扰动聚集点与蓝噪声混合后 PNG 和预览一致。`verify-v03-single-image-layer.mjs` 回归独立 Halftone。

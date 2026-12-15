# 05 · 在新版面板选择字符模式和调整网格

Status: resolved

**Blocked by:** 01、02

[0.5.0 规格](../spec.md) · 用户故事 1–7、10–11

**交付**　在常规编辑流程用与 Dither 一致的面板和数值控件添加、配置及重置 ASCII。

## 验收标准

- [x] 菜单中「字符画 ASCII」紧随「抖动 Dither」。添加后显示六个默认展开的分区，整层重置常驻，可在已有桌面入口正常操作控制区和画布。
- [x] 四个字符模式单选。Density 和 Sequence 显示 Gamma 和 Levels，Binary 隐藏 Levels。Random 和 Repeat 显示 Threshold，只有 Random 显示 Seed 和骰子。同一控件的配置可按模型规则独立记忆。
- [x] 字符集下方显示只读实时字形。Pixel、Smooth、Levels 和 Invert 在适用模式中即时更新，Random/Repeat 显示可用集合，Extended 换行且完整可读。
- [x] 使用滑杆、可编辑数值、键盘和现有数值横拖操作 Grid 与字符参数，检查数值、单位和画面反馈。复核整层重置、单步历史，以及 ASCII 分区跨层记忆与 Dither 独立。

## Comments

生产版根路径 `node scripts/verify-v05-ascii-characters.mjs` 通过。覆盖菜单顺序、新层默认、条件控件、真实字形预览、网格数值范围、键盘与拖动、重置撤销、分区折叠跨层记忆及刷新。面板专项在 Chromium 154 / SwiftShader 的 1024×768 与 1440×960 视口检查通过，含 Shift 精调与一次连续拖动的撤销。Dither 专项 `node scripts/verify-v04-panel.mjs` 通过。日志为 `/tmp/theshadrr-ascii-panel-check.log` 和 `/tmp/theshadrr-ascii-dither-panel-regression.log`，截图为 `/tmp/theshadrr-ascii-1024.png` 和 `/tmp/theshadrr-ascii-1440.png`。

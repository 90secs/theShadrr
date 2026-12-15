# 01 · 添加、恢复和撤销字符画图层

Status: resolved

**Blocked by:** 无

[0.5.0 规格](../spec.md) · 用户故事 1、3–4、8、10–11、13

**交付**　文档能创建、校验、保存和恢复 ASCII，各图层的操作纳入既有历史与补图流程。

## 验收标准

- [x] 使用公开编辑操作添加两层 ASCII，核对规格默认值、有限值与范围、非法编辑对现有状态和历史的影响。ASCII 图层使用现有显隐、排序、混合和不透明度设置。
- [x] 切换字符集重置 Levels 到该集上限，切换前景和背景的配色模式可找回各自设置。模型的种子编辑、整层重置及连续调参各经一次撤销和重做恢复相应状态。
- [x] 整层重置恢复效果初始设置和参数记忆，沿用现有图层身份与合成属性处理。ASCII 的六区展开偏好跨层、刷新可记忆，独立于 Dither 和编辑历史。
- [x] 通过文档 API 保存并重读含多图、Dither 与多个 ASCII 层的作品，补回测试图像后恢复效果参数、种子、前后景 Custom、顺序和合成设置。读取无 ASCII 的 Dither 文档样本和已有旧版迁移测试可恢复原图层和参数。
- [x] 在生产版浏览器核对种子输入和骰子历史、真实补图与既有 v0.4 作品的恢复。对应操作见 [面板工单](05-panel-and-modes.md)和[发布验收](08-release-acceptance.md)。

## Comments

复跑 `npm test -- src/ascii.test.ts src/editor-document.test.ts src/dither.test.ts src/ascii-glyphs.test.ts`，4 个文件、68 项通过，其中模型、文档和 Dither 共 63 项。`git diff --check` 通过。文档版本键为 `theShadrr.editor.v2`，面板折叠独立存为 `theShadrr.asciiSections.v1`。Levels 与 Seed 要求整数。切换字符集并同时提交 Levels 时，超出新集合范围的输入原子拒绝，合法输入随换集恢复到集合上限。

生产版根路径用 Chromium 154.0.8037.57 / SwiftShader 运行 `node scripts/verify-v05-ascii-characters.mjs` 和 `node scripts/verify-v05-ascii-workbench.mjs`。输入与骰子换种后，撤销重做恢复对应参数与画面。双图混排作品刷新并逐层补图后，文档设置和 PNG 字节一致。v0.4 Custom Dither 样本补图后恢复原参数及预期 RGBA，撤销新增 ASCII 后导出结果恢复一致。

# theShadrr

本地图像效果实验工作台，使用 React、TypeScript、Vite 与 Zustand。

当前完成任务 01：浅色桌面三栏空工作台、编辑器文档基础和兼容性说明。图片导入、效果编辑、渲染和导出将在后续任务实现；当前对应入口禁用。

## 开发与验证

```sh
npm install
npm run dev
npm test
npm run build
npm run lint
```

工作台需要支持 WebGL 2 的桌面浏览器，窗口宽度至少 1024px。窄屏或 WebGL 2 不可用时展示说明页。

## 编辑器文档

`src/editor-document.ts` 是 UI、渲染器和测试共用的高层状态边界。每次 `createEditorDocument()` 创建独立文档；消费者通过 `getSnapshot()` 读取只读状态、通过 `subscribe()` 订阅变化，并调用公共意图操作（当前为 `setView`）。不要在组件中另建图像、效果链或导出设置状态。

文档类型包含输入图像元数据、有序效果层与参数、当前选择层、画布视图和导出设置。后续任务将在此接口上增添图片导入、图层编辑与历史操作。图像二进制资源不属于元数据。

文档行为测试位于 `src/editor-document.test.ts`，不依赖 React 内部状态或 Zustand 实现细节。

任务 01 浏览器验收：打开桌面页面检查三栏与空态；在 1024px 与 1023px 间调整窗口检查切换；关闭 WebGL 2 后重新加载检查兼容性说明。当前尚未建立完整浏览器自动化测试套件。

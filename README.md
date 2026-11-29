# theShadrr 0.3.0

浅色“未来实验室”图像合成工作台，使用 React、TypeScript、Vite、Zustand 与原生 WebGL 2。可多选或拖入 PNG、JPG 和 WebP，叠加噪点、半调、色彩映射、网格渐变、像素拉伸、高斯模糊、有序抖动和 RGB 通道偏移，然后在本地导出图片。

- 首张成功导入的图片确定画布尺寸。追加图片按导入顺序叠放，默认居中，超出画布时等比缩小。单张图片最长边超过 4096 px 时会先在本地缩小并显示提示。整批导入占一步撤销，部分文件失败时保留其余图片并列出失败文件。
- 图像和效果可在同一图层列表中自由排序，共用显隐、不透明度和八种混合模式。预览和导出都由底向顶合成，效果只处理它下方的画面。新效果插在选中层上方。例如，把透明 Logo 放在抖动层上方，海报会应用抖动，Logo 会保持清晰。
- 拖动已选图像或在右侧输入 X、Y 和等比缩放即可摆放素材。按住空格拖动可平移预览。删除最后一张图会保留画布尺寸，使用“新建画布”可重新开始。支持最近 50 步撤销和重做。
- 预览缩放和平移只改变视图。导出使用固定画布尺寸，PNG 和 WebP 保留透明度，JPG 使用白底。
- 刷新会保留图层、参数和变换，原图像素只留在当前会话。从对应图层补回本地素材，可边恢复边预览。仍有可见图层缺少图片时，需补回或隐藏该层后才能导出。升级自 0.2 的设置可通过底部的“原始图片”图层补回原图。所有图片处理均在本机进行。

有序抖动支持黑白与彩色、2–16 色阶和 1–16 px 图案尺寸。彩色色阶按 RGB 通道计算。RGB 通道偏移支持 0–360° 方向和 0–128 px 距离，红蓝反向移动，绿色保持原位。尺寸和距离按图像像素计。

## 开发与验证

需要 Node.js 22.12+ 与 npm。安装依赖并检查生产构建。

```sh
npm ci
npm test
npm run build
npm run lint
git diff --check
```

使用 `npm run dev` 启动开发服务器。工作台需要支持 WebGL 2 的桌面浏览器，窗口至少 1024px 宽。窄屏或 WebGL 2 不可用时展示说明页。

`scripts/verify-v03-release.mjs` 是 0.3 的浏览器验收入口，按顺序运行各功能脚本，覆盖版本和兼容性说明、透明 Logo 与效果排序、多图导入和拖入、编辑和撤销、缺图恢复和 0.2 迁移，以及 PNG、JPG 和 WebP 实际下载。生产构建完成后，在两个终端分别启动预览和运行验收。

```sh
npm run preview -- --host 127.0.0.1 --port 5174
```

```sh
npm install --no-save --package-lock=false playwright
npx playwright install chromium
node scripts/verify-v03-release.mjs
```

默认访问 `http://127.0.0.1:5174/`。可通过 `PREVIEW_URL` 指定其他地址，通过 `BROWSER_EXECUTABLE_PATH` 使用已安装的 Chromium，也可将现有 Playwright `index.mjs` 的绝对路径或文件 URL 作为脚本首个参数。验收使用 Chromium 的 SwiftShader 运行 WebGL 2。

GitHub Pages 使用 `npm run build -- --base /theShadrr/` 构建。将 `dist` 的内容挂载到 `/theShadrr/` 后，用 `PREVIEW_URL` 指向该子路径再次运行同一验收入口。

历史验收命令可在 0.2 基线提交 `30b8784` 的 README 中找到。新版行为和任务见 [0.3 规格](.scratch/the-shadrr-v0.3/spec.md)。

## Vercel 静态发布准备

`vercel.json` 已指定 Vite、构建命令 `npm run build` 和输出目录 `dist`。将项目根目录作为 Root Directory，使用 Node.js 22.x，安装命令使用 `npm ci`；无需环境变量、数据库、API、账户服务或服务器函数。构建输出是 HTML、CSS、JavaScript 和静态 SVG，图片处理与导出只发生在用户浏览器内。初版没有反馈入口、分析脚本或外部字体。

发布前执行上述检查，再用默认根路径执行 `npm run build` 和 `npm run preview`。在 Vercel 导入仓库并使用这些设置后，复验导入、组合效果、撤销/重做、刷新后重新导入和三种格式下载。

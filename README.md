# theShadrr 0.2.0

浅色“未来实验室”图像效果工作台，使用 React、TypeScript、Vite、Zustand 与原生 WebGL 2。导入 PNG、JPG 或 WebP，叠加噪点、半调、色彩映射、网格渐变、像素拉伸、高斯模糊、有序抖动和 RGB 通道偏移，然后在本地导出图片。

有序抖动支持黑白与彩色、2–16 色阶和 1–16 px 图案尺寸。彩色色阶按 RGB 通道计算。RGB 通道偏移支持 0–360° 方向和 0–128 px 距离，红蓝反向移动，绿色保持原位。尺寸和距离按图像像素计。

支持效果排序、混合、不透明度、画布缩放和平移、最多 50 步撤销/重做、效果参数重置与刷新恢复。仅保存编辑设置，刷新后需要重新导入原图；图片不会上传或持久保存。最长边超过 4096px 的输入会缩小并显示提示，导出以缩小后的最高分辨率重新渲染。

## 开发与验证

需要 Node.js 22.12+ 与 npm。首次运行：

```sh
npm ci
npm run dev
npm test
npm run build
npm run lint
git diff --check
```

需要支持 WebGL 2 的桌面浏览器，窗口至少 1024px 宽。窄屏或 WebGL 2 不可用时展示说明页。

`src/editor-document.ts` 是 UI、渲染器和测试共用的高层状态边界；行为测试通过公共文档操作验证用户可见变化。`scripts/verify-release.mjs` 覆盖完整浏览器主流程和兼容性说明，其他 `scripts/verify-*.mjs` 覆盖各功能。运行浏览器验收需本机安装 Microsoft Edge 和 Playwright；默认访问 `http://127.0.0.1:5174`，可通过 `PREVIEW_URL` 改写，也可将 Playwright `index.mjs` 的文件 URL 作为脚本首个参数。

```sh
npm run preview -- --host 127.0.0.1 --port 5174
node scripts/verify-release.mjs
node scripts/verify-v02-release.mjs
node scripts/verify-export.mjs
```

`verify-v02-release.mjs` 用固定图案检查抖动和通道偏移，验证八效果链、0.1 设置兼容和下载。可以通过 `BROWSER_CHANNEL` 或 `BROWSER_EXECUTABLE_PATH` 为此脚本选择浏览器。开发规格与任务在 [0.2 规格](.scratch/the-shadrr-v0.2/spec.md)。

## Vercel 静态发布准备

`vercel.json` 已指定 Vite、构建命令 `npm run build` 和输出目录 `dist`。将项目根目录作为 Root Directory，使用 Node.js 22.x，安装命令使用 `npm ci`；无需环境变量、数据库、API、账户服务或服务器函数。构建输出是 HTML、CSS、JavaScript 和静态 SVG，图片处理与导出只发生在用户浏览器内。初版没有反馈入口、分析脚本或外部字体。

发布前执行上述全部检查，并用 `npm run preview` 验收生产构建。获准发布后，可在 Vercel 导入仓库并使用这些设置；发布后复验导入、组合效果、撤销/重做、刷新后重新导入和三种格式下载。当前仅完成静态发布准备，未创建远程项目、未部署、未推送。

import { imageExportAvailability, type EditorDocument } from './editor-document'
import { createEffectRenderer, type RenderedFrameLookup } from './effect-renderer'

/** Render a captured document at input resolution, independent of preview framing. */
export async function encodeImageExport(plan: ReturnType<EditorDocument['prepareExport']>, findRenderedFrame?: RenderedFrameLookup | null) {
  const { reason } = imageExportAvailability(plan.state)
  if (reason) throw new Error(reason)
  let renderer: ReturnType<typeof createEffectRenderer> | undefined
  try {
    // Read an already rendered full-resolution frame when it matches the
    // export snapshot. Projected eyedropper layers miss the lookup.
    const rendered = findRenderedFrame?.(plan.state) ?? (renderer = createEffectRenderer()).render(plan.state)
    if (!rendered) throw new Error('请重新导入原始图片后再导出。')
    const canvas = document.createElement('canvas')
    canvas.width = rendered.width
    canvas.height = rendered.height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('无法创建导出画布，请尝试较小图片。')
    if (plan.background) {
      context.fillStyle = plan.background
      context.fillRect(0, 0, canvas.width, canvas.height)
    }
    context.drawImage(rendered, 0, 0)
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => {
      if (!blob || blob.type !== plan.mimeType) reject(new Error('浏览器无法编码此格式，请尝试 PNG 或其他桌面浏览器。'))
      else resolve(blob)
    }, plan.mimeType, plan.quality))
    return blob
  } finally { renderer?.dispose() }
}

export function downloadImage(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.append(anchor)
  try { anchor.click() }
  finally {
    anchor.remove()
    // Keep the URL alive until browsers have consumed the download navigation.
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }
}

import { prepareImageImport, type ImageFormat } from './editor-document'

/** Inspect local bytes so renamed or missing-MIME files are handled honestly. */
async function decodeLocalImage(file: File) {
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer())
  let format: ImageFormat
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => bytes[index] === byte)) format = 'png'
  else if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) format = 'jpg'
  else if (String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP') format = 'webp'
  else throw new Error('不支持此图片格式，请选择 PNG、JPG 或 WebP 图片。')
  try {
    const bitmap = await createImageBitmap(file)
    return { bitmap, format }
  } catch {
    throw new Error('无法读取这张图片，文件可能已损坏。请尝试另一张 PNG、JPG 或 WebP 图片。')
  }
}

export async function loadLocalImage(file: File) {
  const { bitmap, format } = await decodeLocalImage(file)
  try {
    return prepareImageImport({ name: file.name, format, width: bitmap.width, height: bitmap.height }, bitmap)
  } finally {
    bitmap.close()
  }
}

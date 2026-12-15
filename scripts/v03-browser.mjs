const { chromium } = await import(process.argv[2] || 'playwright')

export const previewUrl = process.env.PREVIEW_URL || 'http://127.0.0.1:5174'

export function launchBrowser(args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-compositing']) {
  return chromium.launch({
    headless: true,
    ...(process.env.BROWSER_EXECUTABLE_PATH && { executablePath: process.env.BROWSER_EXECUTABLE_PATH }),
    args,
  })
}

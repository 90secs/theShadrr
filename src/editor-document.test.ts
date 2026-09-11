import { describe, expect, it } from 'vitest'
import { createEditorDocument } from './editor-document'

describe('Editor Document', () => {
  it('preserves the current image and view when an import is invalid', () => {
    const document = createEditorDocument()
    document.importImage({ name: 'valid.png', format: 'png', width: 100, height: 100 })
    const before = document.getSnapshot()
    for (const input of [
      { name: 'bad.gif', format: 'gif', width: 100, height: 100 },
      { name: 'bad.png', format: 'png', width: 0, height: 100 },
      { name: 'bad.png', format: 'png', width: 100, height: Infinity },
      { name: 'bad.png', format: 'png', width: 1.5, height: 100 },
    ]) {
      expect(() => document.importImage(input)).toThrow()
      expect(document.getSnapshot()).toBe(before)
    }
  })
  it.each([
    [8192, 4096, 4096, 2048],
    [2000, 8000, 1024, 4096],
    [4096, 123, 4096, 123],
    [1, 10000, 1, 4096],
  ])('fits %s × %s within the local editing limit', (width, height, expectedWidth, expectedHeight) => {
    const document = createEditorDocument()
    document.importImage({ name: 'large.png', format: 'png', width, height })
    expect(document.getSnapshot().image).toEqual({ name: 'large.png', format: 'png', width: expectedWidth, height: expectedHeight, originalWidth: width, originalHeight: height })
  })
  it.each(['png', 'jpg', 'webp'] as const)('imports a local %s image and resets the preview', (format) => {
    const document = createEditorDocument()
    document.setView({ zoom: 3, pan: { x: 80, y: -40 } })
    document.importImage({ name: 'sample', format, width: 1200, height: 800 })
    expect(document.getSnapshot().image).toEqual({ name: 'sample', format, width: 1200, height: 800, originalWidth: 1200, originalHeight: 800 })
    expect(document.getSnapshot().view).toEqual({ zoom: 1, pan: { x: 0, y: 0 } })
  })
  it('rejects invalid canvas coordinates and zoom without changing the document', () => {
    const document = createEditorDocument()
    const before = document.getSnapshot()
    for (const view of [
      { zoom: 0, pan: { x: 0, y: 0 } },
      { zoom: -1, pan: { x: 0, y: 0 } },
      { zoom: Infinity, pan: { x: 0, y: 0 } },
      { zoom: 1, pan: { x: NaN, y: 0 } },
      { zoom: 1, pan: { x: 0, y: Infinity } },
    ]) {
      expect(() => document.setView(view)).toThrow(RangeError)
      expect(document.getSnapshot()).toBe(before)
    }
  })
  it('publishes view changes without React and keeps documents independent', () => {
    const document = createEditorDocument()
    const otherDocument = createEditorDocument()
    let observedZoom = 1
    const unsubscribe = document.subscribe(() => {
      observedZoom = document.getSnapshot().view.zoom
    })
    document.setView({ zoom: 2, pan: { x: 40, y: -20 } })
    expect(document.getSnapshot().view).toEqual({ zoom: 2, pan: { x: 40, y: -20 } })
    expect(observedZoom).toBe(2)
    expect(otherDocument.getSnapshot().view.zoom).toBe(1)
    unsubscribe()
    document.setView({ zoom: 1, pan: { x: 0, y: 0 } })
    expect(observedZoom).toBe(2)
  })
  it('opens an empty document ready for a first image', () => {
    const document = createEditorDocument()
    expect(document.getSnapshot()).toEqual({
      image: null,
      imagePixels: null,
      layers: [],
      selectedLayerId: null,
      view: { zoom: 1, pan: { x: 0, y: 0 } },
      exportSettings: { format: 'png', quality: 0.92 },
    })
  })
})

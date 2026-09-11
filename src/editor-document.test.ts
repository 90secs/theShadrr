import { describe, expect, it } from 'vitest'
import { createEditorDocument } from './editor-document'

describe('Editor Document', () => {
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
      layers: [],
      selectedLayerId: null,
      view: { zoom: 1, pan: { x: 0, y: 0 } },
      exportSettings: { format: 'png', quality: 0.92 },
    })
  })
})

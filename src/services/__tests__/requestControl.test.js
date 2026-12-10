// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { downloadBlob, waitWithSignal, withTimeoutSignal } from '../requestControl.js'

afterEach(() => {
  vi.useRealTimers()
})

describe('request control helpers', () => {
  it('combines caller cancellation with a deterministic timeout', async () => {
    vi.useFakeTimers()
    const control = withTimeoutSignal(undefined, 500)
    expect(control.signal.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(500)
    expect(control.signal.aborted).toBe(true)
    control.dispose()
  })

  it('waits with cancellation and downloads a blob with a safe filename', async () => {
    vi.useFakeTimers()
    const controller = new AbortController()
    const pending = waitWithSignal(500, controller.signal)
    controller.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })

    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test')
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    const anchor = { click: vi.fn(), remove: vi.fn() }
    const createElement = vi.spyOn(document, 'createElement').mockReturnValue(anchor)
    vi.spyOn(document.body, 'appendChild').mockImplementation(() => anchor)
    downloadBlob(new Blob(['ok']), 'report.docx')
    expect(anchor.download).toBe('report.docx')
    expect(anchor.click).toHaveBeenCalledOnce()
    expect(createElement).toHaveBeenCalledWith('a')
    expect(createObjectURL).toHaveBeenCalledOnce()
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:test')
    createObjectURL.mockRestore()
    revokeObjectURL.mockRestore()
    createElement.mockRestore()
  })
})

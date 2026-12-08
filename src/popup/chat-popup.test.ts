import { afterEach, describe, expect, it, vi } from 'vitest'
import { ChatPopup } from './chat-popup'
import { ShadowContainer } from '../widget/shadow'
import { getMessages } from '../i18n'
import type { ClarifyStreamResult } from '../api/client'
import type { SubmissionSessionResponse } from '../types'

function makeSession(overrides?: Partial<SubmissionSessionResponse>): SubmissionSessionResponse {
  return { id: 'sub_1', token: 'tok', ai_clarify_available: true, ...overrides }
}

function makeResult(overrides?: Partial<ClarifyStreamResult>): ClarifyStreamResult {
  return {
    done: false,
    suggestions: [],
    messages: [{ role: 'assistant', content: 'What went wrong?' }],
    ...overrides,
  }
}

function mountPopup(overrides: Record<string, unknown> = {}) {
  const shadow = new ShadowContainer()
  const messages = getMessages('en')
  const defaults: Record<string, unknown> = {
    targetName: 'Button',
    x: 100,
    y: 100,
    messages,
    onSubmit: vi.fn().mockResolvedValue(makeSession()),
    onClarify: vi.fn().mockResolvedValue(makeResult()),
    onAnswer: vi.fn().mockResolvedValue(undefined),
    onFinalize: vi.fn().mockResolvedValue(undefined),
    onCancel: vi.fn(),
  }
  const opts = { ...defaults, ...overrides }
  const popup = new ChatPopup(shadow, opts as unknown as ConstructorParameters<typeof ChatPopup>[1])
  return { shadow, popup, opts }
}

describe('ChatPopup streaming', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('shows streaming bubble immediately on first delta, not after stream ends', async () => {
    let emitDelta!: (text: string) => void
    const onClarify = vi.fn((_id: string, _tok: string, onDelta: (d: string) => void) => {
      emitDelta = onDelta
      return new Promise<ClarifyStreamResult>(() => {})
    })
    const { shadow, popup } = mountPopup({ onClarify })
    popup.submit('test')

    await vi.waitFor(() => expect(onClarify).toHaveBeenCalled())

    expect(shadow.root.querySelector('.mtb-chat-bubble-ai')).toBeNull()

    emitDelta('Hello')

    expect(shadow.root.querySelector('.mtb-chat-bubble-ai')).toBeTruthy()
    expect(shadow.root.querySelector('.mtb-chat-bubble-ai')!.textContent).toBe('Hello')

    emitDelta(' world')
    expect(shadow.root.querySelector('.mtb-chat-bubble-ai')!.textContent).toBe('Hello world')

    popup.destroy()
    shadow.destroy()
  })

  it('skips streaming bubble when done:true and shows receipt directly', async () => {
    const onClarify = vi.fn().mockResolvedValue(makeResult({ done: true, messages: [] }))
    const { shadow, popup } = mountPopup({ onClarify })

    popup.submit('clear feedback')

    await vi.waitFor(() => {
      expect(shadow.root.querySelector('.mtb-chat-success')).toBeTruthy()
    })

    expect(shadow.root.querySelector('.mtb-chat-bubble-ai')).toBeNull()

    popup.destroy()
    shadow.destroy()
  })

  it('auto-closes a finalized receipt after three seconds', async () => {
    vi.useFakeTimers()
    const onClarify = vi.fn().mockResolvedValue(makeResult({ done: true, messages: [] }))
    const { shadow, popup } = mountPopup({
      onClarify,
      resolveEmailCapture: () => ({ onSubmit: vi.fn().mockResolvedValue(true) }),
    })

    popup.submit('clear feedback')
    await vi.waitFor(() => expect(shadow.root.querySelector('.mtb-chat-success')).toBeTruthy())
    await Promise.resolve()
    await Promise.resolve()

    popup.showFinalizeSuccess()
    expect(shadow.root.querySelector('.mtb-chat-email-input')).toBeTruthy()

    await vi.advanceTimersByTimeAsync(2_999)
    expect(shadow.root.querySelector('.mtb-chat')).toBeTruthy()

    await vi.advanceTimersByTimeAsync(1)
    expect(shadow.root.querySelector('.mtb-chat')).toBeNull()

    shadow.destroy()
    vi.useRealTimers()
  })

  it('pauses auto-close while email is being filled and saved', async () => {
    vi.useFakeTimers()
    let resolveSave!: (saved: boolean) => void
    const saveEmail = vi.fn(() => new Promise<boolean>(resolve => { resolveSave = resolve }))
    const onClarify = vi.fn().mockResolvedValue(makeResult({ done: true, messages: [] }))
    const { shadow, popup } = mountPopup({
      onClarify,
      resolveEmailCapture: () => ({ onSubmit: saveEmail }),
    })

    popup.submit('clear feedback')
    await vi.waitFor(() => expect(shadow.root.querySelector('.mtb-chat-success')).toBeTruthy())
    await Promise.resolve()
    await Promise.resolve()

    popup.showFinalizeSuccess()
    const emailInput = shadow.root.querySelector<HTMLInputElement>('.mtb-chat-email-input')!
    emailInput.focus()
    emailInput.value = 'anon@example.com'
    emailInput.dispatchEvent(new Event('input'))

    await vi.advanceTimersByTimeAsync(3_000)
    expect(shadow.root.querySelector('.mtb-chat')).toBeTruthy()

    shadow.root.querySelector<HTMLButtonElement>('.mtb-chat-email-submit')!.click()
    expect(saveEmail).toHaveBeenCalledWith('anon@example.com')
    await vi.advanceTimersByTimeAsync(3_000)
    expect(shadow.root.querySelector('.mtb-chat')).toBeTruthy()

    resolveSave(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(shadow.root.querySelector('.mtb-chat-email-note')).toBeTruthy()
    await vi.advanceTimersByTimeAsync(2_999)
    expect(shadow.root.querySelector('.mtb-chat')).toBeTruthy()
    await vi.advanceTimersByTimeAsync(1)
    expect(shadow.root.querySelector('.mtb-chat')).toBeNull()

    shadow.destroy()
    vi.useRealTimers()
  })

  it('passes AbortSignal to onClarify', async () => {
    const onClarify = vi.fn((_id: string, _tok: string, _delta: unknown, signal: AbortSignal) => {
      expect(signal).toBeInstanceOf(AbortSignal)
      return Promise.resolve(makeResult())
    })
    const { shadow, popup } = mountPopup({ onClarify })
    popup.submit('test')

    await vi.waitFor(() => expect(onClarify).toHaveBeenCalled())
    expect(onClarify.mock.calls[0][3]).toBeInstanceOf(AbortSignal)

    popup.destroy()
    shadow.destroy()
  })

  it('aborts the SSE stream when destroyed', async () => {
    let signal: AbortSignal | undefined
    const onClarify = vi.fn((_id: string, _tok: string, _delta: unknown, s: AbortSignal) => {
      signal = s
      return new Promise<ClarifyStreamResult>(() => {})
    })
    const { shadow, popup } = mountPopup({ onClarify })
    popup.submit('test')

    await vi.waitFor(() => expect(onClarify).toHaveBeenCalled())
    expect(signal?.aborted).toBe(false)

    popup.destroy()
    expect(signal?.aborted).toBe(true)

    shadow.destroy()
  })
})

describe('ChatPopup finalize failure', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('shows failure state in the receipt card', async () => {
    const onClarify = vi.fn().mockResolvedValue(makeResult({ done: true, messages: [] }))
    const { shadow, popup } = mountPopup({ onClarify })

    popup.submit('test')
    await vi.waitFor(() => expect(shadow.root.querySelector('.mtb-chat-success')).toBeTruthy())

    const retry = vi.fn()
    popup.showFinalizeFailure(retry)

    expect(shadow.root.querySelector('.mtb-chat-finalize-failure')).toBeTruthy()
    expect(shadow.root.querySelector('.mtb-chat-finalize-retry')).toBeTruthy()

    popup.destroy()
    shadow.destroy()
  })

  it('creates failure container when receipt does not exist yet', async () => {
    const { shadow, popup } = mountPopup()

    popup.showFinalizeFailure()

    expect(shadow.root.querySelector('.mtb-chat-finalize-failure')).toBeTruthy()
    expect(shadow.root.querySelector('.mtb-chat-finalize-retry')).toBeNull()

    popup.destroy()
    shadow.destroy()
  })

  it('does not auto-close while failure card is showing', async () => {
    vi.useFakeTimers()
    const onFinalize = vi.fn().mockResolvedValue(undefined)
    const onClarify = vi.fn().mockResolvedValue(makeResult({ done: true, messages: [] }))
    const onCancel = vi.fn()
    const { shadow, popup } = mountPopup({ onClarify, onFinalize, onCancel })

    popup.submit('test')
    await vi.waitFor(() => expect(shadow.root.querySelector('.mtb-chat-success')).toBeTruthy())

    popup.showFinalizeFailure(vi.fn())
    expect(shadow.root.querySelector('.mtb-chat-finalize-failure')).toBeTruthy()

    await vi.advanceTimersByTimeAsync(10_000)

    expect(shadow.root.querySelector('.mtb-chat-finalize-failure')).toBeTruthy()
    expect(onCancel).not.toHaveBeenCalled()

    vi.useRealTimers()
    popup.destroy()
    shadow.destroy()
  })

  it('restores receipt after showFinalizeSuccess', async () => {
    const onClarify = vi.fn().mockResolvedValue(makeResult({ done: true, messages: [] }))
    const { shadow, popup } = mountPopup({ onClarify })

    popup.submit('test')
    await vi.waitFor(() => expect(shadow.root.querySelector('.mtb-chat-success')).toBeTruthy())

    popup.showFinalizeFailure(vi.fn())
    expect(shadow.root.querySelector('.mtb-chat-finalize-failure')).toBeTruthy()

    popup.showFinalizeSuccess()
    expect(shadow.root.querySelector('.mtb-chat-finalize-failure')).toBeNull()
    expect(shadow.root.querySelector('.mtb-chat-success')).toBeTruthy()

    popup.destroy()
    shadow.destroy()
  })
})

describe('ChatPopup quick intent pre-selection and single-round submit', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('renders an instant local prompt bubble on intent click, updates in place on switch, removes on deselect, and never submits', () => {
    const onSubmit = vi.fn().mockResolvedValue(makeSession())
    const onScreenshotToggle = vi.fn()
    const { shadow, popup } = mountPopup({ onSubmit, onScreenshotToggle })
    const buttons = Array.from(shadow.root.querySelectorAll<HTMLButtonElement>('.mtb-chat-qr'))
    const input = shadow.root.querySelector<HTMLTextAreaElement>('.mtb-chat-input')!
    const screenshotBtn = shadow.root.querySelector<HTMLButtonElement>('.mtb-chat-screenshot')!
    const defaultPlaceholder = getMessages('en').popup.placeholder
    const replyPlaceholder = getMessages('en').clarify.placeholder

    expect(buttons).toHaveLength(3)
    expect(buttons.map(btn => btn.querySelector('.mtb-chat-qr-emoji')?.textContent)).toEqual(['🐛', '💡', '🤔'])
    for (const btn of buttons) {
      expect(btn.getAttribute('aria-pressed')).toBe('false')
      expect(btn.querySelector('svg')).toBeNull()
    }
    expect(shadow.root.querySelector('.mtb-chat-local-prompt')).toBeNull()

    buttons[1].click()
    expect(buttons[0].getAttribute('aria-pressed')).toBe('false')
    expect(buttons[1].getAttribute('aria-pressed')).toBe('true')
    expect(buttons[2].getAttribute('aria-pressed')).toBe('false')
    expect(shadow.root.querySelectorAll('.mtb-chat-local-prompt')).toHaveLength(1)
    expect(shadow.root.querySelector('.mtb-chat-local-prompt .mtb-chat-bubble-ai')?.textContent).toBe(getMessages('en').popup.quickOptions[1].placeholder)
    expect(input.placeholder).toBe(replyPlaceholder)
    expect(screenshotBtn.style.display).not.toBe('none')
    expect(shadow.root.activeElement).toBe(input)
    expect(onSubmit).not.toHaveBeenCalled()

    buttons[0].click()
    expect(buttons[0].getAttribute('aria-pressed')).toBe('true')
    expect(buttons[1].getAttribute('aria-pressed')).toBe('false')
    expect(shadow.root.querySelectorAll('.mtb-chat-local-prompt')).toHaveLength(1)
    expect(shadow.root.querySelector('.mtb-chat-local-prompt .mtb-chat-bubble-ai')?.textContent).toBe(getMessages('en').popup.quickOptions[0].placeholder)
    expect(onSubmit).not.toHaveBeenCalled()

    buttons[0].click()
    expect(buttons[0].getAttribute('aria-pressed')).toBe('false')
    expect(shadow.root.querySelector('.mtb-chat-local-prompt')).toBeNull()
    expect(input.placeholder).toBe(defaultPlaceholder)
    expect(onSubmit).not.toHaveBeenCalled()

    popup.destroy()
    shadow.destroy()
  })

  it('submits selected intent with description, keeps local prompt above user bubble, and avoids duplicate prefix on retry', async () => {
    const onSubmit = vi.fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(makeSession())
    const onClarify = vi.fn().mockResolvedValue(makeResult())
    const { shadow, popup } = mountPopup({ onSubmit, onClarify })

    const ideaBtn = shadow.root.querySelector<HTMLButtonElement>('.mtb-chat-qr[data-intent="idea"]')!
    const input = shadow.root.querySelector<HTMLTextAreaElement>('.mtb-chat-input')!
    const sendBtn = shadow.root.querySelector<HTMLButtonElement>('.mtb-chat-send')!

    ideaBtn.click()
    input.value = 'Add project templates'
    input.dispatchEvent(new Event('input'))
    sendBtn.click()

    await vi.waitFor(() => expect(shadow.root.querySelector('.mtb-chat-error-retry')).toBeTruthy())
    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect(onSubmit).toHaveBeenNthCalledWith(1, '[Suggestion] Add project templates')
    expect(shadow.root.querySelectorAll('.mtb-chat-local-prompt')).toHaveLength(1)
    expect(shadow.root.querySelectorAll('.mtb-chat-bubble-user')).toHaveLength(1)
    expect(shadow.root.querySelector('.mtb-chat-user-intent')?.textContent).toBe('Suggestion')

    shadow.root.querySelector<HTMLButtonElement>('.mtb-chat-error-retry')!.click()
    await vi.waitFor(() => expect(onClarify).toHaveBeenCalledTimes(1))
    expect(onSubmit).toHaveBeenCalledTimes(2)
    expect(onSubmit).toHaveBeenNthCalledWith(2, '[Suggestion] Add project templates')
    expect(shadow.root.querySelectorAll('.mtb-chat-local-prompt')).toHaveLength(1)
    expect(shadow.root.querySelectorAll('.mtb-chat-bubble-user')).toHaveLength(1)

    popup.destroy()
    shadow.destroy()
  })

  it('submits raw text without intent badge when no quick option is selected', async () => {
    const onSubmit = vi.fn().mockResolvedValue(makeSession())
    const onClarify = vi.fn().mockResolvedValue(makeResult())
    const { shadow, popup } = mountPopup({ onSubmit, onClarify })

    const input = shadow.root.querySelector<HTMLTextAreaElement>('.mtb-chat-input')!
    const sendBtn = shadow.root.querySelector<HTMLButtonElement>('.mtb-chat-send')!

    input.value = 'Export button fails'
    input.dispatchEvent(new Event('input'))
    sendBtn.click()

    await vi.waitFor(() => expect(onClarify).toHaveBeenCalledTimes(1))
    expect(onSubmit).toHaveBeenCalledWith('Export button fails')
    expect(shadow.root.querySelector('.mtb-chat-user-intent')).toBeNull()
    expect(shadow.root.querySelector('.mtb-chat-bubble-user')?.textContent).toBe('Export button fails')

    popup.destroy()
    shadow.destroy()
  })

  it('shows 0ms optimistic receipt immediately after answering round-1 clarification without a second clarify call', async () => {
    const onClarify = vi.fn().mockResolvedValue(makeResult({
      done: false,
      messages: [{ role: 'assistant', content: 'Which browser?' }],
      suggestions: ['Chrome', 'Safari'],
    }))
    const onAnswer = vi.fn(() => new Promise(() => {}))
    const { shadow, popup } = mountPopup({ onClarify, onAnswer })

    popup.submit('Export fails')
    await vi.waitFor(() => expect(shadow.root.querySelector('.mtb-chat-skip')).toBeTruthy())

    const input = shadow.root.querySelector<HTMLTextAreaElement>('.mtb-chat-input')!
    const sendBtn = shadow.root.querySelector<HTMLButtonElement>('.mtb-chat-send')!
    input.value = 'Chrome on macOS'
    input.dispatchEvent(new Event('input'))
    sendBtn.click()

    expect(shadow.root.querySelector('.mtb-chat-success')).toBeTruthy()
    expect(shadow.root.querySelector('.mtb-chat-thinking')).toBeNull()
    expect(onAnswer).toHaveBeenCalledWith('sub_1', 'tok', 'Chrome on macOS')
    expect(onClarify).toHaveBeenCalledTimes(1)

    popup.destroy()
    shadow.destroy()
  })

  it('shows 0ms optimistic receipt immediately on Skip without calling onAnswer or a second clarify', async () => {
    const onClarify = vi.fn().mockResolvedValue(makeResult())
    const onAnswer = vi.fn()
    const onFinalize = vi.fn(() => new Promise<void>(() => {}))
    const { shadow, popup } = mountPopup({ onClarify, onAnswer, onFinalize })

    popup.submit('Export fails')
    await vi.waitFor(() => expect(shadow.root.querySelector('.mtb-chat-skip')).toBeTruthy())

    shadow.root.querySelector<HTMLButtonElement>('.mtb-chat-skip')!.click()

    expect(shadow.root.querySelector('.mtb-chat-success')).toBeTruthy()
    expect(shadow.root.querySelector('.mtb-chat-thinking')).toBeNull()
    expect(onAnswer).not.toHaveBeenCalled()
    expect(onClarify).toHaveBeenCalledTimes(1)
    expect(onFinalize).toHaveBeenCalledTimes(1)

    popup.destroy()
    shadow.destroy()
  })
})

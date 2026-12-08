import { describe, it, expect } from 'vitest'
import { getMessages } from './index'

describe('getMessages', () => {
  it('returns English for "en"', () => {
    const m = getMessages('en')
    expect(m.tab).toBe('Feedback')
  })

  it('returns Chinese for "zh-CN"', () => {
    const m = getMessages('zh-CN')
    expect(m.tab).toBe('反馈')
    expect(m.toolbar.hint).toBe('点击标注，拖动绘制')
    expect(m.toolbar.hintTouch).toBe('用手指圈出问题')
    expect(m.popup.quickOptions.map(option => option.label)).toEqual([
      '出错',
      '建议',
      '疑问',
    ])
  })

  it('falls back to English for unknown locale', () => {
    const m = getMessages('pt')
    expect(m.tab).toBe('Feedback')
  })

  it('returns English for "en-US" by prefix match fallback', () => {
    const m = getMessages('en-US')
    expect(m.tab).toBe('Feedback')
  })

  it('keeps the widget design quick-option set in every locale', () => {
    for (const locale of ['en', 'zh-CN', 'ja', 'ko', 'es', 'fr', 'de']) {
      const m = getMessages(locale)
      expect(m.popup.quickOptions).toHaveLength(3)
      expect(m.popup.quickOptions.map(option => option.key)).toEqual(['bug', 'idea', 'help'])
      expect(m.popup.quickOptions.map(option => option.emoji)).toEqual(['🐛', '💡', '🤔'])
      for (const option of m.popup.quickOptions) {
        expect(option.label.trim().length).toBeGreaterThan(0)
        expect(option.placeholder.trim().length).toBeGreaterThan(0)
        expect(option.placeholder).not.toBe(m.popup.placeholder)
      }
    }

    expect(getMessages('en').popup.quickOptions.map(option => option.label)).toEqual([
      'Broken',
      'Suggestion',
      'Confused',
    ])
    expect(getMessages('zh-CN').popup.quickOptions.map(option => option.placeholder)).toEqual([
      '发生了什么问题？你原本期望什么结果？',
      '你希望增加或改进什么功能？',
      '哪一步让你感到困惑？',
    ])
  })
})

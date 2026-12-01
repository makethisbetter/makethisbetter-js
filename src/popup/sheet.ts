import { KeyboardInset } from './keyboard-inset'

/**
 * Matches the `max-width: 480px` block in widget.css, where every panel that
 * holds a text field stops being a card anchored near the annotation and
 * becomes a bottom sheet.
 */
export const SHEET_MAX_WIDTH = 480

export function isSheetViewport(): boolean {
  return window.innerWidth <= SHEET_MAX_WIDTH
}

/**
 * Hands a panel's geometry to the stylesheet on narrow screens, and keeps it
 * clear of the software keyboard.
 *
 * Two jobs that have to live together. The panels each position themselves
 * with inline `left`/`top`, which would beat the media query and drag the sheet
 * back into a floating card — so the inline values have to be cleared, not just
 * overridden. And a `position: fixed` sheet gets no help from the browser's
 * scroll-into-view, which only moves elements in the document flow, so the
 * keyboard simply covers it unless something lifts it.
 *
 * Shared by the comment popup, the clarify card, and the draw note bar: all
 * three carry a text field, and all three are the last thing between a reporter
 * and a submitted report.
 */
export class SheetLayout {
  private inset = new KeyboardInset()

  constructor(private el: HTMLElement) {}

  /** Returns true when this took over layout, i.e. the caller should not position. */
  apply(): boolean {
    if (!isSheetViewport()) return false

    this.el.style.left = ''
    this.el.style.top = ''
    this.el.style.maxHeight = ''
    this.lift(this.inset.current())
    this.inset.observe((px) => this.lift(px))
    return true
  }

  release(): void {
    this.inset.stop()
  }

  /**
   * Sits the panel exactly on the visible area: lifted by the full inset and
   * no taller than the visual viewport, so its top edge lands at the viewport
   * top rather than off screen. Clamping the lift instead left an 85vh chat
   * sheet 126px of travel against a 300px keyboard (FB-676); shrinking it
   * keeps the composer above the keyboard while the messages scroll inside.
   */
  private lift(inset: number): void {
    const vp = window.visualViewport
    const covered = inset > 0 && vp
    this.el.style.bottom = covered ? `${inset}px` : ''
    this.el.style.maxHeight = covered ? `${Math.floor(vp.height)}px` : ''
  }
}

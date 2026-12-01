import { BrowserWindow, Menu, clipboard } from 'electron'
import { IPC } from '../../shared/constants/channels'
import type { ContextMenuAction } from '../../shared/types/context-menu'
import { buildContextMenu, parseContextMenuItems, withClipboardState } from '../context-menu'
import { handleWithSender } from './handle'

/**
 * Shows a right-click menu (file list or terminal) as a native menu at the
 * pointer, and resolves with the chosen action, or null when it closes without
 * a choice.
 *
 * Copy and Paste are carried out here, as the Edit menu's roles would be:
 * `webContents.copy()` / `paste()` fire the page's own copy and paste events at
 * the focused element, which in a terminal is xterm's, so xterm copies its
 * selection and pastes (bracketed, when the shell asked for that). The renderer
 * never reads or writes the clipboard itself, and nothing here logs its text.
 */
export function registerContextMenuIpc(): void {
  handleWithSender<ContextMenuAction | null>(IPC.APP_SHOW_CONTEXT_MENU, async (sender, rawItems) => {
    const parsed = parseContextMenuItems(rawItems)
    // Only a terminal's menu offers Paste, so a file list never reads the clipboard.
    const clipboardHasText = parsed.some((item) => item.action === 'paste') && (await clipboard.readText()).length > 0
    const items = withClipboardState(parsed, clipboardHasText)
    const window = BrowserWindow.fromWebContents(sender)
    return new Promise((resolve) => {
      const choose = (action: ContextMenuAction): void => {
        if (action === 'copy') sender.copy()
        if (action === 'paste') sender.paste()
        resolve(action)
      }
      const menu = Menu.buildFromTemplate(buildContextMenu(items, process.platform, choose))
      // The close callback can arrive before the click that closed the menu, so a
      // choice gets a turn to settle the promise first.
      menu.popup({ ...(window === null ? {} : { window }), callback: () => setTimeout(() => resolve(null), 0) })
    })
  })
}

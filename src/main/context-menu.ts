import type { MenuItemConstructorOptions } from 'electron'
import { type ContextMenuAction, type ContextMenuItem, isContextMenuAction } from '../shared/types/context-menu'
import { AppError } from './errors'
import { assertBoolean, assertObject } from './ipc/validate'

/** Actions that sit together; a separator goes between groups. */
const GROUPS: ContextMenuAction[][] = [
  ['open'],
  ['upload', 'download'],
  ['new-folder', 'rename', 'move-to-trash', 'delete'],
  ['refresh'],
  // A terminal's menu: its text, how to divide it, then the panes themselves.
  ['copy', 'paste'],
  ['run-script'],
  ['split-right', 'split-down'],
  ['new-terminal', 'close-split']
]

export function contextMenuLabel(action: ContextMenuAction, platform: NodeJS.Platform): string {
  switch (action) {
    case 'open':
      return 'Open'
    case 'upload':
      return 'Upload'
    case 'download':
      return 'Download'
    case 'new-folder':
      return 'New Folder'
    case 'rename':
      return 'Rename…'
    case 'move-to-trash':
      return platform === 'win32' ? 'Move to Recycle Bin…' : 'Move to Trash…'
    case 'delete':
      return 'Delete…'
    case 'refresh':
      return 'Refresh'
    case 'copy':
      return 'Copy'
    case 'paste':
      return 'Paste'
    // Named after the divider, as iTerm2 does (user request, 2026-10-20):
    // halves side by side are separated by a line running down the screen, so
    // that is a vertical split; stacked halves by a line running across it.
    // The action ids stay directional, which cannot be read two ways.
    case 'split-right':
      return 'Split Vertically'
    case 'split-down':
      return 'Split Horizontally'
    case 'close-split':
      return 'Close This Split'
    case 'new-terminal':
      return 'Add Tab'
    case 'run-script':
      return 'Run Script…'
  }
}

/** Checks a menu request from the renderer: known actions, each at most once, in any order. */
export function parseContextMenuItems(value: unknown): ContextMenuItem[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > GROUPS.flat().length) {
    throw new AppError('INVALID_INPUT', 'Expected a list of menu items.')
  }
  const items = value.map((raw, index) => {
    const item = assertObject(raw, `items[${index}]`)
    if (!isContextMenuAction(item['action'])) throw new AppError('INVALID_INPUT', `Unknown menu action at items[${index}].`)
    return { action: item['action'], enabled: assertBoolean(item['enabled'], `items[${index}].enabled`) }
  })
  if (new Set(items.map((item) => item.action)).size !== items.length) {
    throw new AppError('INVALID_INPUT', 'A menu action appears twice.')
  }
  return items
}

/**
 * Paste is offered only when the clipboard holds text. The renderer can't know
 * that (it is given no clipboard access), so main decides it here.
 */
export function withClipboardState(items: ContextMenuItem[], clipboardHasText: boolean): ContextMenuItem[] {
  return items.map((item) => (item.action === 'paste' ? { ...item, enabled: item.enabled && clipboardHasText } : item))
}

/**
 * The native menu's template, in a fixed order with separators between groups.
 * Pure, so it can be unit-tested; `choose` is called with the clicked action.
 */
export function buildContextMenu(items: ContextMenuItem[], platform: NodeJS.Platform, choose: (action: ContextMenuAction) => void): MenuItemConstructorOptions[] {
  const template: MenuItemConstructorOptions[] = []
  for (const group of GROUPS) {
    const present = group.flatMap((action) => items.filter((item) => item.action === action))
    if (present.length === 0) continue
    if (template.length > 0) template.push({ type: 'separator' })
    for (const item of present) {
      template.push({ id: `context:${item.action}`, label: contextMenuLabel(item.action, platform), enabled: item.enabled, click: () => choose(item.action) })
    }
  }
  return template
}

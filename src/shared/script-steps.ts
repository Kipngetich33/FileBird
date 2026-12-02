/**
 * Splits a script into the commands that are typed one at a time (Milestone 12).
 *
 * Each step is typed with a status report after it on the same line, so a line
 * that would swallow that report (a trailing comment, an open quote) or leave
 * the shell waiting for more input (`if`, a heredoc) is stripped or refused.
 */
export type ParsedScript = { ok: true; steps: string[] } | { ok: false; line: number; message: string }

export const MAX_SCRIPT_LENGTH = 20_000
export const MAX_SCRIPT_STEPS = 100

const BLOCK_WORDS = /^(if|then|else|elif|fi|for|while|until|do|done|case|esac|select|function)(\s|;|$)/
const CONTINUES = /(&&|\|\||\|)$/

interface Scanned {
  /** The line without its comment. */
  code: string
  openQuote: boolean
  heredoc: boolean
  /** Ends with a backslash that escapes the line break. */
  escapedBreak: boolean
}

function scan(line: string): Scanned {
  let quote: '"' | "'" | '`' | null = null
  let heredoc = false
  let index = 0
  for (; index < line.length; index += 1) {
    const char = line[index]
    if (char === '\\' && quote !== "'") {
      if (index === line.length - 1) return { code: line.slice(0, index), openQuote: quote !== null, heredoc, escapedBreak: true }
      index += 1
      continue
    }
    if (quote !== null) {
      if (char === quote) quote = null
    } else if (char === '"' || char === "'" || char === '`') {
      quote = char
    } else if (char === '#' && (index === 0 || /[\s;&|]/.test(line[index - 1] ?? ''))) {
      break
    } else if (char === '<' && line[index + 1] === '<') {
      if (line[index + 2] === '<') index += 2
      else heredoc = true
    }
  }
  return { code: line.slice(0, index), openQuote: quote !== null, heredoc, escapedBreak: false }
}

/** A control character other than tab or line break would act as a keypress when typed. */
function hasKeypress(text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index)
    if ((code < 0x20 && code !== 9 && code !== 10 && code !== 13) || code === 0x7f) return true
  }
  return false
}

export function parseScript(body: string): ParsedScript {
  const fail = (line: number, message: string): ParsedScript => ({ ok: false, line, message })
  if (body.length > MAX_SCRIPT_LENGTH) return fail(1, 'The script is too long.')
  if (hasKeypress(body)) return fail(1, 'The script contains control characters.')

  const steps: string[] = []
  let pending = ''
  const lines = body.split(/\r\n|\r|\n/)
  for (let index = 0; index < lines.length; index += 1) {
    const number = index + 1
    // A typed tab would ask the shell to complete the word.
    const scanned = scan((lines[index] ?? '').replaceAll('\t', ' ').trim())
    if (scanned.openQuote) return fail(number, 'A quote is not closed on this line.')
    if (scanned.heredoc) return fail(number, 'Heredocs (<<) are not supported.')
    const code = scanned.code.trim()
    if (code === '') {
      if (scanned.escapedBreak) continue
      if (pending !== '' && (lines[index] ?? '').trim() === '') return fail(number, 'The command above is unfinished.')
      continue
    }
    if (BLOCK_WORDS.test(code) || /[{(]$/.test(code) || /^[})]/.test(code)) {
      return fail(number, 'Blocks over several lines (if, for, functions) are not supported.')
    }
    const joined = pending === '' ? code : `${pending} ${code}`
    if (scanned.escapedBreak || CONTINUES.test(code)) {
      pending = joined
      continue
    }
    pending = ''
    const step = joined.replace(/[\s;]+$/, '')
    if (step === '') continue
    if (/(^|[^&])&$/.test(step)) return fail(number, 'A command cannot end with & (running in the background).')
    steps.push(step)
  }
  if (pending !== '') return fail(lines.length, 'The last command is unfinished.')
  if (steps.length === 0) return fail(1, 'The script has no commands.')
  if (steps.length > MAX_SCRIPT_STEPS) return fail(1, `A script can have up to ${MAX_SCRIPT_STEPS} commands.`)
  return { ok: true, steps }
}

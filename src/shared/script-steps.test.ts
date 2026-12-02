import { describe, expect, it } from 'vitest'
import { parseScript } from './script-steps'

const steps = (body: string): string[] => {
  const parsed = parseScript(body)
  if (!parsed.ok) throw new Error(parsed.message)
  return parsed.steps
}

describe('parseScript', () => {
  it('takes one command per line, skipping blanks and comments', () => {
    expect(steps('# update\ncd ~/app\n\ngit pull --ff-only  # latest\r\nbench migrate;\n')).toEqual([
      'cd ~/app',
      'git pull --ff-only',
      'bench migrate'
    ])
  })

  it('joins continued lines', () => {
    expect(steps('a &&\n  b ||\n c |\n d\ne \\\n --flag')).toEqual(['a && b || c | d', 'e --flag'])
  })

  it('keeps # and << inside quotes or words', () => {
    expect(steps(`echo "# not << a comment" 'a#b' c#d`)).toEqual([`echo "# not << a comment" 'a#b' c#d`])
    expect(steps('cat <<< hello')).toEqual(['cat <<< hello'])
  })

  it('turns tabs into spaces', () => {
    expect(steps('ls\t-l')).toEqual(['ls -l'])
  })

  it.each([
    ['echo "open', 'quote'],
    ['cat <<EOF\nx\nEOF', 'Heredocs'],
    ['if true; then\necho\nfi', 'Blocks'],
    ['deploy() {\necho\n}', 'Blocks'],
    ['sleep 5 &', '&'],
    ['a &&', 'unfinished'],
    ['a &&\n\nb', 'unfinished'],
    ['# only a comment', 'no commands'],
    [`echo ${String.fromCharCode(3)}`, 'control']
  ])('refuses %j', (body, reason) => {
    const parsed = parseScript(body)
    expect(parsed.ok).toBe(false)
    if (!parsed.ok) expect(parsed.message).toContain(reason)
  })
})

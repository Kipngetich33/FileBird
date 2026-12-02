import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ScriptInput } from '../../shared/types/scripts'
import { ScriptStorage } from '../storage/script-storage'
import { ScriptsService } from './scripts.service'

const input = (over: Partial<ScriptInput> = {}): ScriptInput => ({
  name: 'update_services',
  description: '',
  body: 'git pull',
  local: false,
  anyServer: false,
  connectionIds: ['prod'],
  ...over
})

const profile = (id: string, host: string) => ({ id, name: id, host, port: 22, username: 'frappe', auth: { type: 'password' as const }, createdAt: '', updatedAt: '' })

describe('ScriptsService', () => {
  let dir: string
  let service: ScriptsService
  let tick = 0

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'bridgex-scripts-'))
    service = new ScriptsService({
      storage: new ScriptStorage(join(dir, 'scripts.json')),
      profiles: () => Promise.resolve([profile('prod', 'prod.example'), profile('staging', 'staging.example')]),
      serverOf: (id) => (id === 'closed' ? null : { host: `${id}.example`, port: 22, username: 'frappe' }),
      now: () => new Date((tick += 1000))
    })
  })
  afterEach(() => rm(dir, { recursive: true, force: true }))

  it('offers a script only where it is allowed', async () => {
    await service.save(null, input())
    await service.save(null, input({ name: 'everywhere', anyServer: true, connectionIds: [] }))
    await service.save(null, input({ name: 'mine', local: true, connectionIds: [] }))
    const names = async (target: Parameters<ScriptsService['listFor']>[0]) => (await service.listFor(target)).map((s) => s.name)
    expect(await names({ side: 'remote', connectionId: 'prod' })).toEqual(['everywhere', 'update_services'])
    expect(await names({ side: 'remote', connectionId: 'staging' })).toEqual(['everywhere'])
    expect(await names({ side: 'remote', connectionId: 'closed' })).toEqual([])
    expect(await names({ side: 'local' })).toEqual(['mine'])
  })

  it('refuses to run where it is not allowed, or after an edit', async () => {
    const saved = await service.save(null, input())
    const prod = { side: 'remote', connectionId: 'prod' } as const
    await expect(service.forRun(saved.id, saved.updatedAt, { side: 'local' })).rejects.toThrow('allowed')
    await expect(service.forRun(saved.id, saved.updatedAt, prod)).resolves.toMatchObject({ body: 'git pull' })
    await service.save(saved.id, input({ body: 'rm -rf build' }))
    await expect(service.forRun(saved.id, saved.updatedAt, prod)).rejects.toThrow('changed')
  })

  it('refuses bad names, duplicates and unsupported bodies', async () => {
    await service.save(null, input())
    await expect(service.save(null, input({ name: 'two words' }))).rejects.toThrow('name')
    await expect(service.save(null, input({ name: 'UPDATE_SERVICES' }))).rejects.toThrow('already')
    await expect(service.save(null, input({ name: 'b', body: 'if x; then\nfi' }))).rejects.toThrow('Line 1')
  })

  it('edits and deletes', async () => {
    const saved = await service.save(null, input())
    await service.save(saved.id, input({ name: 'renamed' }))
    expect((await service.list()).map((s) => s.name)).toEqual(['renamed'])
    await service.delete(saved.id)
    expect(await service.list()).toEqual([])
  })
})

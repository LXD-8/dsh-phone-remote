import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'

import { inject, name } from '../index.js'

test('host plugin injects the canonical Cordis associated service key', () => {
  assert.equal(name, 'phone-remote')
  assert.ok(inject.includes('webServer'))
  assert.ok(inject.includes('connection'))
  assert.ok(inject.includes('connection:authentication'))
  assert.ok(!inject.includes('connection.authentication'))
  assert.ok(!inject.some(key => key === 'timer' || key.startsWith('std:')))
})

test('package declares the audited DSH alpha range', async () => {
  const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(manifest.engines.dsh, '^0.4.0-alpha.1')
})

async function loadClientPlugin(windowMock) {
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  let definition
  windowMock.__ModuleLoader__ = { load(loaded) { definition = loaded } }
  vm.runInNewContext(source, { window: windowMock, URL }, { filename: 'client.js' })
  assert.ok(definition, 'client module registers with the module loader')
  return definition.factory(() => ({ createElement() {} }))
}

test('client still fills settings.section and opens sessions through the current APIs', async () => {
  const calls = { injected: [], registered: [], locales: [], opened: [], replaced: 0 }
  let scheduled
  const windowMock = {
    location: { href: 'https://phone.example/?phoneRemoteSession=session-1' },
    history: { replaceState() { calls.replaced += 1 } },
    addEventListener() {},
    removeEventListener() {},
    setTimeout(callback) { scheduled = callback; return 1 },
    clearTimeout() {},
  }
  const plugin = await loadClientPlugin(windowMock)
  assert.deepEqual(Array.from(plugin.inject), ['slots', 'locale', 'connection'])

  const ctx = {
    effect(callback) { callback() },
    locale: {
      register(...args) { calls.locales.push(args.slice(0, 2)); return () => {} },
      bind() { return key => key },
    },
    slots: {
      inject(key, callback) { calls.injected.push(key); return callback() },
      register(options) { calls.registered.push(options); return () => {} },
    },
    get(service) {
      return service === 'uiWorkspace'
        ? { openSession(id) { calls.opened.push(id) } }
        : undefined
    },
  }
  plugin.apply(ctx)
  assert.equal(typeof scheduled, 'function')
  scheduled()

  assert.deepEqual(calls.injected, ['settings.section'])
  assert.equal(calls.registered.length, 1)
  assert.equal(calls.registered[0].name, 'settings.section')
  assert.equal(calls.registered[0].id, 'phone-remote')
  assert.equal(calls.registered[0].order, 8)
  assert.equal(typeof calls.registered[0].label, 'function')
  assert.equal(calls.registered[0].label(), 'sectionLabel')
  assert.deepEqual(calls.locales, [['phone-remote', 'zh'], ['phone-remote', 'en']])
  assert.deepEqual(calls.opened, ['session-1'])
  assert.equal(calls.replaced, 1)
})

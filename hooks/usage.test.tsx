import { expect, test } from 'claude-code/testing'

test('band shows remaining quota on every surface', async ($, on) => {
  const now = Date.parse('2026-12-13T10:00:00Z')
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('clock.now', () => ({ value: now }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('clock.every', () => ({ value: undefined }))
  on('store.get', () => ({ value: undefined }))
  on('store.set', () => ({ value: undefined }))
  on('session.usage', () => ({
    value: {
      startedAt: now,
      context: {} as any,
      rateLimits: [
        { kind: 'five_hour', percentUsed: 38, resetsAt: '2026-12-13T12:13:00Z' },
        { kind: 'seven_day', percentUsed: 92.5, resetsAt: '2026-12-16T01:00:00Z' },
      ],
    },
  }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ plugin: 'usage-meter', component: 'AbovePrompt', props: {}, surface } as any)
    const t = await ui.find({ type: 'Text', text: /5小时额度/ })
    expect(t?.text).toContain('剩62%')
    expect(t?.text).toContain('2小时13分后重置')
    const w = await ui.find({ type: 'Text', text: /本周额度/ })
    expect(w?.text).toContain('剩8%')
    await ui.unmount()
  }
})

test('a line of quota follows each answer', async ($, on) => {
  const now = Date.parse('2026-12-13T10:00:00Z')
  on('clock.now', () => ({ value: now }))
  on('store.get', () => ({ value: undefined }))
  on('store.set', () => ({ value: undefined }))
  on('session.usage', () => ({
    value: { startedAt: now, context: {} as any, rateLimits: [{ kind: 'five_hour', percentUsed: 40, resetsAt: '2026-12-13T11:00:00Z' }] },
  }))
  on('turn.complete', () => ({ text: 'hi' }))
  const r = await $.turn.complete({ reason: 'answer', answer: 'hi', durationMs: 1, isAborted: false, turnId: 't1' } as any)
  expect(r.text).toBe('额度：5小时额度 剩60%（1小时0分后重置）')
})

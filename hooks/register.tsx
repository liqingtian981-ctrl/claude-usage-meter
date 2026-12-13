import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, SessionRateLimit } from 'claude-code'

import type { Limit, Reading } from '../types'

// 显示重置时刻用的时区（小时偏移）。容器是 UTC，这里默认北京时间。
const TZ_OFFSET_HOURS = 8
const TZ_LABEL = '北京时间'
const PANE = 'usage-meter'
const STORE_KEY = 'lastReading'

const reading = atom({ plugin: 'usage-meter', key: 'reading' } as const, null, { shape: 'reading-1' })
const nowAtom = atom({ plugin: 'usage-meter', key: 'now' } as const, 0)

const NAMES: Record<string, string> = {
  five_hour: '5小时额度',
  seven_day: '本周额度',
  spend_limit: '消费上限',
}
const nameOf = (kind: string) => NAMES[kind] ?? kind

const toLimits = (list: SessionRateLimit[]): Limit[] =>
  list.map(l => ({ kind: l.kind, percentUsed: l.percentUsed, resetsAt: l.resetsAt }))

const resetMs = (l: Limit) => (l.resetsAt ? Date.parse(l.resetsAt) : NaN)

// 已过重置时间的窗口视为已恢复（剩余 100%）
const effectiveUsed = (l: Limit, now: number) => {
  const t = resetMs(l)
  return Number.isFinite(t) && now >= t ? 0 : l.percentUsed
}

const fmtLeft = (ms: number) => {
  if (ms <= 0) return '已恢复'
  const m = Math.ceil(ms / 60000)
  const d = Math.floor(m / 1440)
  const h = Math.floor((m % 1440) / 60)
  const mm = m % 60
  if (d > 0) return `${d}天${h}小时后`
  if (h > 0) return `${h}小时${mm}分后`
  return `${mm}分钟后`
}

const WEEK = ['日', '一', '二', '三', '四', '五', '六']
const fmtClock = (t: number, now: number) => {
  const d = new Date(t + TZ_OFFSET_HOURS * 3600000)
  const n = new Date(now + TZ_OFFSET_HOURS * 3600000)
  const hm = `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`
  const sameDay = d.getUTCFullYear() === n.getUTCFullYear() && d.getUTCMonth() === n.getUTCMonth() && d.getUTCDate() === n.getUTCDate()
  if (sameDay) return `今天 ${hm}`
  const tomorrow = new Date(n.getTime() + 86400000)
  if (d.getUTCDate() === tomorrow.getUTCDate() && d.getUTCMonth() === tomorrow.getUTCMonth()) return `明天 ${hm}`
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()} 周${WEEK[d.getUTCDay()]} ${hm}`
}

const colorFor = (left: number) => (left <= 10 ? 'red' : left <= 30 ? 'yellow' : 'green')

const bar = (left: number, width = 10) => {
  const full = Math.max(0, Math.min(width, Math.round((left / 100) * width)))
  return '█'.repeat(full) + '░'.repeat(width - full)
}

const advice = (limits: Limit[], now: number) => {
  const worst = Math.max(0, ...limits.map(l => effectiveUsed(l, now)))
  if (worst >= 100) return '额度已用完，等重置后再继续'
  if (worst >= 90) return '快用完了，建议收尾，留给重要任务'
  if (worst >= 70) return '已用过半，注意节奏'
  return '额度充足'
}

const statusText = (limits: Limit[], now: number) =>
  limits
    .map(l => {
      const left = Math.round(100 - effectiveUsed(l, now))
      const t = resetMs(l)
      return `${nameOf(l.kind)} 剩${left}%${Number.isFinite(t) ? `（${fmtLeft(t - now)}重置）` : ''}`
    })
    .join(' · ')

async function save($: EngineInterface, limits: Limit[]) {
  if (limits.length === 0) return
  const r: Reading = { limits, at: await $.clock.now() }
  await update($, reading, () => r)
  try {
    await $.store.set(STORE_KEY, r)
  } catch {}
}

// 跨过阈值时提醒一次（按窗口 + 重置时刻去重）
async function warn($: EngineInterface, limits: Limit[]) {
  for (const l of limits) {
    const step = [100, 90, 80, 50].find(s => l.percentUsed >= s)
    if (!step) continue
    const key = `warned:${l.kind}:${l.resetsAt ?? ''}`
    const prev = Number((await $.store.get(key)) ?? 0)
    if (step <= prev) continue
    await $.store.set(key, step)
    const t = resetMs(l)
    const when = Number.isFinite(t) ? `，${fmtClock(t, await $.clock.now())}（${TZ_LABEL}）重置` : ''
    $.ui.toast(step >= 100 ? `${nameOf(l.kind)}已用完${when}` : `${nameOf(l.kind)}已用 ${step}%，剩 ${100 - step}%${when}`)
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    // 先用上次保存的读数，新对话一打开就能看到
    const stored = (await $.store.get(STORE_KEY)) as Reading | undefined
    if (stored && Array.isArray(stored.limits)) await update($, reading, cur => cur ?? stored)
    const startNow = await $.clock.now()
    await update($, nowAtom, () => startNow)

    try {
      const u = await $.session.usage()
      await save($, toLimits(u.rateLimits))
    } catch {}


    // 自动打开详情面板（界面支持面板时）
    void $.ui.open({ id: PANE, title: 'Claude 额度' })

    // 每分钟刷新一次倒计时
    $.clock.every(60000, async () => {
      const now = await $.clock.now()
      await update($, nowAtom, () => now)
      const r = await read($, reading)
      if (r) $.ui.status(statusText(r.limits, now))
    })

    return next(e)
  })

  on('session.measure', async ($, e, next) => {
    if (e.changed.includes('rateLimits')) {
      const limits = toLimits(e.rateLimits)
      await save($, limits)
      const now = await $.clock.now()
      await update($, nowAtom, () => now)
      if (limits.length) $.ui.status(statusText(limits, now))
      await warn($, limits)
    }
    return next(e)
  })

  // 每次回复下方附一行额度摘要：手机、网页、终端都能看到
  on('turn.complete', async ($, e, next) => {
    const r = await next(e)
    if (e.agentId !== undefined || e.reason !== 'answer') return r
    let limits: Limit[] = []
    try {
      limits = toLimits((await $.session.usage()).rateLimits)
    } catch {}
    if (limits.length === 0) limits = (await read($, reading))?.limits ?? []
    if (limits.length === 0) return r
    await save($, limits)
    const now = await $.clock.now()
    return { ...r, text: `额度：${statusText(limits, now)}` }
  })

  // 输入框上方的额度条：每个对话都会显示
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const r = await read($, reading)
    const now = (await read($, nowAtom)) || (await $.clock.now())
    const { Box, Text } = $.ui.resolve(e)

    if (!r || r.limits.length === 0) {
      return (
        <Box>
          <Text dimColor>额度：等待第一次读数（发一条消息后显示；API Key 模式下没有额度数据）</Text>
        </Box>
      )
    }

    return (
      <Box flexDirection="row" flexWrap="wrap">
        {r.limits.map(l => {
          const left = Math.round(100 - effectiveUsed(l, now))
          const t = resetMs(l)
          return (
            <Box key={l.kind} marginRight={2}>
              <Text>
                <Text bold>{nameOf(l.kind)} </Text>
                <Text color={colorFor(left)}>{bar(left)} 剩{left}%</Text>
                {Number.isFinite(t) ? <Text dimColor> · {fmtLeft(t - now)}重置</Text> : null}
              </Text>
            </Box>
          )
        })}
      </Box>
    )
  })

  // 详情面板（自动打开）
  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const r = await read($, reading)
    const now = (await read($, nowAtom)) || (await $.clock.now())
    const { Box, Text } = $.ui.resolve(e)

    if (!r || r.limits.length === 0) {
      return (
        <Box flexDirection="column">
          <Text dimColor>还没有额度读数。发一条消息后，Claude 的响应会带回最新额度。</Text>
          <Text dimColor>如果你用的是 API Key 而不是 Pro/Max 订阅，就没有这类额度。</Text>
        </Box>
      )
    }

    const ago = Math.max(0, Math.round((now - r.at) / 60000))
    return (
      <Box flexDirection="column">
        {r.limits.map(l => {
          const used = effectiveUsed(l, now)
          const left = Math.round(100 - used)
          const t = resetMs(l)
          return (
            <Box key={l.kind} flexDirection="column" marginBottom={1}>
              <Text bold>{nameOf(l.kind)}</Text>
              <Text color={colorFor(left)}>{bar(left, 24)} 剩 {left}%（已用 {Math.round(used)}%）</Text>
              {Number.isFinite(t) ? (
                <Text dimColor>
                  {fmtLeft(t - now)}重置 · {fmtClock(t, now)}（{TZ_LABEL}）
                </Text>
              ) : null}
            </Box>
          )
        })}
        <Text>{advice(r.limits, now)}</Text>
        <Text dimColor>读数更新于 {ago === 0 ? '刚刚' : `${ago} 分钟前`}（每次 Claude 回复后刷新）</Text>
      </Box>
    )
  })
}

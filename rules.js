export const names = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
export const types = ['rest', 'easy', 'long', 'tempo', 'intervals', 'strength']
const hard = ['long', 'tempo', 'intervals']

function number(value, name, min, max, integer = true) {
  if (typeof value !== 'number') throw new TypeError(`${name} must be a number`)
  if (!Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) {
    throw new RangeError(`Invalid ${name} (expected ${min} to ${max})`)
  }
}

export function replanWeek({week, missed, today, weeksToRace, reason}) {
  if (!Array.isArray(week) || week.length !== 7) throw new TypeError('Expected seven days')
  if (!Array.isArray(missed)) throw new TypeError('Missed days must be an array')
  number(today, 'today', 0, 6)
  if (weeksToRace !== null) number(weeksToRace, 'weeks to race', 0, Infinity, false)
  if (!['life', 'ill'].includes(reason)) throw new TypeError('Expected life or ill')
  for (const day of missed) number(day, 'missed day', 0, today)
  if (new Set(missed).size !== missed.length) throw new RangeError('Duplicate missed day')

  const revised = Array.from(week, (session, i) => {
    if (!types.includes(session?.type)) throw new TypeError(`Invalid session on ${names[i]}`)
    const rest = session.type === 'rest'
    number(session.minutes, 'minutes', rest ? 0 : 1, rest ? 0 : Number.MAX_SAFE_INTEGER)
    return missed.includes(i) ? {type: 'rest', minutes: 0} : {...session}
  })
  const days = revised.map((_, i) => ({
    status: missed.includes(i) ? 'missed' : i < today ? 'done' : 'kept',
    ruleId: null
  }))
  const open = names.map((_, i) => i).filter(i => days[i].status === 'kept')
  const notes = []
  let move = null
  const total = list => list.reduce((sum, s) => sum + s.minutes, 0)
  const plannedMinutes = total(week)
  function note(day, ruleId, text) {
    days[day].ruleId = ruleId
    notes.push({day, ruleId, text})
  }

  const keys = []
  for (const i of [...missed].sort((a, b) => a - b)) {
    const type = week[i].type
    if (hard.includes(type)) keys.push(i)
    else note(i, 'R1', `Let ${names[i]}’s ${type} go.`)
  }
  const stop = reason === 'ill' ? 'R2' : weeksToRace !== null && weeksToRace <= 2 ? 'R3' : null
  if (stop) {
    for (const i of keys) {
      const why = stop === 'R2' ? 'while you recover' : 'during your taper'
      note(i, stop, `Skip ${names[i]}’s ${week[i].type} ${why}.`)
    }
    const first = open.find(i => week[i].type !== 'rest')
    if (stop === 'R2' && hard.includes(week[first]?.type)) {
      const minutes = Math.min(45, week[first].minutes)
      revised[first] = {type: 'easy', minutes}
      days[first].status = 'changed'
      note(first, 'R2', `Replace ${names[first]}’s ${week[first].type} with ${minutes} easy minutes.`)
    }
  } else if (keys.length) {
    keys.sort((a, b) => hard.indexOf(week[a].type) - hard.indexOf(week[b].type))
    const [from, ...others] = keys
    const {type, minutes} = week[from]
    for (const i of others) {
      note(i, 'R4', `Skip ${names[i]}’s ${week[i].type} to give ${names[from]}’s ${type} priority.`)
    }
    const available = open.filter(i => !hard.includes(revised[i - 1]?.type) && !hard.includes(revised[i + 1]?.type))
    const find = kind => available.find(i => week[i].type === kind)
    const canRest = revised.filter(s => s.type === 'rest').length > 1
    const slot = find('easy') ?? (canRest ? find('rest') : undefined)
    const swap = type === 'long' ? find('intervals') ?? find('tempo') : undefined
    const to = slot ?? swap
    // A missed session normally frees its entire duration.
    const budget = to === undefined ? 0 : plannedMinutes - total(revised) + revised[to].minutes
    const duration = minutes <= budget ? minutes : Math.floor(budget / 5) * 5
    if (to === undefined || duration < minutes / 2) {
      note(from, 'R7', `Skip ${names[from]}’s ${type} because there’s no suitable day left.`)
    } else {
      const replaced = week[to].type
      const rule = slot === undefined ? 'R6' : 'R5'
      move = {from, to, replaced}
      revised[to] = {type, minutes: duration}
      days[to].status = 'changed'
      days[from].ruleId = rule
      note(to, rule, `Move ${names[from]}’s ${type} to ${names[to]} in place of ${replaced}.`)
      if (duration < minutes) {
        note(to, 'R8', `Shorten ${names[to]}’s ${type} to ${duration} minutes to stay within the weekly total.`)
      }
    }
  }
  const newMinutes = total(revised)
  if (newMinutes > plannedMinutes) throw new RangeError('Weekly minutes exceeded')
  return {week: revised, days, notes, plannedMinutes, newMinutes, move}
}

export function assessGap({daysOff, weeksToRace, goalMinutes}) {
  number(daysOff, 'days off', 1, 60)
  if (weeksToRace !== null) number(weeksToRace, 'weeks to race', 0, 30)
  if (goalMinutes !== null) number(goalMinutes, 'goal minutes', 120, 480)
  const revise = daysOff >= 10 && weeksToRace !== null && weeksToRace <= 8
  const level = daysOff <= 6 ? 'resume' : revise ? 'revise' : 'ease'
  const lines = ['Pick up your plan where it is now without repeating or squeezing in missed sessions.']
  if (level !== 'resume') lines.push('Slow the pace of your next fast sessions.')
  if (daysOff >= 10) lines.push(revise ? 'Be open to a slower goal.' : 'There is time to rebuild.')
  let cost = null
  if (daysOff < 7) lines.push('The study uses gaps under 7 days as its baseline, so it gives no cost figure for them.')
  if (weeksToRace !== null && weeksToRace < 3) {
    lines.push('The study leaves out the last three weeks because they are taper weeks.')
  } else if (weeksToRace > 12) {
    lines.push('The study only covers gaps in the last 12 weeks before the race.')
  } else if (daysOff >= 7) {
    cost = daysOff < 14 ? {low: 4.25, high: 4.25} : {low: 5, high: 8}
    if (goalMinutes !== null) {
      const minutes = percent => Math.round(goalMinutes * percent / 100)
      cost.slowerBy = {low: minutes(cost.low), high: minutes(cost.high)}
    }
    if (daysOff >= 21 && daysOff <= 27) {
      lines.push('The same study found almost 10% when the gap fell 3–7 weeks before the race and about 6% when it fell earlier.')
    }
  }
  lines.push('These are averages for recreational marathon runners, not a forecast for one person or medical advice.')
  return {level, lines, cost}
}

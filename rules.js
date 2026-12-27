export const names = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
export const types = ['rest', 'easy', 'long', 'tempo', 'intervals', 'strength']
export const labels = {
  rest: 'rest day', easy: 'easy session', long: 'long run',
  tempo: 'tempo', intervals: 'intervals', strength: 'strength session'
}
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

  const sessionName = i => `${names[i]}’s ${labels[week[i].type]}`
  const keys = []
  for (const i of [...missed].sort((a, b) => a - b)) {
    const type = week[i].type
    if (hard.includes(type)) keys.push(i)
    else note(i, 'R1', `Let ${sessionName(i)} go. Nothing gets added to another day.`)
  }
  const stop = reason === 'ill' ? 'R2' : weeksToRace !== null && weeksToRace <= 2 ? 'R3' : null
  if (stop) {
    for (const i of keys) {
      const why = stop === 'R2'
        ? 'Nothing gets made up while you recover.'
        : 'With two weeks or less to the race, rest helps more than a late session.'
      note(i, stop, `Let ${sessionName(i)} go. ${why}`)
    }
    const first = open.find(i => week[i].type !== 'rest')
    if (stop === 'R2' && hard.includes(week[first]?.type)) {
      const minutes = Math.min(45, week[first].minutes)
      revised[first] = {type: 'easy', minutes}
      days[first].status = 'changed'
      note(first, 'R2', `${sessionName(first)} becomes ${minutes} easy ${minutes === 1 ? "minute" : "minutes"}. See how that feels before the next hard day.`)
    }
  } else if (keys.length) {
    keys.sort((a, b) => hard.indexOf(week[a].type) - hard.indexOf(week[b].type))
    const available = open.filter(i => !hard.includes(revised[i - 1]?.type) && !hard.includes(revised[i + 1]?.type))
    const find = kind => available.find(i => week[i].type === kind)
    const canRest = revised.filter(s => s.type === 'rest').length > 1
    const rest = find('rest')
    const slot = find('easy') ?? (canRest ? rest : undefined)

    for (const from of keys) {
      const session = sessionName(from)
      if (move) {
        note(from, 'R4', `Let ${session} go. Only one key session comes back per week, and ${sessionName(move.from)} comes first.`)
        continue
      }
      const to = slot ?? (week[from].type === 'long' ? find('intervals') ?? find('tempo') : undefined)
      if (to === undefined) {
        let why = 'Every day you have left is hard or sits next to a hard one.'
        if (!open.length) why = 'There are no days left this week.'
        else if (rest !== undefined) {
          why = `${names[rest]} is your last rest day, so keep it free.`
        } else if (find('strength') !== undefined) {
          why = 'The only days that could fit are reserved for strength sessions.'
        }
        note(from, 'R7', `Let ${session} go. ${why}`)
        continue
      }

      const replaced = week[to].type
      const rule = slot === undefined ? 'R6' : 'R5'
      move = {from, to, replaced}
      revised[to] = {...week[from]}
      days[to].status = 'changed'
      days[from].ruleId = rule
      const day = names[to]
      if (rule === 'R6') {
        const verb = replaced === 'intervals' ? 'are' : 'is'
        let why = 'No easy or rest day was free next to easy days.'
        if (rest !== undefined) why = 'Your last rest day needs to stay free.'
        else if (revised[to - 1]?.type !== 'easy' || revised[to + 1]?.type !== 'easy') {
          why = 'No easy or rest day was available away from hard sessions.'
        }
        note(to, rule, `${session} takes ${day}, and ${sessionName(to)} ${verb} dropped. ${why}`)
      } else {
        const reason = replaced === 'rest' ? `${day} was a rest day and` : `${sessionName(to)} makes room, and`
        note(to, rule, `${session} moves to ${day}. ${reason} neither day next to it is hard.`)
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
  const revise = daysOff >= 11 || (daysOff >= 7 && weeksToRace !== null && weeksToRace <= 6)
  const level = daysOff <= 2 ? 'resume' : revise ? 'revise' : 'ease'
  const advice = []
  if (daysOff <= 2) {
    advice.push('Carry on with the plan as it stands today. Don’t squeeze in what you missed.')
  } else if (daysOff <= 4) {
    advice.push('Run easy for 2 to 3 days, then pick the schedule up again.')
  } else if (daysOff <= 6) {
    advice.push('Run easy for 3 to 4 days, then repeat the training week before the break and catch up with the plan after that.')
  } else if (daysOff <= 10) {
    advice.push('Run easy for as many days as you missed. Then repeat the last week you completed, run the week you missed, and pick the plan up from there.')
    if (daysOff < 10) advice.push('Some coaches are less strict: Pfitzinger and Douglas go straight back to the schedule when fewer than 10 days were lost.')
    if (revise) advice.push('There may not be enough weeks left for that, so be open to a slower goal.')
  } else {
    advice.push('Don’t rejoin the plan at this week. Start easy and rebuild, and expect that to take at least as long as the break.')
    advice.push('Choose a slower goal or a later race, above all if this is your first race at the distance.')
  }
  advice.push('If you were ill or injured, get the go-ahead from a doctor before you train hard again.')

  const study = []
  let cost = null
  if (daysOff < 7) study.push('The study uses gaps under 7 days as its baseline, so it gives no cost figure for them.')
  if (weeksToRace !== null && weeksToRace < 3) {
    study.push('The study leaves out the last three weeks because they are taper weeks.')
  } else if (weeksToRace > 12) {
    study.push('The study only covers gaps in the last 12 weeks before the race.')
  } else if (daysOff >= 7) {
    cost = daysOff < 14 ? {low: 4.25, high: 4.25} : {low: 5, high: 8}
    if (goalMinutes !== null) {
      const minutes = percent => Math.round(goalMinutes * percent / 100)
      cost.slowerBy = {low: minutes(cost.low), high: minutes(cost.high)}
    }
    if (daysOff >= 21 && daysOff <= 27) {
      study.push('The same study found almost 10% when the gap fell 3–7 weeks before the race and about 6% when it fell earlier.')
    }
  }
  study.push('These are averages for recreational marathon runners, not a forecast for one person or medical advice.')
  return {level, advice, study, cost}
}

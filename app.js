import {names, types, replanWeek, assessGap} from './rules.js'

const labels = {
  rest: 'Rest', easy: 'Easy', long: 'Long run',
  tempo: 'Tempo', intervals: 'Intervals', strength: 'Strength'
}

const get = id => document.getElementById(id)
function element(tag, text = '', className = '') {
  const node = document.createElement(tag)
  node.textContent = text
  node.className = className
  return node
}

function fill(select, choices) {
  choices.forEach((label, i) => {
    const option = element('option', label)
    option.value = i
    select.append(option)
  })
}

fill(get('today'), names)
get('today').value = 4
const initial = [['rest', 0], ['intervals', 60], ['easy', 45], ['tempo', 50],
  ['rest', 0], ['easy', 40], ['long', 110]]
const rows = initial.map(([type, duration], i) => {
  const row = element('div', '', 'row')
  const session = element('select')
  fill(session, types.map(type => labels[type]))
  session.value = types.indexOf(type)
  const minutes = element('input')
  minutes.type = 'number'
  minutes.required = true
  minutes.min = 1
  minutes.max = 1440
  minutes.value = duration
  const missed = element('input')
  missed.type = 'checkbox'
  missed.checked = i === 3
  for (const [control, name] of [[session, 'Session'], [minutes, 'Minutes'], [missed, 'Missed']]) {
    control.name = name + i
    control.setAttribute('aria-label', names[i] + ' ' + name)
  }
  const checkbox = element('label')
  checkbox.append(missed)
  row.append(element('span', names[i]), session, minutes, checkbox, element('span', '', 'error'))
  get('rows').append(row)
  return {session, minutes, missed}
})

function validate(input, message) {
  const error = input.parentElement.querySelector('.error')
  error.id = input.name + 'Error'
  error.textContent = message
  input.setAttribute('aria-describedby', error.id)
  input.setAttribute('aria-invalid', Boolean(message))
  return !message
}

function readNumber(input) {
  const range = input.max ? `${input.min}–${input.max}` : '0 or more'
  validate(input, input.validity.valid ? '' : `Enter ${range}.`)
  return input.value === '' ? null : input.valueAsNumber
}

function strip(title, sessions, days, peak) {
  const chart = element('div', '', 'strip')
  sessions.forEach(({type, minutes}, i) => {
    const status = title === 'Planned' && days[i].status === 'changed' ? 'kept' : days[i].status
    const cell = element('div', '', 'cell ' + status)
    const track = element('div', '', 'track')
    const bar = element('div', '', 'bar ' + type)
    bar.style.setProperty('--size', 100 * minutes / peak + '%')
    track.append(bar)
    const missedOnly = status === 'missed' && title === 'Reworked'
    const detail = element('span', missedOnly ? '' : labels[type], 'type')
    if (status === 'missed' || status === 'changed') {
      if (!missedOnly) detail.append(' ')
      detail.append(element('span', status === 'missed' ? 'Missed' : 'Changed', 'status'))
    }
    cell.append(element('strong', names[i].slice(0, 3)), track, detail)
    if (type !== 'rest' && !missedOnly) cell.append(element('span', minutes + ' min', 'minutes'))
    chart.append(cell)
  })
  return [element('h2', title), chart]
}

let copyText
function updateWeek() {
  const today = Number(get('today').value)
  const missed = []
  const week = rows.map(({session, minutes, missed: box}, i) => {
    const type = types[session.value]
    box.disabled = i > today || type === 'rest'
    if (box.disabled) box.checked = false
    if (box.checked) missed.push(i)
    minutes.disabled = type === 'rest'
    minutes.min = minutes.disabled ? 0 : 1
    if (minutes.disabled) minutes.value = 0
    else if (minutes.value === '0' && minutes.dataset.rest === 'true') minutes.value = 30
    minutes.dataset.rest = String(minutes.disabled)
    return {type, minutes: readNumber(minutes)}
  })
  const weeksToRace = readNumber(get('race'))
  get('feedback').textContent = ''
  get('copy').disabled = Boolean(get('week').querySelector('[aria-invalid="true"]'))
  if (get('copy').disabled) {
    get('comparison').textContent = 'Fix the marked field to see your week.'
    return
  }
  const result = replanWeek({week, missed, today, weeksToRace, reason: get('reason').value})
  const peak = Math.max(1, ...week.map(s => s.minutes))
  const total = `Planned ${result.plannedMinutes} min, reworked ${result.newMinutes} min`
  const list = element('ul')
  for (const note of result.notes) {
    const item = element('li', note.text + ' ')
    const link = element('a', 'Rule ' + note.ruleId.slice(1))
    link.href = '#' + note.ruleId
    item.append(link)
    list.append(item)
  }
  if (!result.notes.length) list.append(element('li', 'Keep your week as planned.'))
  get('comparison').replaceChildren(
    ...strip('Planned', week, result.days, peak),
    ...strip('Reworked', result.week, result.days, peak),
    element('p', total, 'total'), list
  )
  copyText = ['Reworked week', ...result.week.map(({type, minutes}, i) => {
    const status = result.days[i].status
    if (status === 'missed') return `${names[i]}: Missed`
    const duration = type === 'rest' ? '' : `, ${minutes} min`
    return `${names[i]}: ${labels[type]}${duration} (${status})`
  }), total].join('\n')
}

function time(minutes) {
  return Math.floor(minutes / 60) + ':' + String(minutes % 60).padStart(2, '0')
}

function updateGap() {
  const daysOff = readNumber(get('off'))
  const weeksToRace = readNumber(get('gapRace'))
  const value = get('goal').value.trim()
  const match = /^(\d{1,2}):([0-5]\d)$/.exec(value)
  const goalMinutes = match ? Number(match[1]) * 60 + Number(match[2]) : null
  validate(get('goal'), value && !(goalMinutes >= 120 && goalMinutes <= 480) ? 'Enter 2:00–8:00.' : '')
  if (get('gap').querySelector('[aria-invalid="true"]')) {
    get('guidance').textContent = 'Fix the marked field to see the advice.'
    return
  }
  const {level, advice, study, cost} = assessGap({daysOff, weeksToRace, goalMinutes})
  const headings = {resume: 'Resume your plan', ease: 'Ease back in', revise: 'Revisit your goal'}
  if (cost) {
    const range = (low, high) => low === high ? low : low + '–' + high
    let sentence = `Runners were about ${range(cost.low, cost.high)}% slower on average.`
    if (cost.slowerBy) {
      const {low, high} = cost.slowerBy
      sentence += ` ${time(goalMinutes)} becomes about ${range(time(goalMinutes + low), time(goalMinutes + high))}.`
    }
    study.splice(-1, 0, sentence)
  }
  get('guidance').replaceChildren(
    element('h2', headings[level]),
    ...advice.map(line => element('p', line)),
    element('h3', 'What the break may cost'),
    ...study.map(line => element('p', line))
  )
}

get('week').addEventListener('input', updateWeek)
get('gap').addEventListener('input', updateGap)
get('tool').addEventListener('change', event => {
  get('week').hidden = event.target.value === 'gap'
  get('gap').hidden = !get('week').hidden
  document.querySelector('.rules').hidden = get('week').hidden
})
get('copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(copyText)
    if (get('copy').disabled) return
    get('feedback').textContent = 'Week copied.'
  } catch {
    if (get('copy').disabled) return
    get('feedback').textContent = 'Copy failed. Allow clipboard access and try again.'
  }
})
updateWeek()
updateGap()

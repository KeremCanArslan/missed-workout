import test from 'node:test'
import assert from 'node:assert/strict'
import {replanWeek, assessGap, types} from './rules.js'

const week = [
  {type: 'rest', minutes: 0}, {type: 'intervals', minutes: 60},
  {type: 'easy', minutes: 45}, {type: 'tempo', minutes: 50},
  {type: 'rest', minutes: 0}, {type: 'easy', minutes: 40},
  {type: 'long', minutes: 110}
]
const plan = overrides => replanWeek({week, today: 4, missed: [3], weeksToRace: null, reason: 'life', ...overrides})

test('Prefilled week moves Thursday tempo to Friday', () => {
  const result = plan()
  assert.deepEqual(result.move, {from: 3, to: 4, replaced: 'rest'})
  assert.deepEqual(result.week.slice(4), [week[3], week[5], week[6]])
  assert.equal(result.newMinutes, result.plannedMinutes)
})

test('R1 lets rest, easy and strength go', () => {
  const result = plan({week: [...week.slice(0, 3), {type: 'strength', minutes: 25}, ...week.slice(4)], missed: [0, 2, 3]})
  assert.equal(result.move, null)
  assert.deepEqual(result.notes.map(n => n.ruleId), ['R1', 'R1', 'R1'])
})

test('R2 eases only the first session after rest', () => {
  const result = plan({reason: 'ill', today: 0, missed: []})
  assert.deepEqual(result.week[1], {type: 'easy', minutes: 45})
  assert.deepEqual(result.week[3], week[3])
  assert.equal(plan({reason: 'ill'}).week[6].type, 'long')
})

test('R3 skips a missed tempo two weeks out', () => {
  assert.equal(plan({weeksToRace: 2}).notes[0].ruleId, 'R3')
  assert.ok(plan({weeksToRace: 3}).move)
})

test('R4 prioritizes long over tempo over intervals', () => {
  const result = plan({week: [week[6], ...week.slice(1)], missed: [1, 3, 0]})
  assert.equal(result.move.from, 0)
  assert.equal(result.notes.filter(n => n.ruleId === 'R4').length, 2)
  assert.equal(plan({missed: [1, 3]}).move.from, 3)
})

test('R5 prefers safe easy days and avoids hard neighbours', () => {
  assert.equal(plan({week: [...week.slice(0, 6), week[2]]}).move.to, 5)
  assert.equal(plan().move.to, 4)
})

test('R6 replaces intervals before tempo for a missed long run', () => {
  const result = plan({week: [week[6], week[2], week[3], week[2], week[1], week[2], week[6]], today: 1, missed: [0]})
  assert.deepEqual(result.move, {from: 0, to: 4, replaced: 'intervals'})
  assert.equal(result.notes[0].ruleId, 'R6')
})

test('R7 leaves Sunday long alone when Saturday was missed', () => {
  const result = plan({today: 5, missed: [5], week: [...week.slice(0, 5), week[3], week[6]]})
  assert.equal(result.move, null)
  assert.equal(result.notes[0].ruleId, 'R7')
})

test('R8 counts the missed minutes once and removes the displaced easy minutes', () => {
  const result = plan({week: [...week.slice(0, 6), week[2]]})
  assert.equal(result.newMinutes, result.plannedMinutes - 40)
})

const gap = (daysOff, weeksToRace = 8, goalMinutes = 240) => assessGap({daysOff, weeksToRace, goalMinutes})
test('Invalid inputs', () => {
  for (const values of [{missed: [5]}, {today: 7}, {weeksToRace: -1}, {week: [{type: 'rest', minutes: 1}, ...week.slice(1)]}]) {
    assert.throws(() => plan(values), RangeError)
  }
  assert.throws(() => plan({reason: 'other'}), TypeError)
  assert.throws(() => plan({week: []}), TypeError)
  for (const args of [[0], [61], [1.5], [7, 31], [7, 5, 119], [7, 5, 481]]) {
    assert.throws(() => gap(...args), RangeError)
  }
})

for (const [days, level, low, high] of [
  [6, 'resume'], [7, 'ease', 4.25, 4.25], [9, 'ease', 4.25, 4.25],
  [10, 'revise', 4.25, 4.25], [13, 'revise', 4.25, 4.25],
  [14, 'revise', 5, 8], [21, 'revise', 5, 8], [28, 'revise', 5, 8]
]) {
  test(`Gap of ${days} days`, () => {
    const result = gap(days)
    assert.equal(result.level, level)
    assert.equal(result.cost?.low, low)
    assert.equal(result.cost?.high, high)
    assert.equal(result.lines.some(line => line.includes('almost 10%')), days === 21)
  })
}

test('Race window, optional goal and rounding', () => {
  assert.equal(gap(10, 9).level, 'ease')
  assert.equal(gap(10, 2).cost, null)
  assert.equal(gap(10, 13).cost, null)
  assert.deepEqual(gap(7, 3).cost.slowerBy, {low: 10, high: 10})
  assert.deepEqual(gap(27, 12).cost.slowerBy, {low: 12, high: 19})
  assert.deepEqual(gap(60, null, null).cost, {low: 5, high: 8})
})

test('20,000 seeded weeks preserve past sessions, spacing, minutes and inputs', () => {
  let seed = 73
  const random = max => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return Math.floor(seed / 4294967296 * max)
  }
  const hard = session => ['tempo', 'long', 'intervals'].includes(session.type)
  for (let n = 0; n < 20000; n++) {
    const today = random(7)
    const input = {
      week: week.map(() => {
        const type = types[random(6)]
        return {type, minutes: type === 'rest' ? 0 : 5 * (1 + random(40))}
      }),
      missed: week.flatMap((_, i) => i <= today && random(3) === 0 ? [i] : []),
      today, reason: random(4) ? 'life' : 'ill', weeksToRace: random(10)
    }
    const before = JSON.stringify(input)
    const result = replanWeek(input)
    assert.equal(JSON.stringify(input), before)
    assert.ok(result.newMinutes <= result.plannedMinutes)
    if (input.reason === 'ill' || input.weeksToRace <= 2) assert.equal(result.move, null)
    let moved = 0
    result.week.forEach((session, i) => {
      if (i < today && !input.missed.includes(i)) assert.deepEqual(session, input.week[i])
      if (hard(session) && session.type !== input.week[i].type) moved++
      if (i && hard(session) && hard(result.week[i - 1])) {
        assert.ok(hard(input.week[i]) && hard(input.week[i - 1]))
      }
    })
    assert.equal(moved, Number(Boolean(result.move)))
  }
})

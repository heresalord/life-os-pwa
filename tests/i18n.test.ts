import test from 'node:test'
import assert from 'node:assert/strict'
import { formatMessage, detectLocale } from '../src/i18n/message.ts'
import {
  foldForSearch,
  formatCurrency,
  formatNumber,
  localizedWeekdayNames,
  matchesSearch,
  parseLocalizedNumber,
} from '../src/i18n/format.ts'

test('ICU interpolation, plural, and select messages', () => {
  assert.equal(formatMessage('Hello {name}', 'en', { name: 'Rock' }), 'Hello Rock')
  assert.equal(formatMessage('across {{count}} currencies', 'en', { count: 3 }), 'across 3 currencies')
  const tasks = '{count, plural, =0 {No tasks} one {One task} other {# tasks}}'
  assert.equal(formatMessage(tasks, 'en', { count: 0 }), 'No tasks')
  assert.equal(formatMessage(tasks, 'en', { count: 1 }), 'One task')
  assert.equal(formatMessage(tasks, 'en', { count: 1200 }), '1,200 tasks')
  const taches = '{count, plural, =0 {Aucune tâche} one {Une tâche} other {# tâches}}'
  assert.equal(formatMessage(taches, 'fr', { count: 1 }), 'Une tâche')
  assert.match(formatMessage(taches, 'fr', { count: 1200 }), /1\s200 tâches/)
  assert.equal(
    formatMessage('{kind, select, task {Tâche} other {Élément}}', 'fr', { kind: 'task' }),
    'Tâche',
  )
})

test('locale detection prefers stored choice then browser language', () => {
  assert.equal(detectLocale('fr', ['en-US']), 'fr')
  assert.equal(detectLocale(null, ['fr-FR', 'en-US']), 'fr')
  assert.equal(detectLocale(null, ['es-ES']), 'en')
})

test('French number, currency, weekday, search, and parsing conventions', () => {
  assert.match(formatNumber('fr', 1234.5, { minimumFractionDigits: 2 }), /1\s234,50/)
  assert.match(formatCurrency('fr', 1234.5, 'XOF'), /1\s235|1\s234/)
  assert.equal(localizedWeekdayNames('fr')[0].toLowerCase().startsWith('lun'), true)
  assert.equal(foldForSearch('Réunion Été'), 'reunion ete')
  assert.equal(matchesSearch('reunion', 'Réunion importante'), true)
  assert.equal(parseLocalizedNumber('1 234,50'), 1234.5)
  assert.equal(parseLocalizedNumber('12,5'), 12.5)
})

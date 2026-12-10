#!/usr/bin/env node
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const root = process.cwd()
const strict = process.argv.includes('--strict')
const maxHardcodedArg = process.argv.find((arg) => arg.startsWith('--max-hardcoded='))
const maxHardcoded = maxHardcodedArg ? Number(maxHardcodedArg.split('=')[1]) : null

function flatten(value, prefix = '', out = new Map()) {
  for (const [key, child] of Object.entries(value)) {
    const path = prefix ? `${prefix}.${key}` : key
    if (child && typeof child === 'object') flatten(child, path, out)
    else out.set(path, String(child))
  }
  return out
}

const en = flatten(JSON.parse(readFileSync(join(root, 'src/i18n/locales/en.json'), 'utf8')))
const fr = flatten(JSON.parse(readFileSync(join(root, 'src/i18n/locales/fr.json'), 'utf8')))
const missingFr = [...en.keys()].filter((key) => !fr.has(key))
const extraFr = [...fr.keys()].filter((key) => !en.has(key))

function placeholders(message) {
  return [...message.matchAll(/\{\{?\s*([A-Za-z0-9_]+)\s*(?:,|\}\}?)/g)].map((match) => match[1]).sort().join(',')
}
const placeholderMismatches = [...en.keys()].filter(
  (key) => fr.has(key) && placeholders(en.get(key)) !== placeholders(fr.get(key)),
)

function walk(dir, files = []) {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) walk(path, files)
    else if (/\.(ts|tsx)$/.test(entry)) files.push(path)
  }
  return files
}

const usedKeys = new Set()
const hardcoded = []
const allowText = new Set(['Kairo', 'OK', 'P1', 'P2', 'P3', 'P4'])
for (const file of walk(join(root, 'src'))) {
  const source = readFileSync(file, 'utf8')
  for (const match of source.matchAll(/\bt\(\s*['"]([^'"]+)['"]/g)) usedKeys.add(match[1])
  if (!file.endsWith('.tsx')) continue
  const rel = relative(root, file)
  const patterns = [
    />\s*([A-Za-z][A-Za-z0-9 ,.!?'’:/()\-]{2,})\s*</g,
    /(?:placeholder|title|aria-label)="([A-Za-z][^"]{2,})"/g,
  ]
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) {
      const text = match[1].trim()
      if (!allowText.has(text)) hardcoded.push({ file: rel, text })
    }
  }
}
const missingUsed = [...usedKeys].filter((key) => !en.has(key) || !fr.has(key))

console.log(`i18n keys: en=${en.size} fr=${fr.size}`)
console.log(`missing fr=${missingFr.length} extra fr=${extraFr.length} placeholder mismatches=${placeholderMismatches.length}`)
console.log(`static t() keys=${usedKeys.size} missing used=${missingUsed.length}`)
console.log(`hardcoded UI string candidates=${hardcoded.length} across ${new Set(hardcoded.map((x) => x.file)).size} files`)
if (process.argv.includes('--list-hardcoded')) {
  for (const item of hardcoded.slice(0, 200)) console.log(`${item.file}: ${item.text}`)
}
for (const [label, values] of [
  ['missing fr', missingFr],
  ['extra fr', extraFr],
  ['placeholder mismatches', placeholderMismatches],
  ['missing used', missingUsed],
]) {
  if (values.length) console.log(`${label}: ${values.slice(0, 50).join(', ')}`)
}

const failures =
  missingFr.length + extraFr.length + placeholderMismatches.length + missingUsed.length
if (failures > 0) process.exitCode = 1
if (strict && hardcoded.length > 0) process.exitCode = 1
if (maxHardcoded !== null && hardcoded.length > maxHardcoded) process.exitCode = 1

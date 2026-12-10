#!/usr/bin/env node
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const root = process.cwd()
const strict = process.argv.includes('--strict')
function walk(dir, files = []) {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) walk(path, files)
    else if (entry.endsWith('.tsx')) files.push(path)
  }
  return files
}

const findings = []
for (const file of walk(join(root, 'src'))) {
  const rel = relative(root, file)
  const source = readFileSync(file, 'utf8')
  for (const match of source.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)) {
    const attrs = match[1]
    const body = match[2].replace(/<[^>]+>/g, '').replace(/\{[^}]+\}/g, '').trim()
    if (!body && !/aria-label|aria-labelledby|title=/.test(attrs)) {
      findings.push(`${rel}: icon-only button without accessible name`)
    }
  }
  const labels = [...source.matchAll(/<label\b([^>]*)>/g)]
  for (const label of labels) {
    if (!/htmlFor=/.test(label[1])) findings.push(`${rel}: label without htmlFor`)
  }
  if (/window\.confirm|(?<![\w.])alert\(/.test(source)) findings.push(`${rel}: native alert/confirm`)
  if (/focus:outline-none/.test(source)) findings.push(`${rel}: focus:outline-none`)
  if (/text-\[(?:8|9|10|11)px\]/.test(source)) findings.push(`${rel}: very small text`)
}

const counts = new Map()
for (const finding of findings) {
  const kind = finding.split(': ').slice(1).join(': ')
  counts.set(kind, (counts.get(kind) ?? 0) + 1)
}
console.log(`a11y static findings=${findings.length}`)
for (const [kind, count] of [...counts.entries()].sort((a, b) => b[1] - a[1])) {
  console.log(`${count} ${kind}`)
}
if (process.argv.includes('--list')) findings.slice(0, 300).forEach((finding) => console.log(finding))
if (strict && findings.length) process.exitCode = 1

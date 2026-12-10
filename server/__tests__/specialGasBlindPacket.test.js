import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { buildBlindPacket } from '../domains/specialGas/validation/blindPacket.js'

function loadManifest() { return JSON.parse(readFileSync(new URL('../domains/specialGas/validation/benchmark-manifest.json', import.meta.url), 'utf8')) }
function countBy(rows, key) { return Object.fromEntries([...rows.reduce((map, row) => map.set(row[key], (map.get(row[key]) || 0) + 1), new Map())].sort()) }

describe('special gas blind packets', () => {
  it('builds two isolated packets with all 24 cases and no model answers', () => {
    const manifest = loadManifest()
    expect(manifest.cases).toHaveLength(24)
    expect(countBy(manifest.cases, 'materialId')).toEqual({ 'chlorine-v1': 8, 'hydrogen-v1': 8, 'silane-v1': 8 })
    const packetA = buildBlindPacket(manifest, { roundKey: 'round-a', seed: 20260714 })
    const packetB = buildBlindPacket(manifest, { roundKey: 'round-b', seed: 20260715 })
    expect(packetA.cases).toHaveLength(24); expect(packetB.cases).toHaveLength(24)
    expect(JSON.stringify(packetA)).not.toMatch(/expected|groundTruth|modelAnswer|dispute/i)
    expect(packetA.cases.map((item) => item.caseId)).not.toEqual(packetB.cases.map((item) => item.caseId))
  })
})


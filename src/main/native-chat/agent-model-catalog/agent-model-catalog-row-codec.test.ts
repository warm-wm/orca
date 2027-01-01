import { describe, expect, it } from 'vitest'
import {
  agentModelCatalogEntry,
  agentModelCatalogResultFromEntry
} from './agent-model-catalog-entry'
import { AgentModelCatalogInternPool } from './agent-model-catalog-intern'
import {
  decodeCatalogRowJson,
  encodeCatalogRow,
  encodeCatalogRowJson,
  needsCatalogRowCompression,
  parseCatalogEntry
} from './agent-model-catalog-row-codec'

describe('agent-model-catalog-row-codec', () => {
  it('round-trips large JSON rows compressed with zstd and passes through legacy plain JSON', async () => {
    const models = Array.from({ length: 80 }, (_, index) => ({
      id: `provider/model-${index}`,
      label: `Provider Model ${index}`,
      isDefault: index === 0,
      efforts: [
        { value: 'low', label: 'Low' },
        { value: 'medium', label: 'Medium' },
        { value: 'high', label: 'High' }
      ]
    }))
    const raw = JSON.stringify({ agent: 'opencode', fingerprint: 'fp-1', discovered: { models } })

    expect(needsCatalogRowCompression(raw)).toBe(true)
    const encoded = await encodeCatalogRowJson(raw)
    expect(encoded.startsWith('z1:')).toBe(true)
    expect(encoded.length).toBeLessThan(raw.length / 4)
    expect(needsCatalogRowCompression(encoded)).toBe(false)
    expect(await decodeCatalogRowJson(encoded)).toBe(raw)
    expect(await decodeCatalogRowJson(raw)).toBe(raw)
  })

  it('keeps rows above the decode limit readable without queueing a rewrite on load', async () => {
    const raw = catalogJsonOfSize(65 * 1024 * 1024)
    const encoded = await encodeCatalogRowJson(raw)
    expect(encoded).toBe(raw)
    expect(await decodeCatalogRowJson(encoded)).toBe(raw)
    expect(needsCatalogRowCompression(encoded)).toBe(false)
  })

  // The parser rebuilds a row field by field; losing these drops the level under Ultracode after a restart.
  it('keeps the chat efforts and the levels Ultracode runs at', async () => {
    const model = {
      id: 'claude-opus-5-6',
      label: 'Opus 5.6',
      isDefault: true,
      efforts: [{ value: 'xhigh', label: 'Extra high' }],
      chatEfforts: [{ value: 'ultracode', label: 'Ultracode' }],
      ultracodeAtAnyLevel: true as const
    }
    const discovered = { models: [model], origin: 'probe' as const, at: 1, complete: true }
    const entry = agentModelCatalogEntry('claude', 'fp-4', discovered, null, null)!
    const { json } = await encodeCatalogRow(entry)
    const saved: unknown = JSON.parse(await decodeCatalogRowJson(json))

    expect(parseCatalogEntry(saved, new AgentModelCatalogInternPool())?.models).toEqual([model])
  })

  it('round-trips a provider-owned Codex catalog flag and its exact models', async () => {
    const entry = agentModelCatalogEntry(
      'codex',
      'flux',
      {
        models: [
          {
            id: 'agent-plan:0:gpt-6-2-sol-261117',
            label: 'GPT-6.2 Sol',
            isDefault: false,
            efforts: []
          },
          {
            id: 'agent-plan:0:deepseek-v4-1-flash-1214-261214',
            label: 'deepseek-v4.1-flash-1214',
            isDefault: false,
            efforts: []
          }
        ],
        origin: 'probe',
        at: 1000,
        complete: true,
        usesLocalModelCatalog: true
      },
      null,
      null,
      'stamp',
      undefined,
      1000
    )
    expect(entry).not.toBeNull()

    const row = await encodeCatalogRow(entry!)
    const parsed = parseCatalogEntry(
      JSON.parse(await decodeCatalogRowJson(row.json)),
      new AgentModelCatalogInternPool()
    )

    expect(parsed?.discovered?.usesLocalModelCatalog).toBe(true)
    expect(parsed?.models.map(({ id, label }) => [id, label])).toEqual([
      ['agent-plan:0:gpt-6-2-sol-261117', 'GPT-6.2 Sol'],
      ['agent-plan:0:deepseek-v4-1-flash-1214-261214', 'deepseek-v4.1-flash-1214']
    ])
    expect(parsed && agentModelCatalogResultFromEntry(parsed, false, false)).toMatchObject({
      usesLocalModelCatalog: true
    })
  })
})

function catalogJsonOfSize(bytes: number): string {
  return JSON.stringify({
    agent: 'opencode',
    fingerprint: 'fp-3',
    discovered: { models: [{ id: 'provider/model', label: 'x'.repeat(bytes) }] }
  })
}

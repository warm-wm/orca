import { describe, expect, it } from 'vitest'
import type { CodexAppServerConnection } from '../../app-server/codex-app-server-connection-types'
import { fetchCodexModelCatalogListing } from './codex-structured-model-catalog'

const FLUX_MODELS = [
  { model: 'agent-plan:0:gpt-6-2-sol-261117', displayName: 'GPT-6.2 Sol' },
  { model: 'agent-plan:0:gpt-6-2-astra-261117', displayName: 'GPT-6.2 Astra' },
  {
    model: 'agent-plan:0:deepseek-v4-1-flash-1214-261214',
    displayName: 'deepseek-v4.1-flash-1214'
  }
]

function catalogConnection(config: Record<string, unknown>) {
  return {
    request: async (method: string) => {
      if (method === 'model/list') {
        return { data: FLUX_MODELS, nextCursor: null }
      }
      if (method === 'config/read') {
        return { config }
      }
      throw new Error(`unexpected request: ${method}`)
    }
  } satisfies Pick<CodexAppServerConnection, 'request'>
}

describe('Codex provider model catalog', () => {
  it('marks a model_catalog_json listing as provider-owned and keeps its actual models', async () => {
    const connection = catalogConnection({
      model_provider: 'flux',
      model_catalog_json: '/Users/test/.codex/flux-model-catalog.json',
      model: 'agent-plan:0:deepseek-v4-1-flash-1214-261214',
      model_reasoning_effort: 'high'
    })

    const listing = await fetchCodexModelCatalogListing({ connection })

    expect(listing.usesLocalModelCatalog).toBe(true)
    expect(listing.models.map(({ id, label }) => [id, label])).toEqual([
      ['agent-plan:0:gpt-6-2-sol-261117', 'GPT-6.2 Sol'],
      ['agent-plan:0:gpt-6-2-astra-261117', 'GPT-6.2 Astra'],
      ['agent-plan:0:deepseek-v4-1-flash-1214-261214', 'deepseek-v4.1-flash-1214']
    ])
  })

  it('leaves an official Codex listing without a provider-owned catalog', async () => {
    const connection = catalogConnection({ model_provider: 'openai', model: 'gpt-6.2-sol' })

    const listing = await fetchCodexModelCatalogListing({ connection })

    expect(listing.usesLocalModelCatalog).toBeUndefined()
    expect(listing.models.map(({ id }) => id)).toEqual(FLUX_MODELS.map(({ model }) => model))
  })
})

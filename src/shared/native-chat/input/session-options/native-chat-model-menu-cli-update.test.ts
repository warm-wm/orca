import { expect, it } from 'vitest'
import type { AgentSessionModelCatalogResult } from '../../../agent-session/agent-session-wire'
import type { AgentSessionOptionCatalog } from '../../../agent-session/options/catalog-providers/agent-session-option-catalog-types'
import type { SessionOptionsCliUpdate } from '../native-chat-session-options'
import { modelMenuCliUpdate } from './native-chat-model-menu-cli-update'
import {
  applyStructuredAgentSessionModelCatalog,
  createStructuredAgentSessionOptionState
} from '../../../agent-session/options/structured-agent-session-options'

const codexCliUpdate: SessionOptionsCliUpdate = {
  agent: 'codex',
  models: [
    { id: 'gpt-6.2-sol', name: 'GPT-6.2-Sol', minVersion: '0.169.1' },
    { id: 'gpt-6.2-astra', name: 'GPT-6.2-Astra', minVersion: '0.169.1' }
  ],
  runnable: true,
  phase: 'idle',
  start: () => {},
  openFailure: () => {}
}

type ListedCatalogResult = Exclude<AgentSessionModelCatalogResult, { origin: 'unknown' }>

const result = (
  models: string[],
  extra: Partial<ListedCatalogResult> = {}
): ListedCatalogResult => ({
  origin: 'probe',
  models: models.map((id) => ({ id, label: id, isDefault: false, efforts: [] })),
  fetchedAt: 2000,
  ...extra
})

const seed: AgentSessionOptionCatalog = { models: [], modelApply: {} }

it('keeps a provider-owned Codex catalog menu free of CLI upgrade models', () => {
  const catalog = result(
    [
      'agent-plan:0:gpt-6-2-sol-261117',
      'agent-plan:0:gpt-6-2-astra-261117',
      'agent-plan:0:deepseek-v4-1-flash-1214-261214'
    ],
    { usesLocalModelCatalog: true }
  )
  const state = applyStructuredAgentSessionModelCatalog(
    createStructuredAgentSessionOptionState('codex', seed),
    seed,
    catalog,
    { newLaunch: true, coherentCatalog: true }
  )

  expect(state.usesLocalModelCatalog).toBe(true)
  expect(state.catalog?.models.map(({ id }) => id)).toEqual(catalog.models.map(({ id }) => id))
  expect(modelMenuCliUpdate(codexCliUpdate, state.usesLocalModelCatalog)).toBeUndefined()
})

it('keeps CLI upgrade models for official Codex and Claude menus', () => {
  for (const agent of ['codex', 'claude']) {
    const state = applyStructuredAgentSessionModelCatalog(
      createStructuredAgentSessionOptionState(agent, seed),
      seed,
      result(['gpt-6.2-sol']),
      { newLaunch: true, coherentCatalog: true }
    )
    expect(state.usesLocalModelCatalog).toBeUndefined()
    expect(modelMenuCliUpdate(codexCliUpdate, state.usesLocalModelCatalog)).toBe(codexCliUpdate)
  }
})

it('drops the provider-owned mark when a later Codex catalog is official again', () => {
  const seedState = createStructuredAgentSessionOptionState('codex', seed)
  const providerState = applyStructuredAgentSessionModelCatalog(
    seedState,
    seed,
    result(['agent-plan:0:gpt-6-2-sol-261117'], { usesLocalModelCatalog: true }),
    { newLaunch: true, coherentCatalog: true }
  )
  const officialState = applyStructuredAgentSessionModelCatalog(
    providerState,
    seed,
    result(['gpt-6.2-sol']),
    { newLaunch: true, coherentCatalog: true }
  )

  expect(officialState.usesLocalModelCatalog).toBeUndefined()
  expect(modelMenuCliUpdate(codexCliUpdate, officialState.usesLocalModelCatalog)).toBe(
    codexCliUpdate
  )
})

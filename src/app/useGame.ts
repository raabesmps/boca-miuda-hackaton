import { shallowRef, ref } from 'vue'
import {
  createEngine,
  createRehearsal,
  publicView,
  type CommandBody,
  type Engine,
  type EndPeriodQuote,
  type PublicView,
  type RejectCode,
} from '../engine'
import { acquireWriterLock, chooseStore } from '../persistence/browser'
import { SaveSession, type LegacyOutcome, type SaveStatus, type Variant } from '../persistence/save'

const makeScenario = (v: Variant) => createRehearsal({ omitsOrigin: v.omitsOrigin })

export function useGame() {
  const { store, persistent } = chooseStore()
  const session = new SaveSession(store)
  const loaded = session.load(makeScenario)
  if (!persistent) session.status = 'memory'

  let variant: Variant = loaded.kind === 'ok' ? loaded.variant : { omitsOrigin: [] }
  let engine: Engine = createEngine(makeScenario(variant), loaded.kind === 'ok' ? loaded.batches : [])

  // Development and technical builds only: removed from the normal bundle (D191).
  const inspector = __INSPECTOR__ ? import('../inspector/hook').then((h) => (h.attach(() => engine), h)) : null

  const view = shallowRef<PublicView>(publicView(engine.scenario, engine.state, engine.log))
  const status = ref<SaveStatus>(session.status)
  const message = ref<RejectCode | 'restartFailed' | null>(null)
  const pendingEnd = ref<EndPeriodQuote | null>(null)
  const demoOmitted = ref(variant.omitsOrigin.length > 0)
  // What happened to an older save: migrated, kept aside, or not readable. Shown once at the top.
  const legacy = ref<LegacyOutcome>(session.legacy)

  void acquireWriterLock(() => refresh()).then((ok) => {
    if (!ok) {
      session.setReadonly()
      refresh()
    }
  })

  function refresh(): void {
    view.value = publicView(engine.scenario, engine.state, engine.log)
    status.value = session.status
    if (__INSPECTOR__) void inspector?.then((h) => h.notify())
  }

  function send(body: CommandBody): boolean {
    pendingEnd.value = null
    const result = engine.dispatch({
      ...body,
      commandId: `c${engine.state.batches + 1}`,
      context: { period: engine.state.period },
    } as Parameters<Engine['dispatch']>[0])
    if (result.status === 'rejected') {
      message.value = result.code
      refresh()
      return false
    }
    message.value = null
    // Save after every completed command; a duplicate changed nothing.
    if (result.status === 'applied') session.write(engine.scenario.id, variant, engine.log)
    refresh()
    return true
  }

  function askEnd(): void {
    pendingEnd.value = engine.quoteEndPeriod()
    message.value = null
  }

  function confirmEnd(): void {
    const quote = pendingEnd.value
    if (!quote) return
    const ok = send({ kind: 'endPeriod', confirmation: quote })
    if (!ok) pendingEnd.value = null
  }

  function cancelEnd(): void {
    pendingEnd.value = null
  }

  function restart(omitted: boolean): boolean {
    if (!session.restart()) {
      message.value = 'restartFailed'
      refresh()
      return false
    }
    legacy.value = 'none'
    variant = { omitsOrigin: omitted ? ['r2'] : [] }
    demoOmitted.value = omitted
    engine = createEngine(makeScenario(variant))
    pendingEnd.value = null
    message.value = null
    refresh()
    return true
  }

  return { view, status, legacy, message, pendingEnd, demoOmitted, persistent, send, askEnd, confirmEnd, cancelEnd, restart }
}

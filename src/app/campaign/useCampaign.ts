// SPDX-License-Identifier: MIT
// E5. The campaign session: its own save (D195), the player's own notebook, and the screen the player is on.
// Every game change goes through the engine's commands; this file decides nothing about the story.
import { computed, ref, shallowRef } from 'vue'
import {
  addNote,
  addRelation,
  buildNotebook,
  campaignKeys,
  decodeNotebook,
  editNote,
  editRelation,
  emptyNotebook,
  encodeNotebook,
  feedFor,
  recordScene,
  removeNote,
  removeRelation,
  type Campaign,
  type EntryRef,
  type FeedLine,
  type NotebookStore,
  type NotebookView,
  type RelationCategory,
} from '../../campaign'
import { createEngine, publicView, type CommandBody, type Engine, type PublicView, type RejectCode } from '../../engine'
import { acquireWriterLock, chooseStore } from '../../persistence/browser'
import { SaveSession, type SaveStatus } from '../../persistence/save'

export type Screen = 'menu' | 'prologue' | 'play' | 'ending'

export function useCampaign(campaign: Campaign) {
  const keys = campaignKeys(campaign.id)
  const { store, persistent } = chooseStore(keys.probe)
  const session = new SaveSession(store, { save: keys.save, quarantinePrefix: keys.quarantinePrefix, migrateLegacy: false })
  const loaded = session.load(() => campaign.scenario)
  if (!persistent) session.status = 'memory'

  // Small free flags of this campaign: whether its opening was seen and which orientations were dismissed (D210).
  // They are not game state: the log never reads them and losing them only shows a dismissed hint again.
  const flagKey = keys.save.replace(/save$/, 'flags')
  const readFlags = (): { prologue: boolean; hints: string[] } => {
    try {
      const f = JSON.parse(store.get(flagKey) ?? '{}') as { prologue?: unknown; hints?: unknown }
      return { prologue: f.prologue === true, hints: Array.isArray(f.hints) ? f.hints.filter((h): h is string => typeof h === 'string') : [] }
    } catch {
      return { prologue: false, hints: [] }
    }
  }
  const flags = readFlags()
  const prologueSeen = ref(flags.prologue)
  const hintsSeen = ref<string[]>(flags.hints)
  const writeFlags = (): void => {
    try {
      store.set(flagKey, JSON.stringify({ prologue: prologueSeen.value, hints: hintsSeen.value }))
    } catch {
      /* In memory only. */
    }
  }
  const replaying = ref(false)

  const variant = { omitsOrigin: [] as string[] }
  let engine: Engine = createEngine(campaign.scenario, loaded.kind === 'ok' ? loaded.batches : [])
  // A save exists when it loaded, or when it is held untouched because this build cannot read it.
  const hasSave = ref(loaded.kind === 'ok' && loaded.batches.length > 0)
  const unreadable = ref(loaded.kind === 'invalid' || loaded.kind === 'incompatible')

  // The player's own notebook lives apart from the game log.
  const nb = (() => {
    try {
      const raw = store.get(keys.notebook)
      const r = decodeNotebook(raw, campaign.id)
      if (r.kind === 'invalid' && raw !== null) {
        let n = 1
        while (store.get(`${keys.quarantinePrefix}notebook:${n}`) !== null) n += 1
        store.set(`${keys.quarantinePrefix}notebook:${n}`, raw)
      }
      return r.kind === 'ok' ? r.store : emptyNotebook(campaign.id)
    } catch {
      return emptyNotebook(campaign.id)
    }
  })()
  const notebookStore = shallowRef<NotebookStore>(nb)
  const notebookError = ref<string | null>(null)

  const view = shallowRef<PublicView>(publicView(engine.scenario, engine.state, engine.log))
  const status = ref<SaveStatus>(session.status)
  const message = ref<RejectCode | 'restartFailed' | null>(null)
  const pendingEnd = ref<{ atSeq: number; period: number; cost: number } | null>(null)
  const feed = ref<FeedLine[]>([])
  const screen = ref<Screen>('menu')
  const tick = ref(0)

  void acquireWriterLock(() => refresh(), keys.writerLock).then((ok) => {
    if (!ok) {
      session.setReadonly()
      refresh()
    }
  })

  const m = campaign.modules
  const has = (key: string): boolean => Object.values(campaign.texts).some((t) => key in (t ?? {}))

  function persistNotebook(next: NotebookStore): void {
    notebookStore.value = next
    if (session.status === 'readonly' || session.status === 'blocked') return
    try {
      store.set(keys.notebook, encodeNotebook(next))
    } catch {
      /* The notebook stays in memory; the game save reports the storage state. */
    }
  }

  /** D203, D218, D219. What the player legitimately saw or heard where they stand is recorded once, for free. */
  function noteScenes(): void {
    const st = engine.state
    const slots = m.schedule.encounters[st.period] ?? []
    let next = notebookStore.value
    slots.forEach((slot, i) => {
      if (slot.place !== st.place) return
      try {
        next = recordScene(next, m, st.period, st.place, i)
      } catch {
        /* Nothing perceivable there: nothing is recorded. */
      }
    })
    if (next !== notebookStore.value) persistNotebook(next)
  }

  function refresh(): void {
    view.value = publicView(engine.scenario, engine.state, engine.log)
    status.value = session.status
    tick.value += 1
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
    if (result.status === 'applied') {
      session.write(engine.scenario.id, variant, engine.log)
      hasSave.value = true
      feed.value = feedFor(result.batch, m.interactions, has)
      noteScenes()
    }
    refresh()
    return true
  }

  function askEnd(): void {
    pendingEnd.value = engine.quoteEndPeriod()
    message.value = null
  }
  function confirmEnd(): void {
    const q = pendingEnd.value
    if (q && !send({ kind: 'endPeriod', confirmation: q })) pendingEnd.value = null
  }
  function cancelEnd(): void {
    pendingEnd.value = null
  }

  function begin(): void {
    feed.value = []
    message.value = null
    pendingEnd.value = null
    noteScenes()
    refresh()
    screen.value = view.value.final ? 'ending' : 'play'
  }
  /** D212. Back to exactly what was persisted. Nothing advances, repeats or is charged while away. */
  function resume(): void {
    begin()
  }
  /** B10, D210. A new game opens with the official opening, once. Free, and it sends no command. */
  function start(): void {
    replaying.value = false
    if (campaign.modules.opening && !prologueSeen.value) screen.value = 'prologue'
    else begin()
  }
  /** The opening may be watched again from the menu. It only reads: it never touches the game. */
  function replayOpening(): void {
    replaying.value = true
    screen.value = 'prologue'
  }
  function finishPrologue(): void {
    if (replaying.value) {
      replaying.value = false
      screen.value = 'menu'
      return
    }
    prologueSeen.value = true
    writeFlags()
    begin()
  }
  function dismissHint(id: string): void {
    if (!hintsSeen.value.includes(id)) {
      hintsSeen.value = [...hintsSeen.value, id]
      writeFlags()
    }
  }

  /** D212. Replaces the campaign only after the player confirmed. The old save and notebook are kept aside first. */
  function restart(): boolean {
    if (!session.restart()) {
      message.value = 'restartFailed'
      refresh()
      return false
    }
    try {
      const old = store.get(keys.notebook)
      if (old !== null) {
        let n = 1
        while (store.get(`${keys.quarantinePrefix}notebook:${n}`) !== null) n += 1
        store.set(`${keys.quarantinePrefix}notebook:${n}`, old)
        store.remove(keys.notebook)
      }
    } catch {
      /* A notebook that cannot be kept aside stays where it is; the new one simply replaces it in memory. */
    }
    notebookStore.value = emptyNotebook(campaign.id)
    engine = createEngine(campaign.scenario)
    hasSave.value = false
    unreadable.value = false
    feed.value = []
    message.value = null
    pendingEnd.value = null
    prologueSeen.value = false
    hintsSeen.value = []
    writeFlags()
    refresh()
    start()
    return true
  }

  function showEnding(): void {
    screen.value = 'ending'
  }
  function backToMenu(): void {
    pendingEnd.value = null
    screen.value = 'menu'
  }

  // --- notebook writers: free, never touch the game log
  const nbView = computed<NotebookView>(() => {
    void tick.value
    return buildNotebook(campaign.scenario, engine.log, notebookStore.value, m.evidence.presentation ?? {})
  })
  function nbDo(fn: (s: NotebookStore, v: NotebookView) => NotebookStore): boolean {
    try {
      persistNotebook(fn(notebookStore.value, nbView.value))
      notebookError.value = null
      return true
    } catch (e) {
      notebookError.value = e instanceof Error ? e.message.replace('notebook: ', '') : 'UNKNOWN_ITEM'
      return false
    }
  }
  const notebook = {
    add: (kind: 'note' | 'hypothesis', text: string, about: EntryRef[]) => nbDo((s, v) => addNote(s, v, kind, text, about)),
    edit: (id: string, text: string) => nbDo((s, v) => editNote(s, v, id, text)),
    remove: (id: string) => nbDo((s) => removeNote(s, id)),
    relate: (a: EntryRef, b: EntryRef, c: RelationCategory) => nbDo((s, v) => addRelation(s, v, a, b, c)),
    recategorize: (id: string, c: RelationCategory) => nbDo((s) => editRelation(s, id, c)),
    unrelate: (id: string) => nbDo((s) => removeRelation(s, id)),
  }

  return {
    campaign,
    get engine() {
      return engine
    },
    view,
    status,
    message,
    pendingEnd,
    feed,
    screen,
    persistent,
    hasSave,
    unreadable,
    nbView,
    notebookError,
    send,
    askEnd,
    confirmEnd,
    cancelEnd,
    start,
    replayOpening,
    finishPrologue,
    prologueSeen,
    hintsSeen,
    dismissHint,
    resume,
    restart,
    showEnding,
    backToMenu,
    notebook,
    tick,
  }
}
export type CampaignSession = ReturnType<typeof useCampaign>

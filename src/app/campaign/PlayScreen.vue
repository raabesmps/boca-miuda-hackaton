<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { availability, dayPart, figureLines, greetingKey, encounterMarkers, heardKeys, offeredCorrections, offeredRumors, presenceAt } from '../../campaign'
import type { CommandBody } from '../../engine'
import type { CampaignSession } from './useCampaign'
import { useTx } from './texts'

const props = defineProps<{ s: CampaignSession }>()
const { t } = useI18n()
const { tx } = useTx(props.s.campaign)
const m = props.s.campaign.modules
const view = props.s.view

const day = computed(() => Math.floor(view.value.period / 3))
const part = computed(() => dayPart(view.value.period))
const cost = (n: number) => t('camp.cost', { n }, n)
const canAct = computed(() => view.value.budget > 0 && !view.value.closed)

const chosen = ref('')
const evidenceId = computed({
  get: () => (view.value.evidence.includes(chosen.value) ? chosen.value : (view.value.evidence[0] ?? '')),
  set: (v: string) => (chosen.value = v),
})

const presence = computed(() => presenceAt(m, view.value.period, view.value.place))
const residentsHere = computed(() => view.value.here)

/** D202. The questions on offer: each carries its own text, or a neutral label when the package gave none. */
const asks = computed(() => {
  void props.s.tick.value
  return view.value.actions.asks.map((a) => {
    const rule = props.s.campaign.scenario.asks.find((x) => x.target === a.target && x.topic === a.topic)
    const qKey = rule?.answerKey.endsWith('.answer') ? rule.answerKey.slice(0, -'.answer'.length) + '.question' : undefined
    const restricted = availability(m, { period: view.value.period, place: view.value.place, kind: 'ask', resident: a.target })
    return { ...a, label: tx(qKey) || t('camp.askGeneric'), blocked: restricted.available ? '' : tx(restricted.reasonKey) }
  })
})
const corrections = computed(() => {
  void props.s.tick.value
  return residentsHere.value.flatMap((r) =>
    offeredCorrections(props.s.campaign.scenario, props.s.engine.state, m.interactions.retractions, r).map((c) => ({ ...c, label: tx(c.label) || tx(c.statement) })),
  )
})

// D265. Only what the player has legitimately heard or seen counts as known.
const heard = computed(() => {
  void props.s.tick.value
  return heardKeys(props.s.engine.log, props.s.nbView.value.scenes)
})
// D265. The public marker of a private encounter: the period and the place, nothing else.
const markers = computed(() => {
  void props.s.tick.value
  return encounterMarkers(props.s.engine.log)
})
const rumors = computed(() => {
  void props.s.tick.value
  return residentsHere.value.flatMap((r) => offeredRumors(props.s.campaign.scenario, props.s.engine.state, m.interactions.rumorOffers, r, heard.value))
})

// D244, D249. One free remark at a time, closed by the player. Nothing here is sent to the engine.
const open = ref<{ who: string; lines: string[] } | null>(null)
const bubble = ref<HTMLElement | null>(null)
async function say(who: string, lines: string[]): Promise<void> {
  open.value = { who, lines: lines.filter(Boolean) }
  await nextTick()
  bubble.value?.focus()
}
function greet(r: string): void {
  void say(tx(`resident.${r}`), [tx(greetingKey(m.interactions.greetings, r, view.value.period))])
}
function figure(id: string): void {
  void say(tx(`resident.${id}`), figureLines(m, id, view.value.period).map(tx))
}
const figureActions = (id: string) => Object.entries(m.ambient?.figures.find((f) => f.id === id)?.actions ?? {})
function gesture(id: string, name: string, key: string): void {
  void say(tx(`resident.${id}`), [tx(key)])
  void name
}

// D210. One short orientation at a time, on the first moment it matters. It is dismissible, free, and always
// readable again under "How to play". It says how things work and never where to look.
const relevantHints = computed(() => {
  void props.s.tick.value
  const v = view.value
  const list = ['1', '2']
  if (v.budget < 2 || v.period > 0) list.push('3')
  if (residentsHere.value.length > 0) list.push('4')
  if (props.s.feed.value.some((l) => l.kind === 'refused' || l.kind === 'said')) list.push('5')
  if (props.s.nbView.value.answers.length > 0 || v.evidence.length > 1) list.push('6')
  return list
})
const hint = computed(() => relevantHints.value.find((h) => !props.s.hintsSeen.value.includes(h)))

const heading = ref<HTMLElement | null>(null)
async function act(e: MouseEvent, body: CommandBody): Promise<void> {
  if (e.detail > 1) return
  open.value = null
  props.s.send(body)
  await nextTick()
  const a = document.activeElement as HTMLButtonElement | null
  if (!a || a === document.body || a.disabled) heading.value?.focus()
}
const confirmBtn = ref<HTMLButtonElement | null>(null)
watch(props.s.pendingEnd, async (q) => {
  if (q) {
    await nextTick()
    confirmBtn.value?.focus()
  }
})
const rejectText = computed(() => (props.s.message.value ? (props.s.message.value === 'restartFailed' ? t('camp.restartFailed') : t(`reject.${props.s.message.value}`)) : ''))
const viewedScenes = computed(() => props.s.nbView.value.scenes.filter((x) => x.period === view.value.period && x.place === view.value.place))
const sceneText = (id: string) => {
  const sc = props.s.nbView.value.scenes.find((x) => x.id === id)!
  const lines = (sc.lines ?? []).map((l) => (l.speaker !== undefined && sc.identified ? `${tx(`resident.${l.speaker}`)}: ${tx(l.key)}` : tx(l.key)))
  return { who: sc.identified && sc.participants ? sc.participants.map((p) => tx(`resident.${p}`)).join(' · ') : '', lines: lines.filter(Boolean), seen: sc.seen, heard: sc.heard }
}
</script>

<template>
  <aside v-if="hint" class="hint" role="note" :aria-label="t('camp.hintLabel')" data-testid="hint">
    <p>{{ t(`camp.hint.${hint}`) }}</p>
    <button type="button" @click="s.dismissHint(hint)">{{ t('camp.gotIt') }}</button>
  </aside>

  <section aria-labelledby="h-now">
    <h2 id="h-now" ref="heading" tabindex="-1">{{ t(`camp.day.${day}`) }} · {{ t(`camp.part.${part}`) }}</h2>
    <p data-testid="status">
      <span class="cost">{{ t('camp.budget') }}: {{ view.budget }}</span> · {{ t('camp.place') }}: {{ tx(`place.${view.place}`) }}
    </p>
  </section>

  <section aria-labelledby="h-go">
    <h2 id="h-go">{{ t('camp.travel') }}</h2>
    <div class="row">
      <button v-for="p in view.actions.places" :key="p" type="button" :aria-current="p === view.place" :disabled="view.closed === true" @click="act($event, { kind: 'travel', place: p })">
        {{ tx(`place.${p}`) }} · {{ t('camp.free') }}
      </button>
    </div>
  </section>

  <section v-if="markers.length" aria-labelledby="h-markers" data-testid="markers">
    <h2 id="h-markers">{{ t('camp.markersTitle') }}</h2>
    <ul>
      <li v-for="(k, i) in markers" :key="i">{{ t('camp.marker', { place: tx(`place.${k.place}`), period: `${t(`camp.day.${Math.floor(k.period / 3)}`)}, ${t(`camp.part.${k.period % 3}`)}` }) }}</li>
    </ul>
  </section>

  <section aria-labelledby="h-here">
    <h2 id="h-here">{{ t('camp.here') }}</h2>
    <p v-if="!residentsHere.length && !presence.ambient.length" class="muted">{{ t('camp.nobody') }}</p>
    <ul class="people">
      <li v-for="r in residentsHere" :key="r">
        <strong>{{ tx(`resident.${r}`) }}</strong>
        <div class="row">
          <button type="button" @click="greet(r)">{{ t('camp.greet') }} · {{ t('camp.free') }}<span class="sr-only"> — {{ tx(`resident.${r}`) }}</span></button>
          <template v-for="a in asks.filter((x) => x.target === r)" :key="a.topic">
            <button type="button" :disabled="!canAct || !!a.blocked" @click="act($event, { kind: 'ask', target: a.target, topic: a.topic })">
              {{ a.label }} · {{ cost(1) }}<span class="sr-only"> — {{ tx(`resident.${r}`) }}</span>
            </button>
            <span v-if="a.blocked" class="muted">{{ a.blocked }}</span>
          </template>
          <button type="button" :disabled="!canAct || !evidenceId" @click="act($event, { kind: 'present', target: r, evidence: evidenceId })">
            {{ t('camp.present', { evidence: tx(`evidence.${evidenceId}`) }) }} · {{ cost(1) }}<span class="sr-only"> — {{ tx(`resident.${r}`) }}</span>
          </button>
          <button v-if="view.actions.helpFrom.includes(r)" type="button" :disabled="!canAct || !evidenceId" @click="act($event, { kind: 'requestHelp', target: r, evidence: evidenceId })">
            {{ t('camp.help', { evidence: tx(`evidence.${evidenceId}`) }) }} · {{ cost(1) }}<span class="sr-only"> — {{ tx(`resident.${r}`) }}</span>
          </button>
          <button v-for="c in corrections.filter((x) => x.target === r)" :key="c.id" type="button" :disabled="!canAct" @click="act($event, { kind: 'correct', target: c.target, evidence: c.evidence })">
            {{ c.label }} · {{ cost(1) }}<span class="sr-only"> — {{ tx(`resident.${r}`) }}</span>
          </button>
          <div v-for="o in rumors.filter((x) => x.target === r)" :key="o.rumor" class="rumor-offer" data-testid="rumor-offer">
            <button type="button" :disabled="!canAct" @click="act($event, { kind: 'plantRumor', target: o.target, rumor: o.rumor })">
              {{ t('camp.rumorTell', { who: tx(`resident.${r}`), what: tx(o.statement) }) }} · {{ cost(1) }}
            </button>
          </div>
        </div>
      </li>
      <li v-for="f in presence.ambient" :key="f">
        <strong>{{ tx(`resident.${f}`) }}</strong>
        <div class="row">
          <button v-if="figureActions(f).length === 0" type="button" @click="figure(f)">{{ t('camp.talk') }} · {{ t('camp.free') }}<span class="sr-only"> — {{ tx(`resident.${f}`) }}</span></button>
          <button v-for="[name, key] in figureActions(f)" :key="name" type="button" @click="gesture(f, name, key)">
            {{ tx(`ambient.label.${name}`) }} · {{ t('camp.free') }}<span class="sr-only"> — {{ tx(`resident.${f}`) }}</span>
          </button>
        </div>
      </li>
    </ul>
    <div v-if="open" ref="bubble" class="bubble" tabindex="-1" role="region" :aria-label="open.who" data-testid="open-line">
      <strong>{{ open.who }}</strong>
      <p v-for="(l, i) in open.lines" :key="i">{{ l }}</p>
      <button type="button" @click="open = null">{{ t('camp.close') }}</button>
    </div>
  </section>

  <section v-if="viewedScenes.length" aria-labelledby="h-seen">
    <h2 id="h-seen">{{ t('camp.witnessed') }}</h2>
    <div v-for="sc in viewedScenes" :key="sc.id" class="bubble">
      <p class="muted">{{ sc.seen && sc.heard ? t('camp.seenHeard') : sc.seen ? t('camp.seenOnly') : t('camp.heardOnly') }}</p>
      <p v-if="sceneText(sc.id).who"><strong>{{ sceneText(sc.id).who }}</strong></p>
      <p v-for="(l, i) in sceneText(sc.id).lines" :key="i">{{ l }}</p>
    </div>
  </section>

  <section aria-labelledby="h-objects">
    <h2 id="h-objects">{{ t('camp.objects') }}</h2>
    <div class="row">
      <label for="ev">{{ t('camp.evidenceLabel') }}</label>
      <select id="ev" v-model="evidenceId" :disabled="!view.evidence.length">
        <option v-if="!view.evidence.length" value="">{{ t('camp.noEvidence') }}</option>
        <option v-for="e in view.evidence" :key="e" :value="e">{{ tx(`evidence.${e}`) }}</option>
      </select>
    </div>
    <div class="row" style="margin-top: 0.5rem">
      <button v-for="o in view.actions.objects" :key="o" type="button" :disabled="!canAct" @click="act($event, { kind: 'examine', object: o })">
        {{ tx(`object.${o}`) }} · {{ cost(1) }}
      </button>
      <span v-if="!view.actions.objects.length" class="muted">{{ t('camp.nothingToExamine') }}</span>
    </div>
  </section>

  <section v-if="s.feed.value.length" aria-labelledby="h-feed" aria-live="polite">
    <h2 id="h-feed">{{ t('camp.justNow') }}</h2>
    <template v-for="(l, i) in s.feed.value" :key="i">
      <div v-if="l.kind === 'said'" class="bubble">
        <p v-if="l.questionKey" class="muted">{{ tx(l.questionKey) }}</p>
        <p><strong>{{ tx(`resident.${l.who}`) }}:</strong> {{ tx(l.answerKey) }}</p>
      </div>
      <div v-else-if="l.kind === 'help'" class="bubble">
        <p v-if="l.answerKey"><strong>{{ tx(`resident.${l.who}`) }}:</strong> {{ tx(l.answerKey) }}</p>
        <p v-else>{{ t('camp.helpGranted', { who: tx(`resident.${l.who}`) }) }}</p>
      </div>
      <div v-else-if="l.kind === 'refused'" class="bubble">
        <p v-if="l.textKey"><strong>{{ tx(`resident.${l.who}`) }}:</strong> {{ tx(l.textKey) }}</p>
        <p v-else>{{ t('camp.refused', { who: tx(`resident.${l.who}`) }) }}</p>
      </div>
      <div v-else-if="l.kind === 'corrected'" class="bubble">
        <p class="muted">{{ tx(l.statementKey) }}</p>
        <p><strong>{{ tx(`resident.${l.who}`) }}:</strong> {{ tx(l.answerKey) }}</p>
      </div>
      <div v-else-if="l.kind === 'planted'" class="bubble">
        <p v-if="l.statementKey" class="muted">{{ tx(l.statementKey) }}</p>
        <p>{{ t('camp.rumorTold', { who: tx(`resident.${l.who}`) }) }}</p>
      </div>
      <p v-else-if="l.kind === 'evidence'">{{ t('camp.gotEvidence', { evidence: tx(`evidence.${l.evidence}`) }) }}</p>
      <p v-else-if="l.kind === 'proven'">{{ t('camp.proven', { who: tx(`resident.${l.who}`) }) }}</p>
      <p v-else-if="l.kind === 'period'" class="muted">{{ t('camp.periodOpened', { day: t(`camp.day.${Math.floor(l.period / 3)}`), part: t(`camp.part.${l.period % 3}`) }) }}</p>
    </template>
  </section>

  <section aria-labelledby="h-time">
    <h2 id="h-time">{{ t('camp.time') }}</h2>
    <p v-if="rejectText" class="banner" role="alert">{{ rejectText }}</p>
    <button type="button" :disabled="!view.canEndPeriod" @click="s.askEnd()">{{ t('camp.endPeriod') }} · {{ cost(view.endPeriodCost) }}</button>
    <div v-if="s.pendingEnd.value" class="confirm" role="alertdialog" aria-modal="false" :aria-label="t('camp.endPeriod')">
      <p>{{ t('camp.endCost', { n: s.pendingEnd.value.cost }) }}</p>
      <div class="row">
        <button ref="confirmBtn" type="button" class="primary" @click="s.confirmEnd()">{{ t('camp.confirm') }}</button>
        <button type="button" @click="s.cancelEnd()">{{ t('camp.cancel') }}</button>
      </div>
    </div>
  </section>
</template>

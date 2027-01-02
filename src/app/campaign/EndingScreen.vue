<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { buildAutopsy, confirmationFor, epiloguesFor, pronouncementBlocks, type AutopsyItem } from '../../campaign'
import type { CampaignSession } from './useCampaign'
import { useTx } from './texts'

const props = defineProps<{ s: CampaignSession }>()
const { t } = useI18n()
const { tx } = useTx(props.s.campaign)
const f = props.s.campaign.modules.finale!

// D259-D263. Read only. Reaching this again after a reload repeats nothing: it only reads the recorded decision.
type Step = 'central' | 'people' | 'closing' | 'credits' | 'post' | 'done'
const order: Step[] = ['central', 'people', 'closing', 'credits', 'post', 'done']
const step = ref<Step>('central')
const head = ref<HTMLElement | null>(null)
const set = computed(() => {
  void props.s.tick.value
  return epiloguesFor(f, props.s.engine.state)
})
const final = computed(() => props.s.view.value.final)
async function to(next: Step): Promise<void> {
  step.value = next
  await nextTick()
  head.value?.focus()
}
const next = () => to(order[Math.min(order.indexOf(step.value) + 1, order.length - 1)]!)

const showAutopsy = ref(false)
const autopsy = computed(() => {
  void props.s.tick.value
  return buildAutopsy(f, props.s.engine.log, props.s.engine.state, { startPlace: props.s.campaign.scenario.startPlace, initialEvidence: props.s.campaign.scenario.initialEvidence })
})
const name = (r?: string[]) => (r ?? []).map((x) => tx(`resident.${x}`)).join(' → ')
function line(i: AutopsyItem): string {
  const text = body(i)
  return i.period === undefined ? text : `${t(`camp.day.${Math.floor(i.period / 3)}`)}, ${t(`camp.part.${i.period % 3}`)}: ${text}`
}
/** BUG-E5-006. The pronouncement or the suspension that was really confirmed, as the player read it. */
function confirmedText(i: AutopsyItem): string[] {
  const fin = props.s.engine.state.final
  if (!fin) return []
  if (i.kind === 'announce' && fin.kind === 'announce') return pronouncementBlocks(f, fin).map(tx).filter(Boolean)
  if (i.kind === 'suspend') return confirmationFor(f, 'suspend').lines.map(tx).filter(Boolean)
  return []
}
/** BUG-E5-005. What a perceived gathering was, from what the player's own notebook recorded of it. */
function sceneLine(i: AutopsyItem): string {
  const d = i.detail ?? {}
  const how = t(d['seen'] && d['heard'] ? 'camp.seenHeard' : d['seen'] ? 'camp.seenOnly' : 'camp.heardOnly')
  const rec = props.s.nbView.value.scenes.find((s) => s.id === d['id'])
  if (!rec) return how
  const quote = (rec.lines ?? []).map((l) => tx(l.key)).find(Boolean) ?? ''
  const short = quote.length > 60 ? `${quote.slice(0, 60).trimEnd()}…` : quote
  const who = rec.identified && rec.participants ? rec.participants.map((p) => tx(`resident.${p}`)).join(' · ') : ''
  const detail = [who, short ? `“${short}”` : ''].filter(Boolean).join(' · ')
  return `${tx(`place.${rec.place}`)}${detail ? ` (${detail})` : ''} — ${how}`
}
function actionLine(i: AutopsyItem, who: string, place: string): string {
  const d = i.detail ?? {}
  const ev = (id: unknown) => tx(`evidence.${id}`)
  const q = (key: unknown) => tx(String(key).replace(/\.answer$/, '.question'))
  switch (d['act']) {
    case 'ask':
      return q(d['answerKey']) ? t('camp.autopsy.act.ask', { who, place, what: q(d['answerKey']) }) : t('camp.autopsy.act.askBare', { who, place })
    case 'examine':
      return t('camp.autopsy.act.examine', { object: tx(`object.${d['object']}`), evidence: ev(d['evidence']), place })
    case 'present':
      return t('camp.autopsy.act.present', { who, evidence: ev(d['evidence']), place })
    case 'help':
      return t(d['granted'] ? 'camp.autopsy.act.helpOk' : 'camp.autopsy.act.helpNo', { who, place })
    case 'correct':
      return t('camp.autopsy.act.correct', { who, place })
    case 'rumor': {
      const said = tx(props.s.campaign.modules.interactions.rumorOffers?.[String(d['rumor'])]?.statement)
      return said ? t('camp.autopsy.act.rumor', { who, place, what: said }) : t('camp.autopsy.act.rumorBare', { who, place })
    }
    default:
      return t('camp.autopsy.action', { period: i.period ?? 0 })
  }
}
function body(i: AutopsyItem): string {
  const d = i.detail ?? {}
  const who = name(i.who)
  const place = i.place ? tx(`place.${i.place}`) : ''
  switch (i.kind) {
    case 'action':
      return actionLine(i, who, place)
    case 'origin':
      return t('camp.autopsy.origin', { who })
    case 'planted':
      return t('camp.autopsy.planted', { who })
    case 'passed-on':
      return t(d['originOmitted'] ? 'camp.autopsy.passedOmitted' : d['claimedOriginKnown'] ? 'camp.autopsy.passedKnown' : 'camp.autopsy.passedNone', { who, place })
    case 'trust':
      return t('camp.autopsy.trust', { who, delta: Number(d['delta']) > 0 ? `+${d['delta']}` : String(d['delta']) })
    case 'blocked':
      return t('camp.autopsy.blocked', { who })
    case 'block-cleared':
      return t('camp.autopsy.blockCleared', { who })
    case 'help-refused':
      return t('camp.autopsy.helpRefused', { who })
    case 'correction':
      return t('camp.autopsy.correction', { who })
    case 'lie-disproved':
      return t('camp.autopsy.lie', { who })
    case 'evidence':
      return tx(`evidence.${d['id']}`)
    case 'confirmation':
      return t('camp.autopsy.confirmation', { who })
    case 'scene':
      return sceneLine(i)
    case 'reason':
      return d['type'] === 'evidence' ? t('camp.autopsy.reason.evidence', { evidence: tx(`evidence.${d['id']}`) }) : d['type'] === 'confirmation' ? t('camp.autopsy.reason.confirmation', { who: who || '—' }) : t('camp.autopsy.reason.choice')
    case 'announce':
    case 'suspend':
      return `${tx(`ending.${d['ending']}`)}`
    default:
      return ''
  }
}
const sectionKeys = computed(() => autopsy.value?.sections ?? [])
</script>

<template>
  <section v-if="set && final" aria-labelledby="h-end" data-testid="ending">
    <h2 id="h-end" ref="head" tabindex="-1">
      <template v-if="step === 'central'">{{ tx(`ending.${final.ending}`) }}</template>
      <template v-else-if="step === 'people'">{{ t('camp.epilogues') }}</template>
      <template v-else-if="step === 'closing'">{{ tx(f.epilogues.closing.title) }}</template>
      <template v-else-if="step === 'credits'">{{ t('camp.credits') }}</template>
      <template v-else-if="step === 'post'">{{ t('camp.postCredits') }}</template>
      <template v-else>{{ t('camp.theEnd') }}</template>
    </h2>

    <div v-if="step === 'central'" class="story" data-testid="central"><p v-for="(p, i) in tx(set.central).split('\n')" :key="i">{{ p }}</p></div>
    <div v-else-if="step === 'people'" class="story">
      <article v-for="e in set.individual" :key="e.person" data-testid="individual">
        <h3>{{ tx(e.title) }}</h3>
        <p v-for="(p, i) in tx(e.key).split('\n')" :key="i">{{ p }}</p>
      </article>
    </div>
    <div v-else-if="step === 'closing'" class="story"><p v-for="(p, i) in tx(set.closing.key).split('\n')" :key="i">{{ p }}</p></div>
    <div v-else-if="step === 'credits'" class="story"><p v-for="(p, i) in tx(set.credits).split('\n')" :key="i">{{ p }}</p></div>
    <div v-else-if="step === 'post'" class="story" data-testid="post"><p v-for="(p, i) in tx(set.postCredits).split('\n')" :key="i">{{ p }}</p></div>

    <div v-if="step !== 'done'" class="row" style="margin-top: 1rem">
      <button type="button" class="primary" @click="next()">{{ t('camp.continue') }}</button>
      <button v-if="step === 'credits'" type="button" @click="to('post')">{{ t('camp.skipCredits') }}</button>
    </div>
    <div v-else>
      <div class="row">
        <button type="button" :aria-expanded="showAutopsy" @click="showAutopsy = !showAutopsy">{{ showAutopsy ? t('camp.hideAutopsy') : t('camp.showAutopsy') }}</button>
        <button type="button" @click="to('central')">{{ t('camp.rereadEpilogues') }}</button>
        <button type="button" @click="s.backToMenu()">{{ t('camp.toMenu') }}</button>
      </div>
      <div v-if="showAutopsy && autopsy" class="story" data-testid="autopsy">
        <h3>{{ tx(autopsy.title) }}</h3>
        <p>{{ tx(autopsy.intro) }}</p>
        <div v-for="(sec, i) in sectionKeys" :key="i">
          <h4>{{ tx(sec.title) }}</h4>
          <ul v-if="sec.items.length">
            <li v-for="(it, j) in sec.items" :key="j">
              {{ line(it) }}
              <template v-if="confirmedText(it).length"><span class="sr-only">: </span><span v-for="(p, k) in confirmedText(it)" :key="k" class="line" style="display: block">{{ p }}</span></template>
            </li>
          </ul>
          <p v-else class="muted">{{ t('camp.nothingYet') }}</p>
        </div>
      </div>
    </div>
  </section>
</template>

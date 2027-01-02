<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { CommandBody, PublicEntry } from '../engine'
import { LOCALES, setLocale, type Locale } from './i18n'
import { useGame } from './useGame'

// Development and technical builds only (D191). In the normal build this is `null` and the module is gone.
const InspectorPanel = __INSPECTOR__ ? defineAsyncComponent(() => import('../inspector/InspectorPanel.vue')) : null

const { t, locale } = useI18n()
const game = useGame()
const { view, status, legacy, message, pendingEnd, demoOmitted } = game

const chosen = ref<string>('')
const evidenceId = computed({
  get: () => (view.value.evidence.includes(chosen.value) ? chosen.value : (view.value.evidence[0] ?? '')),
  set: (value: string) => (chosen.value = value),
})
const demoPick = ref(demoOmitted.value)
const confirmButton = ref<HTMLButtonElement | null>(null)

const cost = (n: number) => t('ui.cost', { n }, n)
const resident = (id: string) => t(`resident.${id}`)
const place = (id: string) => t(`place.${id}`)
const period = (n: number) => t(`period.${n}`)

function line(e: PublicEntry): string {
  switch (e.kind) {
    case 'travel':
      return t('log.travel', { place: place(e.place) })
    case 'answer':
      return t('log.answer', { target: resident(e.target), topic: t(`topic.${e.topic}`) })
    case 'evidence':
      return t('log.evidence', { evidence: t(`evidence.${e.evidence}`) })
    case 'proven':
      return t('log.proven', { target: resident(e.target), fact: t(`fact.${e.fact}`) })
    case 'planted':
      return t('log.planted', { target: resident(e.target) })
    case 'helpGranted':
      return t('log.helpGranted', { target: resident(e.target) })
    case 'helpRefused':
      return t(e.reason === 'trust' ? 'log.helpRefusedTrust' : 'log.helpRefusedAttributed', { target: resident(e.target) })
    case 'correctionAccepted':
      return t('log.correctionAccepted', { target: resident(e.target) })
    case 'encounterMarked':
      return t('log.encounterMarked', { place: place(e.place), period: period(e.period) })
    case 'periodOpened':
      return t('log.periodOpened', { period: period(e.period) })
  }
}

const rejectText = computed(() => {
  if (!message.value) return ''
  return message.value === 'restartFailed' ? t('ui.restartFailed') : t(`reject.${message.value}`)
})

watch(pendingEnd, async (q) => {
  if (q) {
    await nextTick()
    confirmButton.value?.focus()
  }
})

function restart(): void {
  if (window.confirm(t('ui.restartConfirm'))) game.restart(demoPick.value)
}

const canAct = computed(() => view.value.budget > 0 && !view.value.demoComplete)

const actionsHeading = ref<HTMLElement | null>(null)

/** Ignores the second half of a double click, and keeps keyboard focus when a button goes away. */
async function act(event: MouseEvent, body: CommandBody): Promise<void> {
  if (event.detail > 1) return
  game.send(body)
  await nextTick()
  const active = document.activeElement as HTMLButtonElement | null
  if (!active || active === document.body || active.disabled) actionsHeading.value?.focus()
}
</script>

<template>
  <main>
    <header>
      <h1>{{ t('app.title') }}</h1>
      <p class="sub">{{ t('app.subtitle') }}</p>
      <div class="row" role="group" :aria-label="t('lang.label')">
        <button
          v-for="l in LOCALES"
          :key="l"
          type="button"
          :aria-pressed="locale === l"
          :class="{ primary: locale === l }"
          @click="setLocale(l as Locale)"
        >
          {{ t(`lang.${l}`) }}
        </button>
      </div>
    </header>

    <div v-if="status !== 'saved'" class="banner" role="alert">
      <strong>{{ t(`save.${status}`) }}</strong>
      <div class="muted">{{ t('save.limits') }}</div>
    </div>
    <p v-else class="muted" role="status">{{ t('save.saved') }}</p>
    <p v-if="legacy !== 'none'" class="muted" role="status">{{ t(`save.legacy.${legacy}`) }}</p>

    <section aria-labelledby="h-status">
      <h2 id="h-status">{{ period(view.period) }}</h2>
      <p>
        <span class="cost">{{ t('status.budget') }}: {{ view.budget }}</span> ·
        {{ t('status.place') }}: {{ place(view.place) }} ·
        {{ t('status.here') }}:
        {{ view.here.length ? view.here.map(resident).join(', ') : t('status.nobody') }}
      </p>
    </section>

    <section aria-labelledby="h-travel">
      <h2 id="h-travel">{{ t('ui.travelTitle') }}</h2>
      <div class="row">
        <button
          v-for="p in view.actions.places"
          :key="p"
          type="button"
          :aria-current="p === view.place"
          @click="act($event, { kind: 'travel', place: p })"
        >
          {{ place(p) }} · {{ t('ui.free') }}
        </button>
      </div>
    </section>

    <section aria-labelledby="h-act">
      <h2 id="h-act" ref="actionsHeading" tabindex="-1">{{ t('ui.actionsTitle') }}</h2>
      <div class="row">
        <label for="ev">{{ t('ui.evidenceLabel') }}</label>
        <select id="ev" v-model="evidenceId" :disabled="!view.evidence.length">
          <option v-if="!view.evidence.length" value="">{{ t('ui.noEvidence') }}</option>
          <option v-for="e in view.evidence" :key="e" :value="e">{{ t(`evidence.${e}`) }}</option>
        </select>
      </div>
      <div class="row" style="margin-top: 0.5rem">
        <button
          v-for="a in view.actions.asks"
          :key="a.target + a.topic"
          type="button"
          :disabled="!canAct"
          @click="act($event, { kind: 'ask', target: a.target, topic: a.topic })"
        >
          {{ t('ui.ask', { target: resident(a.target), topic: t(`topic.${a.topic}`) }) }} · {{ cost(1) }}
        </button>
        <button
          v-for="o in view.actions.objects"
          :key="o"
          type="button"
          :disabled="!canAct"
          @click="act($event, { kind: 'examine', object: o })"
        >
          {{ t(`object.${o}`) }} · {{ cost(1) }}
        </button>
        <template v-for="r in view.here" :key="r">
          <button type="button" :disabled="!canAct || !evidenceId" @click="act($event, { kind: 'present', target: r, evidence: evidenceId })">
            {{ t('ui.present', { target: resident(r) }) }} · {{ cost(1) }}
          </button>
          <button type="button" :disabled="!canAct || !evidenceId" @click="act($event, { kind: 'correct', target: r, evidence: evidenceId })">
            {{ t('ui.correct', { target: resident(r) }) }} · {{ cost(1) }}
          </button>
        </template>
        <button
          v-for="r in view.actions.helpFrom"
          :key="'h' + r"
          type="button"
          :disabled="!canAct || !evidenceId"
          @click="act($event, { kind: 'requestHelp', target: r, evidence: evidenceId })"
        >
          {{ t('ui.help', { target: resident(r) }) }} · {{ cost(1) }}
        </button>
      </div>
      <p v-if="view.demoComplete" class="banner" role="status">{{ t('ui.demoComplete') }}</p>
      <p v-if="rejectText" class="banner" role="alert">{{ rejectText }}</p>

      <div class="row" style="margin-top: 0.8rem">
        <button type="button" :disabled="!view.canEndPeriod || view.demoComplete" @click="game.askEnd()">
          {{ t('ui.endPeriod') }} · {{ cost(view.endPeriodCost) }}
        </button>
      </div>
      <div v-if="pendingEnd" class="confirm" role="alertdialog" aria-modal="false" :aria-label="t('ui.endPeriod')">
        <p>{{ t('ui.endCost', { n: pendingEnd.cost }) }}</p>
        <div class="row">
          <button ref="confirmButton" type="button" class="primary" @click="game.confirmEnd()">{{ t('ui.confirm') }}</button>
          <button type="button" @click="game.cancelEnd()">{{ t('ui.cancel') }}</button>
        </div>
      </div>
    </section>

    <section aria-labelledby="h-book">
      <h2 id="h-book">{{ t('ui.notebook') }}</h2>
      <h3>{{ t('ui.heard') }}</h3>
      <ul v-if="view.heard.length">
        <li v-for="(h, i) in view.heard" :key="i">{{ t('ui.heardFrom', { source: resident(h.source), answer: t(h.answerKey) }) }}</li>
      </ul>
      <p v-else class="muted">{{ t('ui.none') }}</p>
      <h3>{{ t('ui.verified') }}</h3>
      <ul v-if="view.verified.length">
        <li v-for="f in view.verified" :key="f">{{ t(`fact.${f}`) }}</li>
      </ul>
      <p v-else class="muted">{{ t('ui.none') }}</p>
    </section>

    <section aria-labelledby="h-log">
      <h2 id="h-log">{{ t('ui.log') }}</h2>
      <ol aria-live="polite">
        <li v-for="(e, i) in view.log" :key="i">{{ line(e) }}</li>
      </ol>
    </section>

    <section aria-labelledby="h-demo">
      <h2 id="h-demo">{{ t('ui.demo') }}</h2>
      <div class="row">
        <label><input v-model="demoPick" type="radio" :value="false" /> {{ t('ui.demoDefault') }}</label>
        <label><input v-model="demoPick" type="radio" :value="true" /> {{ t('ui.demoOmitted') }}</label>
        <button type="button" :disabled="status === 'readonly' || status === 'conflict'" @click="restart()">{{ t('ui.restart') }}</button>
      </div>
    </section>
  </main>
  <component :is="InspectorPanel" v-if="InspectorPanel" />
</template>

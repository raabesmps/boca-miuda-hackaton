<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { CampaignSession } from './useCampaign'
import { useTx } from './texts'

// B10, D210. The official opening in a functional form: the six moments in order, the recorder gesture, the captions
// of every narrative sound and the title only after the last one. It is free, it has no timers (so it holds under
// reduced motion and at any reading speed) and it sends no command: the recorded message is the E1 the game already
// holds from the start, read from its own text, never held twice.
const props = defineProps<{ s: CampaignSession }>()
const { t } = useI18n()
const { tx } = useTx(props.s.campaign)
const o = props.s.campaign.modules.opening!
const replay = computed(() => props.s.prologueSeen.value)

// 0 = lead, 1..3 = moments 1-3, 4 = the gesture (moment 4), 5 = after the gesture, 6 = moment 5, 7 = title.
const step = ref(0)
const pressed = ref(false)
const last = ref<HTMLElement | null>(null)
async function more(): Promise<void> {
  step.value += 1
  await nextTick()
  last.value?.focus()
}
async function press(): Promise<void> {
  pressed.value = true
  step.value = 5
  await nextTick()
  last.value?.focus()
}
const showing = (n: number) => step.value >= n
// D265. After the opening, or after skipping it, and before free exploration.
const oriented = ref(false)
const orient = o.orientation
async function toOrientation(): Promise<void> {
  if (!orient) return props.s.finishPrologue()
  oriented.value = true
  await nextTick()
  last.value?.focus()
}
</script>

<template>
  <section v-if="oriented && orient" aria-labelledby="h-orient" data-testid="orientation" class="opening">
    <p class="muted">{{ tx(orient.kicker) }}</p>
    <h2 id="h-orient">{{ tx(orient.title) }}</h2>
    <div class="story">
      <p v-for="(l, i) in orient.lines" :key="i">{{ tx(l) }}</p>
    </div>
    <div ref="last" class="row" tabindex="-1" style="margin-top: 1rem">
      <button type="button" class="primary" data-testid="orientation-done" @click="s.finishPrologue()">{{ replay && s.hasSave.value ? t('camp.toMenu') : tx(orient.button) }}</button>
    </div>
  </section>
  <section v-else aria-labelledby="h-open" data-testid="intro" class="opening">
    <h2 id="h-open" class="sr-only">{{ t('camp.opening') }}</h2>
    <div aria-live="polite">
      <div class="story">
        <p><em>{{ tx(o.lead[0]) }}</em></p>
        <p><strong>{{ tx(o.lead[1]) }}</strong></p>
        <p>{{ tx(o.lead[2]) }}</p>
      </div>
      <template v-for="(m, i) in o.moments" :key="i">
        <div v-if="i < 3 && showing(i + 1)" class="story moment" :data-testid="`moment-${i + 1}`">
          <h3>{{ String(i + 1).padStart(2, '0') }} · {{ tx(m.title) }}</h3>
          <p>{{ tx(m.text) }}</p>
        </div>
      </template>
      <div v-if="showing(4)" class="story moment" data-testid="moment-4">
        <h3>04 · {{ tx(o.moments[3]!.title) }}</h3>
        <p>{{ tx(o.moments[3]!.text) }}</p>
        <template v-if="pressed">
          <p data-testid="click">{{ tx(o.recorder.click) }}</p>
          <p>{{ tx(o.recorder.hiss) }}</p>
          <p>{{ tx(o.recorder.voiceLead) }}</p>
          <blockquote data-testid="voice">{{ tx(o.recorder.voice) }}</blockquote>
          <p class="muted">{{ t('camp.recordedNote') }}</p>
        </template>
      </div>
      <div v-if="showing(6)" class="story moment" data-testid="moment-5">
        <h3>05 · {{ tx(o.moments[4]!.title) }}</h3>
        <p>{{ tx(o.moments[4]!.text) }}</p>
      </div>
      <div v-if="showing(7)" class="story title" data-testid="title">
        <h3 class="sr-only">06 · {{ tx(o.moments[5]!.title) }}</h3>
        <p class="big">{{ tx(o.title.name) }}</p>
        <p>{{ tx(o.title.subtitle) }}</p>
      </div>
    </div>
    <div ref="last" class="row" tabindex="-1" style="margin-top: 1rem">
      <button v-if="step === 4 && !pressed" type="button" class="primary" data-testid="recorder" @click="press()">{{ t('camp.pressPlay') }}</button>
      <button v-else-if="step < 7" type="button" class="primary" @click="more()">{{ t('camp.continue') }}</button>
      <button v-else type="button" class="primary" data-testid="open-done" @click="toOrientation()">{{ orient ? t('camp.continue') : replay && s.hasSave.value ? t('camp.toMenu') : t('camp.startInvestigation') }}</button>
      <button v-if="step < 7" type="button" @click="toOrientation()">{{ t('camp.skipOpening') }}</button>
    </div>
  </section>
</template>

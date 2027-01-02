<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { confirmationFor, pronouncementBlocks } from '../../campaign'
import { finaleOptions, type FinalChoice } from '../../engine'
import type { CampaignSession } from './useCampaign'
import { useTx } from './texts'

const props = defineProps<{ s: CampaignSession }>()
const { t } = useI18n()
const { tx } = useTx(props.s.campaign)
const f = props.s.campaign.modules.finale!

const opts = computed(() => {
  void props.s.tick.value
  return finaleOptions(props.s.campaign.scenario, props.s.engine.state)
})
// D256. Nothing is preselected. Unreached options are not offered at all.
const author = ref<string>('')
const destination = ref<string>('')
const originals = ref<string>('')
const complete = computed(() => !!author.value && !!destination.value && !!originals.value)
const choice = computed<FinalChoice>(() => ({ author: author.value, destination: destination.value as 'preserve' | 'disclose', originals: originals.value as 'transmit' | 'hold' }))
const preview = computed(() => (complete.value ? pronouncementBlocks(f, choice.value).map(tx).filter(Boolean) : []))
const authors = computed(() => [...opts.value.authors, 'none'])
const destinations = computed(() => (opts.value.canDisclose ? ['preserve', 'disclose'] : ['preserve']))
const originalsList = computed(() => (opts.value.canTransmit ? ['transmit', 'hold'] : ['hold']))

const step = ref<'review' | 'announce' | 'suspend'>('review')
const box = ref<HTMLElement | null>(null)
async function go(to: 'review' | 'announce' | 'suspend'): Promise<void> {
  step.value = to
  await nextTick()
  box.value?.focus()
}
const text = computed(() => (step.value === 'announce' || step.value === 'suspend' ? confirmationFor(f, step.value) : null))
function confirm(): void {
  const body = step.value === 'announce' ? ({ kind: 'announce', choice: choice.value } as const) : ({ kind: 'suspend' } as const)
  if (props.s.send(body)) props.s.showEnding()
  else void go('review')
}
const rejectText = computed(() => (props.s.message.value && props.s.message.value !== 'restartFailed' ? t(`reject.${props.s.message.value}`) : ''))
</script>

<template>
  <section aria-labelledby="h-review" data-testid="review">
    <h2 id="h-review" ref="box" tabindex="-1">{{ t('camp.review') }}</h2>
    <template v-if="step === 'review'">
      <p>{{ t('camp.reviewIntro') }}</p>
      <p v-if="rejectText" class="banner" role="alert">{{ rejectText }}</p>
      <fieldset>
        <legend>{{ t('camp.choiceAuthor') }}</legend>
        <label v-for="a in authors" :key="a" class="check"><input v-model="author" type="radio" name="author" :value="a" /> {{ tx(f.pronouncement.author[a]) }}</label>
      </fieldset>
      <fieldset>
        <legend>{{ t('camp.choiceDestination') }}</legend>
        <label v-for="d in destinations" :key="d" class="check"><input v-model="destination" type="radio" name="dest" :value="d" /> {{ tx(f.pronouncement.destination[d as 'preserve']) }}</label>
      </fieldset>
      <fieldset>
        <legend>{{ t('camp.choiceOriginals') }}</legend>
        <label v-for="o in originalsList" :key="o" class="check"><input v-model="originals" type="radio" name="orig" :value="o" /> {{ tx(f.pronouncement.originals[o as 'hold']) }}</label>
      </fieldset>
      <div v-if="preview.length" class="bubble" data-testid="preview" role="region" :aria-label="t('camp.preview')">
        <h3>{{ t('camp.preview') }}</h3>
        <p v-for="(b, i) in preview" :key="i">{{ b }}</p>
      </div>
      <div class="row" style="margin-top: 0.8rem">
        <button type="button" class="primary" :disabled="!complete" @click="go('announce')">{{ t('camp.prepare') }}</button>
        <button type="button" @click="go('suspend')">{{ t('camp.suspend') }}</button>
      </div>
    </template>
    <div v-else-if="text" class="confirm" role="alertdialog" aria-modal="false" :aria-label="t('camp.review')" data-testid="final-confirm">
      <p v-for="(l, i) in text.lines" :key="i">{{ tx(l) }}</p>
      <div v-if="step === 'announce' && preview.length" class="bubble">
        <p v-for="(b, i) in preview" :key="i">{{ b }}</p>
      </div>
      <div class="row">
        <button type="button" class="primary" @click="confirm()">{{ tx(text.button) }}</button>
        <button type="button" @click="go('review')">{{ tx(f.confirmation.back) }}</button>
      </div>
    </div>
  </section>
</template>

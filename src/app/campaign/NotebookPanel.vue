<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { describeRefs, presentNotebook, RELATION_CATEGORIES, type EntryRef, type RelationCategory } from '../../campaign'
import type { CampaignSession } from './useCampaign'
import { useTx } from './texts'

const props = defineProps<{ s: CampaignSession }>()
const { t, locale } = useI18n()
const { tx } = useTx(props.s.campaign)
const m = props.s.campaign.modules

// D245. Six sections in the declared order. Reading is free at any time, also after the closing.
const sections = computed(() => {
  const texts = { ...props.s.campaign.texts['pt-BR'], ...(props.s.campaign.texts[locale.value as 'pt-BR' | 'en'] ?? {}) }
  return presentNotebook(
    {
      view: props.s.nbView.value,
      texts,
      sections: m.notebook?.sections ?? [],
      relationLabels: m.notebook?.relations ?? [],
      routines: m.routines,
    },
    m.evidence.presentation ?? {},
  )
})

/** What a note or a relation can be about: only what the player holds, told apart by when, where and a short quote (BUG-E5-003). */
const texts = computed(() => ({ ...props.s.campaign.texts['pt-BR'], ...(props.s.campaign.texts[locale.value as 'pt-BR' | 'en'] ?? {}) }))
const when = (p: number): string => `${t(`camp.day.${Math.floor(p / 3)}`)}, ${t(`camp.part.${p % 3}`)}`
const described = computed(() =>
  describeRefs({ view: props.s.nbView.value, texts: texts.value, when, words: { account: t('camp.account'), confirmation: t('camp.confirmationLabel'), scene: t('camp.sceneLabel') } }),
)
const refs = computed(() => described.value.map((d) => ({ ref: d.ref, label: d.context ? `${d.label} (${d.context})` : d.label })))
/** The same context, for the entries listed above. */
const contextOf = (r: EntryRef): string => described.value.find((x) => x.ref.kind === r.kind && x.ref.id === r.id)?.context ?? ''
const key = (r: EntryRef) => `${r.kind}:${r.id}`
const parse = (k: string): EntryRef => {
  const [kind, ...rest] = k.split(':')
  return { kind: kind as EntryRef['kind'], id: rest.join(':') }
}

const text = ref('')
const kind = ref<'note' | 'hypothesis'>('hypothesis')
const about = ref<string[]>([])
function addNote(): void {
  if (props.s.notebook.add(kind.value, text.value, about.value.map(parse))) {
    text.value = ''
    about.value = []
  }
}
const relA = ref('')
const relB = ref('')
const relCat = ref<RelationCategory>('unsure')
const relLabel = (c: RelationCategory) => tx(m.notebook?.relations[RELATION_CATEGORIES.indexOf(c)])
function addRelation(): void {
  if (relA.value && relB.value && relA.value !== relB.value) props.s.notebook.relate(parse(relA.value), parse(relB.value), relCat.value)
}
const editing = ref<Record<string, string>>({})
const label = (r: EntryRef) => refs.value.find((x) => key(x.ref) === key(r))?.label ?? ''
const errorText = computed(() => (props.s.notebookError.value ? t(`camp.nbError.${props.s.notebookError.value}`) : ''))
</script>

<template>
  <section aria-labelledby="h-nb" data-testid="notebook">
    <h2 id="h-nb">{{ t('camp.notebook') }}</h2>
    <p class="muted">{{ t('camp.notebookFree') }}</p>
    <div v-for="(sec, i) in sections" :key="i" class="nb-section">
      <h3>{{ sec.title }}</h3>
      <p v-if="!sec.items.length" class="muted">{{ t('camp.nothingYet') }}</p>
      <ul v-else>
        <li v-for="(it, j) in sec.items" :key="j">
          <strong v-if="it.heading">{{ it.heading }}</strong>
          <span v-if="contextOf(it.ref)" class="muted"> ({{ contextOf(it.ref) }})</span>
          <p v-for="(b, k) in it.body" :key="k" class="line">{{ b }}</p>
        </li>
      </ul>
    </div>

    <h3>{{ t('camp.myNotes') }}</h3>
    <p v-if="errorText" class="banner" role="alert">{{ errorText }}</p>
    <div class="row">
      <label for="nb-kind">{{ t('camp.noteKind') }}</label>
      <select id="nb-kind" v-model="kind">
        <option value="hypothesis">{{ t('camp.hypothesis') }}</option>
        <option value="note">{{ t('camp.note') }}</option>
      </select>
    </div>
    <label for="nb-text">{{ t('camp.noteText') }}</label>
    <textarea id="nb-text" v-model="text" rows="3" maxlength="2000" style="width: 100%"></textarea>
    <fieldset v-if="refs.length">
      <legend>{{ t('camp.about') }}</legend>
      <label v-for="r in refs" :key="key(r.ref)" class="check"><input v-model="about" type="checkbox" :value="key(r.ref)" /> {{ r.label }}</label>
    </fieldset>
    <button type="button" :disabled="!text.trim()" @click="addNote()">{{ t('camp.addNote') }}</button>

    <ul v-if="s.nbView.value.notes.length">
      <li v-for="n in s.nbView.value.notes" :key="n.id">
        <em>{{ n.kind === 'hypothesis' ? t('camp.hypothesis') : t('camp.note') }}</em>
        <label class="sr-only" :for="`n-${n.id}`">{{ t('camp.noteText') }}</label>
        <textarea :id="`n-${n.id}`" :value="editing[n.id] ?? n.text" rows="2" style="width: 100%" @input="editing[n.id] = ($event.target as HTMLTextAreaElement).value"></textarea>
        <p v-if="n.about.length" class="muted">{{ n.about.map(label).filter(Boolean).join(' · ') }}</p>
        <div class="row">
          <button type="button" @click="s.notebook.edit(n.id, editing[n.id] ?? n.text)">{{ t('camp.save') }}</button>
          <button type="button" @click="s.notebook.remove(n.id)">{{ t('camp.remove') }}</button>
        </div>
      </li>
    </ul>

    <h3>{{ t('camp.relations') }}</h3>
    <div v-if="refs.length >= 2" class="row">
      <label for="rel-a">{{ t('camp.relFirst') }}</label>
      <select id="rel-a" v-model="relA"><option value="" disabled>—</option><option v-for="r in refs" :key="key(r.ref)" :value="key(r.ref)">{{ r.label }}</option></select>
      <label for="rel-c">{{ t('camp.relKind') }}</label>
      <select id="rel-c" v-model="relCat"><option v-for="c in RELATION_CATEGORIES" :key="c" :value="c">{{ relLabel(c) }}</option></select>
      <label for="rel-b">{{ t('camp.relSecond') }}</label>
      <select id="rel-b" v-model="relB"><option value="" disabled>—</option><option v-for="r in refs" :key="key(r.ref)" :value="key(r.ref)">{{ r.label }}</option></select>
      <button type="button" :disabled="!relA || !relB || relA === relB" @click="addRelation()">{{ t('camp.addRelation') }}</button>
    </div>
    <ul v-if="s.nbView.value.relations.length">
      <li v-for="r in s.nbView.value.relations" :key="r.id">
        {{ label(r.a) }} ⟷ {{ label(r.b) }}
        <select :aria-label="t('camp.relKind')" :value="r.category" @change="s.notebook.recategorize(r.id, ($event.target as HTMLSelectElement).value as RelationCategory)">
          <option v-for="c in RELATION_CATEGORIES" :key="c" :value="c">{{ relLabel(c) }}</option>
        </select>
        <button type="button" @click="s.notebook.unrelate(r.id)">{{ t('camp.remove') }}</button>
      </li>
    </ul>
  </section>
</template>

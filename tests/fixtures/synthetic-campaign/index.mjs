// SPDX-License-Identifier: MIT
// Synthetic campaign for the interface tests. Neutral ids and placeholder text only: no narrative content.
const proof = { all: [{ evidence: ['ev-2'] }, { evidence: ['ev-3'] }] }
const rules = {
  authors: ['r1', 'r2'],
  disclose: { evidence: ['ev-4'] },
  transmit: { evidence: ['ev-5'] },
  resolutions: [
    { ending: 'e-price', variant: 'price', priority: 1, when: { any: [{ choice: { destination: 'disclose' } }, { choice: { kind: 'announce', author: 'r2' } }, { all: [{ choice: { kind: 'announce', author: 'r1' } }, { not: proof }] }] } },
    { ending: 'e-right', variant: 'right', priority: 2, when: { all: [{ choice: { kind: 'announce', author: 'r1', destination: 'preserve', originals: 'transmit' } }, proof] } },
    { ending: 'e-off', variant: 'silence', priority: 3, when: { all: [{ choice: { kind: 'suspend' } }, proof] } },
    { ending: 'e-off', variant: 'partial', priority: 4, when: { all: [{ choice: { kind: 'announce' } }, proof] } },
    { ending: 'e-off', variant: 'thin', priority: 5, when: { all: [] } },
  ],
}
const hub = (r1, r2, r3) => ({ r1, r2, r3 })
const sections = ['nb.s1', 'nb.s2', 'nb.s3', 'nb.s4', 'nb.s5', 'nb.s6']
const relations = ['nb.r1', 'nb.r2', 'nb.r3', 'nb.r4']
const modules = {
  timeline: { periods: 3, closingPeriods: 3, actionsPerPeriod: 2 },
  places: { ids: ['p1', 'p2', 'p3'], start: 'p1' },
  residents: { ids: ['r1', 'r2', 'r3'], active: ['r1', 'r2', 'r3'] },
  schedule: { schedule: [hub('p1', 'p1', 'p2'), hub('p1', 'p2', 'p2'), hub('p1', 'p1', 'p3')], encounters: [[{ pair: ['r1', 'r2'], place: 'p1' }], [], []] },
  ambient: { figures: [{ id: 'f1', places: [['p1'], ['p2'], ['p1']], lines: ['amb.f1.a', 'amb.f1.b'] }] },
  evidence: {
    initial: ['ev-1'],
    evidence: { 'ev-1': { fact: 'f1' }, 'ev-2': { fact: 'f2' }, 'ev-3': { fact: 'f3' }, 'ev-4': { fact: 'f4' }, 'ev-5': { fact: 'f5' } },
    presentation: { 'ev-1': { transcript: 'evidence.ev-1.transcript' } },
    objects: { 'o-2': { place: 'p2', evidence: 'ev-2' }, 'o-3': { place: 'p3', evidence: 'ev-3' }, 'o-4': { place: 'p2', evidence: 'ev-4' }, 'o-5': { place: 'p3', evidence: 'ev-5' } },
  },
  interactions: {
    topicOrder: ['t1'],
    asks: [{ target: 'r1', topic: 't1', public: true, answerKey: 'dlg.t1.answer', seed: { topic: 't1', subject: 'r2' } }],
    blocks: [],
    helps: [],
    rumors: { 'rx-1': { topic: 't1', subject: 'r2' } },
    rumorOffers: { 'rx-1': { statement: 'rum.rx1', knownFrom: ['dlg.t1.answer'] } },
    omitsOrigin: [],
    greetings: { r1: 'dlg.greet', r2: 'dlg.greet', r3: 'dlg.greet' },
  },
  notebook: { sections, relations },
  opening: {
    lead: ['op.l1', 'op.l2', 'op.l3'],
    moments: [1, 2, 3, 4, 5, 6].map((n) => ({ title: `op.m${n}.t`, text: `op.m${n}.x` })),
    recorder: { click: 'op.click', hiss: 'op.hiss', voiceLead: 'op.lead', voice: 'evidence.ev-1.transcript' },
    title: { name: 'op.name', subtitle: 'op.sub' },
    orientation: { kicker: 'or.k', title: 'or.t', lines: ['or.1', 'or.2', 'or.3', 'or.4'], button: 'or.b' },
  },
  finale: {
    rules,
    pronouncement: {
      opening: 'fin.open', truth: 'fin.truth',
      author: { r1: 'fin.a1', r2: 'fin.a2', none: 'fin.a0' },
      destination: { preserve: 'fin.keep', disclose: 'fin.tell' },
      originals: { transmit: 'fin.send', hold: 'fin.hold' },
    },
    confirmation: { announce: { lines: ['fin.c.a1', 'fin.c.a2'], button: 'fin.c.ab' }, suspend: { lines: ['fin.c.s1'], button: 'fin.c.sb' }, back: 'fin.back' },
    epilogues: {
      central: { price: 'ep.price', right: 'ep.right', silence: 'ep.silence', partial: 'ep.partial', thin: 'ep.thin' },
      individual: [
        { person: 'r1', title: 'ep.r1.t', variants: [{ id: 'accused', when: { choice: { kind: 'announce', author: 'r1' } }, key: 'ep.r1.accused' }, { id: 'def', when: { all: [] }, key: 'ep.r1.def' }] },
        { person: 'r2', title: 'ep.r2.t', variants: [{ id: 'pub', when: { choice: { variant: 'right' } }, key: 'ep.r2.pub' }, { id: 'def', when: { all: [] }, key: 'ep.r2.def' }] },
      ],
      closing: { title: 'ep.close.t', key: 'ep.close' },
    },
    credits: { key: 'credits' },
    postCredits: { key: 'post' },
    autopsy: { title: 'au.t', intro: 'au.i', sections: ['au.s1', 'au.s2', 'au.s3', 'au.s4', 'au.s5'] },
  },
  endings: { endings: [{ id: 'e-price', priority: 1 }, { id: 'e-right', priority: 2 }, { id: 'e-off', priority: 3 }] },
}
const keys = [
  ...['p1', 'p2', 'p3'].map((p) => `place.${p}`),
  ...['r1', 'r2', 'r3', 'f1'].map((r) => `resident.${r}`),
  ...['ev-1', 'ev-2', 'ev-3', 'ev-4', 'ev-5'].map((e) => `evidence.${e}`),
  ...['o-2', 'o-3', 'o-4', 'o-5'].map((o) => `object.${o}`),
  ...['e-price', 'e-right', 'e-off'].map((e) => `ending.${e}`),
  'evidence.ev-1.transcript', 'op.l1', 'op.l2', 'op.l3', ...[1, 2, 3, 4, 5, 6].flatMap((n) => [`op.m${n}.t`, `op.m${n}.x`]), 'op.click', 'op.hiss', 'op.lead', 'op.name', 'op.sub',
  'rum.rx1', 'or.k', 'or.t', 'or.1', 'or.2', 'or.3', 'or.4', 'or.b', 'dlg.t1.answer', 'dlg.t1.question', 'dlg.greet', 'amb.f1.a', 'amb.f1.b',
  ...sections, ...relations,
  'fin.open', 'fin.truth', 'fin.a1', 'fin.a2', 'fin.a0', 'fin.keep', 'fin.tell', 'fin.send', 'fin.hold',
  'fin.c.a1', 'fin.c.a2', 'fin.c.ab', 'fin.c.s1', 'fin.c.sb', 'fin.back',
  'ep.price', 'ep.right', 'ep.silence', 'ep.partial', 'ep.thin', 'ep.r1.t', 'ep.r1.accused', 'ep.r1.def', 'ep.r2.t', 'ep.r2.pub', 'ep.r2.def', 'ep.close.t', 'ep.close',
  'credits', 'post', 'au.t', 'au.i', 'au.s1', 'au.s2', 'au.s3', 'au.s4', 'au.s5',
]
const table = (lang) => Object.fromEntries(keys.map((k) => [k, `[${lang}] ${k}`]))
export const campaignPackage = { id: 'synthetic-ui', modules, texts: { 'pt-BR': table('pt'), en: table('en') } }
export const authorization = { campaign: 'synthetic-ui', modules: Object.keys(modules), textKeys: keys }

# Boca Miúda · Game design document

**Public edition · Approved scope v0.2 · B1 prototype authorized**  
[Visual Bible (EN)](Boca-Miuda-Visual-Bible-EN.pdf) · [Bíblia visual (PT-BR)](Boca-Miuda-C09.pdf)

## The first five minutes

Monday, 6 a.m. You are covering Celina’s shift at Rádio Santa Rita. You press play on an unmarked cassette. She asks listeners to stop searching for her. The tape stops. A dog barks twice.

You ask a neighbor a question. By evening, someone across town may be asking why you claimed to have seen something you never saw. The player should be able to trace how a question became an accusation and decide whether to put it right.

The humor comes from relationships in a small town in Bahia. Treat Celina’s disappearance seriously and respect her agency. The visual language draws on cordel woodcuts. Sound and imagery can suggest magic, but the player must be able to solve the case through evidence.

## A day on the air

Three days, Monday through Wednesday. Each morning, afternoon and evening grants two actions. That gives the player up to 18 actions, followed by a free final broadcast. Time advances through player choices. Waiting on a screen changes nothing.

| Choice | Cost | What it does |
| --- | --- | --- |
| Explore | Free | Visit a location, check who is there, replay a public bulletin or review notes. |
| Talk | 1 | Ask about a topic, present a clue or share a version. Someone may refuse and explain why. |
| Investigate | 1 | Examine an object or listen to a marked conversation. Record how the information was obtained. |
| Plant a rumor | 1 | Pick a recipient and one of two invented stories. Warn about possible harm. Each invention can be planted once. |
| Correct a rumor | 1 | Present evidence to someone repeating a claim. A later correction preserves the original record. |
| End the period early | Remaining actions | Confirm the cost before resolving the two scheduled encounters. |
| Pet Delegado | Free | Repeat as often as desired without consuming time or actions. |

Show the cost and any impending change of period before the player commits. At the end of a period, show where conversations took place without disclosing their private contents.

## One square, five places

| Place | What to look for |
| --- | --- |
| Radio station | Listen to tapes and prepare the broadcast. |
| Square | Cross-check accounts against sightlines and who was present. |
| Bakery | Hear a story and compare versions. |
| Repair shop | Identify equipment and ask how it works. |
| Bus terminal | Check departure times. |

Lourdes, Amaro, Father Inácio, Dalva, Chico and Zuleide follow a fixed schedule. Someone who refuses to talk remains visible. Delegado spends mornings at the bakery, afternoons in the square and evenings at the repair shop.

## How a story travels

Keep separate records of what happened, what a person believes and what they choose to say. A speaker can repeat a report, omit its source, change a permitted detail or lie to protect an interest. A direct observation survives even when the witness says otherwise.

1. At the close of each period, evaluate two scheduled pairs using the knowledge available before either exchange.
2. Each pair passes along at most one report. Silence is valid. Newly received information must wait until the next period to travel again.
3. Prefer a topic that protects a relationship, then the most recent topic, then a fixed topic order. A given version can travel only once per directed pair and topic until a correction reopens it.
4. Record the report ID, root, parent, period, speaker, listener, topic, version, certainty and reason for change. Never overwrite earlier reports.
5. Keep conflicting accounts. The three most recent reports guide conversation. Clues and promises persist. Two reports with one root count as one source.

Trust is directional, from −2 to +2. Each resident starts neutral toward the player. Proving a fact improves trust only once per fact. A resident loses one point of trust in the player only if the player planted the lie, the report explicitly named the player and the resident obtained independent evidence disproving it. Apply the penalty once per resident and lie. Distorted questions and anonymous reports do not qualify. Personal refusal is a separate rule. At −2, only public statements and corrections remain available.

## Notebook, broadcast and aftermath

The notebook distinguishes observation, direct hearing, secondhand reports and inference. Show the source when known. Leave hidden links for the postgame. Correctly linking two dependent reports unlocks a question about their origin. A mistaken link costs no action.

Before broadcasting, review the claims, selected evidence and privacy decision. Ask for confirmation. The game has eight pieces of evidence and three ending families. A player must be able to complete the investigation even if every resident refuses help.

After the broadcast, choose a topic to reconstruct its journey. Each card compares the incoming and outgoing account, who spoke, when and why. Highlight the first distortion, any return to the player and the effect on trust. If nothing circulated, explain the silence and offer a replay.

## Player choice and consequences

- **D13 · Personal refusal.** An accusation attributed to the player can block technical help even above the general trust cutoff. Ordinary conversation remains available subject to the usual trust rules. Hidden provenance alone must never trigger personal blame.
- **D14 · Making amends.** A supported correction costs one action and is accepted immediately. It does not refund the earlier refusal or include another investigation. In the evening test, the correction spends the final action. The next request must wait until the following period.
- **D15 · Choosing silence.** A player may deliberately withhold a fully supported story. The epilogue must distinguish that choice from failing to establish the facts. Evidence in the notebook never authorizes transmission by itself.

## Exploration and notebook direction · D16–D29

Select a destination to walk there along a predefined path. Movement itself costs no actions, advances no time and creates no extra encounters. Offer an immediate transition for reduced motion. Residents follow their schedule. The map may mark places where conversations occurred, but it must not identify private participants or reveal what they said.

Keep the town in full view. A brief notification signals a new entry. Open a two-page notebook on demand and close it to resume at the same spot. There is no permanent sidebar. Distinguish what the player heard directly from a claim within that speech. Indicate known sources, unknown links and verification separately, using words as well as icons.

Explore letting players compare two statements and annotate a possible shared source, contradiction, supporting detail or uncertainty. An annotation is a hypothesis. It cannot certify a hidden link. Keep the separate source-question unlock described above.

For the game, plan six predesigned playable appearances. The three women and three men each include one white, one parda and one Black character, using Brazilian racial categories. All share the same investigative opportunities and consequences. A temporary marker is enough for the prototype. Final portraits and walk cycles come later.

## First playable prototype · B1

The first pull request covers project setup, repository hygiene, the deterministic engine and causal tests. The second adds the accessible demo panel, public view and local saves. Use fictional test data.

For B1, selecting a destination takes the player there immediately. B4 prioritizes a guided marker with an immediate reduced-motion alternative. Estimate character animation separately after a single-character trial.

## First prototype acceptance test

Use the same schedule for both runs. In one, raise a suspicion at the bakery. In the other, investigate the radio archive. Keep all subsequent choices equal until the third period.

- By evening, the player must encounter a different conversation option or an observable change in cooperation. A wording change alone fails.
- Repeat the first route with the source omitted. A private link to the player cannot cause personal blame if the listener never learned it.
- A supported correction must reopen a path without erasing the harm.
- The postgame record must explain the difference without counting an echo as corroboration.
- Reloading must preserve decisions without replaying a social encounter.

## Delivery constraints

The planned browser game uses Vue 3, Vite and a standalone TypeScript rules engine. Only the engine changes game state. The baseline works locally without a model, server or account. A local AI experiment is optional. It may select only among validated actions with reviewed dialogue.

Support Brazilian Portuguese and English, keyboard and mouse navigation, visible focus, reduced motion, optional sound and text equivalents for audio clues. Test desktop Chrome and Firefox from 1280 × 720. Save locally after each action, allow an in-memory fallback and confirm before restarting.

This document describes the design. The playable build is still pending. The case solution, private character notes and ending conditions stay out of this public edition.

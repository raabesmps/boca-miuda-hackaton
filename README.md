[Português do Brasil](README.pt-BR.md) · **English** · Fuxico Studios

# Boca Miúda
*Celina’s Last Message*

![The cassette reels turn in the Rádio Santa Rita studio](art/cassette.gif)

**Planned stack**

![Vue 3](art/badges/vue.svg)
![TypeScript](art/badges/ts.svg)
![Vite](art/badges/vite.svg)
![HTML](art/badges/html.svg)
![SVG](art/badges/svg.svg)
![Vue I18n](art/badges/i18n.svg)
![Vitest](art/badges/vitest.svg)
![Playwright](art/badges/playwright.svg)

> “To everyone listening to Rádio Santa Rita, please stop looking for me. I left of my own free will.”

The tape clicks off. A dog barks twice.

Celina has just asked an entire town in the backcountry of Bahia to mind its own business.

Good luck with that.

**Boca Miúda** is a narrative mystery game in development. You have three days in Santa Rita do Meio to follow a story back to its source. Six people can tell you what happened. How many of them were actually there?

## A rumor walks into a bakery

Lourdes remembers the bread she was baking when she saw Amaro on the sidewalk by the radio station. By the time that story gets across the square, it might sound like this.

> “Amaro was in the studio. Lourdes saw him.”

A few steps on the sidewalk just turned into a trip through a door.

That gap is where you play. Choose whom to talk to each morning, afternoon and evening. Compare what people saw with what they heard, what someone told them and what they filled in themselves. Two people telling the same story might be quoting the same neighbor.

## Meet the neighbors

<p align="center">
  <img src="art/01.jpg" width="32%" alt="Lourdes and Amaro exchanging glances at the bakery">
  <img src="art/03.jpg" width="32%" alt="Dalva and Father Inácio laughing in the square">
  <img src="art/05.jpg" width="32%" alt="Zuleide sizing up Chico at the bus terminal">
</p>

**Lourdes & Amaro** share a stretch of cobblestones between the bakery and the repair shop. From her window, Lourdes can count his three TV sets. What happens behind them is another matter.

**Dalva & Father Inácio** have very different ways of holding back a laugh. Only one of them is any good at it.

**Zuleide & Chico** work on opposite sides of the square. He has a microphone. She can stop a conversation halfway through stamping a ticket.

## The view from Santa Rita

![Sunrise over the bakery, flame tree, bandstand, bus terminal and repair shop](art/town.jpg)

The title comes from *à boca miúda*, a Brazilian expression for the way news travels in whispers. The art draws on the woodcuts printed on the covers of *cordel*, popular verse booklets from northeastern Brazil. Look closely at the carved lines around the windows. What you can see through them matters.

One local deserves a special mention. **Delegado** is the caramel-colored mutt who spends mornings at the bakery, afternoons under the flame tree and evenings at the repair shop. You can pet him as often as you like. The clock will wait.

## Under the hood

The plan is to run the game entirely in your browser. TypeScript will track who knows what and who told whom. Vue will show you the version that reached your ears. We’ll use SVG for the map, Vue I18n for Portuguese and English, and local saves for progress. Vitest will cover the rules and Playwright will test full playthroughs.

**Production notes.** We used ChatGPT for writing, editing, translation and documentation. The illustrations were generated with AI, then selected and reviewed during art direction. The cassette animation was coded over the studio artwork.

## Inside this repository

**Current stage — First playable prototype authorized.** This first edition documents the game’s visual world. There’s no playable build yet.

- [Visual Bible · English · 16 pages](docs/Boca-Miuda-Visual-Bible-EN.pdf)
- [Bíblia visual · Português · 16 páginas](docs/Boca-Miuda-C09.pdf)

The books include the opening scene and a worked example of a witness account. The illustrations above are concept and promotional art.

## Licensing

The [MIT License](LICENSE-CODE) covers original software source code only. All rights in creative content are reserved to the extent protected by law. See the [licensing notice](LICENSE) for the scope of each category.

## Credits

**Raabe** · Game direction and production  
**Carminha (ChatGPT, OpenAI)** · AI contributor to narrative design, mechanics, art and documentation

**Claude Code** · Technical review  
**Muse** · UX prototypes and browser checks

[Credits](CONTRIBUTORS.md) · [Game design](docs/GDD.md) · [Development workflow](CONTRIBUTING.md)

*Boca Miúda · A game by Fuxico Studios*

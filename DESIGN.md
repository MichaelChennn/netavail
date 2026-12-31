# Design

netavail looks like a transit map: black lines, white stations, signal yellow.
The web UI, the docs and the README share this look because a network is what netavail is about.

`web/src/app/styles/base.css` holds the values for the web UI.
`web/public/docs/docs.css` repeats them, because Vite does not build the docs.
A value changed in one place changes in both, and here.

## Colours

| Name | Value | Means |
|---|---|---|
| ground | `#ffffff` | the page |
| ink | `#121212` | lines, text, signs |
| sign | `#ffd400` | current, picked, a result, or the button that acts |
| go | `#00a34a` | a path set: it connects |
| no | `#e2231a` | a cut set, or a failure |

- Yellow, green and red always carry their meaning. None of them decorates.
- Text on yellow is ink. Yellow text stands only on black, since it is too light for a white page.
- Links that are down are grey and dotted. Whatever a path set leaves out turns grey.
- A scale of values runs from light yellow through sign yellow to ink (`web/src/app/shades.ts`).
- The dark theme exists in the docs only: ground `#1c1c1c`, ink `#f4f4f4`, signs `#0b0b0b`. Yellow, green and red stay.

## Type

- Overpass, a typeface drawn after road signs. 700 to 800 for headings, signs and numbers, 450 for reading text.
- JetBrains Mono for commands, output and code, and nowhere else.
- Numbers that line up or change use tabular figures.
- Overpass sits high in its line. In a sign or button, move the text down by about `.17em`; the icon stays.

## Shape

- Corners are square. Only stations are round.
- No shadows, gradients or tints. Black, white and space separate things.
- Main outlines are 3.5px, code and tables 2.5px, rules between rows 1px.
- Icons are drawn on a 16 by 16 grid with a 1.6 stroke in the colour of the text. Take them from `web/src/app/dom.ts` before drawing a new one.

## Parts

- **Station**: a white circle with a black outline, a node. Yellow is an end of the pair, green is on the path, red is in the cut. It holds the node's number, or has its name beside it.
- **Line**: a thick black link. Where two cross, a casing in the ground colour keeps them apart.
- **Hanging sign**: a black plate on two posts from the edge above, with yellow text. What came out stands in a yellow field at its right end.
- **Track**: a yellow bar with a black outline and a station per step. It shows an order: the algorithms of a run, the pages of the docs.
- **Rail**: the black list on the left. The current row is yellow. What belongs to it hangs below as stations of a branch.
- **Card**: white with a 3.5px outline, for an explanation or a warning.

## Docs

- Reading comes first: one column of text, big headings, and space between sections.
- A command is a black strip, and its output stands below it in an outlined box.
- Where an example names nodes, a map shows them. Picking a line of the output shows that line on the map (`web/public/docs/map.js`).
- A section of Getting started has one figure, always in the same place. Under it stands only its number; a card on hover or focus explains it and names the source. A section about something else than the network gets a figure of its own kind.
- Text beside a code block is one line in plain words where that is enough. Choices go in a table, not in a paragraph.
- The pages must read well without the maps and without JavaScript.

## README images

- GitHub shows an SVG as an image, without web fonts or scripts. Turn Overpass text into paths, and put the words in `<title>`, `<desc>` and the `alt` text.
- Give each image its own white ground, so that one file works in GitHub's light and dark themes.
- Draw at 1200 units wide and check it at 900px and 360px.
- Networks use the positions in `web/public/topologies/`, and numbers come from a real run. The two ends are `S` and `T`, or their numbers where the picture repeats an output.
- A picture hangs from a black line along its top edge, its signs on posts. The hero shows the whole network in black, with one path on it in green.
- `tools/readme_images.py` draws them all. Change the script, not the SVG files.
- Commands, tables and links stay in Markdown.

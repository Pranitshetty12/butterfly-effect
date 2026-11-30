# Design

## Subject
A hydrographic chart of a codebase. One drop lands; rings carry it outward. People who read it are engineers deciding whether a change is safe to ship, so the page must be quick to scan and impossible to misread.

## Why a chart and not a dashboard
Nautical charts already solved this problem: many small marks, depth as rings (isobaths), certainty shown by how a line is drawn, and a strict rule that unsurveyed water is marked "unsurveyed", never left blank. That last rule is this product's most important one, so the visual language comes from there.

## Colour

| Token | Dark | Light | Use |
| --- | --- | --- | --- |
| `ink` | `#0b2430` | `#eef2f0` | Page. Deep water at night, cool paper by day |
| `basin` | `#10303e` | `#e2e9e7` | Recessed areas and the map |
| `sheet` | `#e9eeeb` on `#0d2a36` text | `#ffffff` | Evidence paper: code, proof, tables |
| `contour` | `#2f5a69` | `#a9bfc1` | Hairlines and rings |
| `text` / `quiet` | `#e6eeec` / `#9db7bd` | `#0d2a36` / `#48646c` | Type |
| `coral` | `#ff8066` | `#b3391c` | Proven, and nothing else |
| `gold` | `#e6b84f` | `#7a5800` | Possible |
| `violet` | `#b9a5f7` | `#5b3fa6` | Unknown |
| `rust` | `#e08bb4` | `#97305f` | Unstable |

Coral never appears on a button, link or decoration. If you see coral, something was proven.

### Second palette
The first coral and gold looked alike: 12.6 apart for ordinary vision and 2.6 for protan vision in the light theme, where 15 and 8 are the least that works. That made proven and possible hard to tell apart at a glance. Both themes were chosen again by computation:

| Token | Dark | Light | Closest pair, colour-blind vision |
| --- | --- | --- | --- |
| `coral` | `#fa5a44` | `#b8260f` | 17.6 dark, 14.3 light |
| `gold` | `#f2d46b` | `#b08d00` | |
| `violet` | `#a08cf0` | `#5b45b0` | |

Text no longer takes a label's colour. The mark beside it does.

## Findings first
The map was beautiful and hard to read: 250 marks, none of which said what happened. Every report now opens on one sentence and one picture that reads left to right: what you changed, which functions answer differently, and which product areas it reaches, each with the value before and after. The map comes later, and starts with only what is proven. `lib/findings.ts` builds this from the report and adds nothing to it. Whole cents are shown as money; no other value is altered.

The wording is careful. React code is not executed, so a product area is *reached* by a changed answer. It is never said to have been seen changing on a screen.

## Smoothness
Measured on the same laptop as the map (`e2e/smooth.spec.ts`): dragging the slider, drawing the findings and morphing the map between 60 and 250 parts all run at a median of 8.3 ms per frame, the limit of the screen, with the slowest 5% at 8.5 ms. What made the difference: the map moves between layouts instead of rebuilding in view, names fade instead of jumping, names have no blurred shadow and no layer each, flow lines are redrawn only when their meaning changes, and waiting screens appear only after a quarter of a second.

## Shape carries the label too

| Label | Mark | Line |
| --- | --- | --- |
| Proven | Filled disc with a ring around it (a drop) | Solid |
| Possible | Open circle | Solid, thin |
| Unstable | Triangle | Dashed, long |
| Unknown | Square with a diagonal hatch | Dashed, short |
| No known path | Small dot | None |

Every label is also written out. Colour is never the only signal.

## Type
Alegreya and Alegreya Sans, one superfamily with a calligraphic skeleton. Charts set water names in italic and land names upright; here *italic Alegreya names things that flow* (features, ripples, ring names) and upright names things that stay put. Alegreya Sans carries interface text. Commit Mono carries code and only code.
Scale: 13, 15, 17, 20, 25, 33, 44, 64. Body 17 on 1.5. Numbers in tables are tabular.

## Layout
Left aligned. The map fills its region edge to edge and panels sit beside it, not on glass over it.

```
landing                               impact (wide)
+----------------------------------+  +----+----------------------+-----------+
| headline        |  still water   |  |name| change, labels       | selected  |
| one sentence    |  rings + shop  |  |----+----------------------|  node     |
| [ 0.5 ----o ]   |  parts         |  |            map            |  path     |
| invoice before / after           |  |                           |  proof    |
+----------------------------------+  |  timeline --------o------ |  code     |
| what happened, in three facts    |  +---------------------------+-----------+
+----------------------------------+
```

At 390 the panel becomes a sheet under the map and the list view is one tap away.

## Motion
One physical idea: a ring expands from the drop at constant speed. A node lights when the ring crosses it. The scrubber is that ring's radius. Nothing else moves on its own. With reduced motion the ring is drawn at its final radius and changes appear at once.

## The one bold thing
The map. Everything around it is quiet: no shadows, no gradients, hairlines only where they separate information, square corners on paper and round only on water.

## Review against the defaults
First draft used a warm cream page, a high-contrast display serif and monospace labels, which is the house style of most generated pages. Changed to cool paper, a low-contrast calligraphic family, and no monospace outside code. Uppercase labels, eyebrow text, numbered sections, arrow suffixes and card grids were removed. Rings were kept because they encode real layers.

## Accessibility
Text contrast at least 4.5:1 in both themes. Visible focus. The list view holds everything the map does, as a tree grouped by ring. The map is one tab stop with arrow keys moving between connected nodes and a live region that reads the selection.

# KeyFlow Studio and Concert delivery plan

## Design agreement

The architect and principal designer agreed on **one instrument, three
expressions**. Studio is an editorial music space, Learn a precise teacher,
Concert a performance stage. A score-derived Phraseprint and a line of light
tie them together. Use original art and the single existing pitch map.
The [audit](KEYFLOW_UI_AUDIT.md) and [reference review](KEYFLOW_VISUAL_RESEARCH.md)
precede implementation.

Studio uses midnight `#070B15`, underlay `#0D1422`, tonal surfaces `#152239`,
`#1B2C45`, `#23334C`, primary `#F5F7FC`, mint `#58E6C1` and violet `#9587FF`.
Use high-contrast supporting ink rather than the darker suggested muted
colour. Retain platform sans 38/28/20/17/16/15/13/12sp, tabular metrics,
8dp rhythm, 4dp optical offsets and 48dp minimum controls. Prefer open
editorial rows to framing every item. Reserve motion for attention, changes
of state or the instrument. Reduced motion and Contrast win over a preset.

Learn starts with readable, plain-edged, labelled mint/right and violet/left
tiles. Concert starts with Stardust glass and white/cyan rising dust over
Ember Studio. Golden Shatter has dark cores, angular gold and longer streaks.
Keep the rail brighter than the background, labels above ornament and
pitch centres vertical even with depth enabled.

## Work sequence and interfaces

1. **Audit and research.** Review the existing application, captures and
   licenses. Keep first-pass evidence intact and checkpoint the earlier
   label/clipping changes independently.
2. **System and contracts.** Retain `src/design` and the existing shell.
   Add a validated visual preference under local preferences, separate from
   lesson selection. Define the evaluator output, scene, tile geometry and
   disposal contracts before implementation lanes start.
3. **Engine.** Observe actual decisions before the snapshot reaches React.
   Keep the existing playhead projection and one scene callback. Derive all
   bodies and fragments from the same timeline and key geometry. No view,
   input, saving or navigation callback from animation.
4. **Impact.** Render a bounded picture of deterministic surface and edge
   samples crossing a moving erosion front. Implement Stardust, Golden,
   Crystal, Plasma, Fluid and Ember with distinct motion and materials.
   Wrong, missed and incomplete notes cannot enqueue a success. Never wait
   for effects to advance. Keep preview isolated and silent.
5. **Practice.** Reflow portrait, landscape and large text. Switch Learn and
   Concert without changing the run or held input. Keep Display, tempo,
   passage and loop controls. Add nine preset choices, preview and optional
   appearance/effect/lighting/motion/quality controls.
6. **Studio.** Extend the real dashboard, path, library, detail, input, setup,
   import, completion, progress, settings and debug-only lab. Keep native
   accessibility, routing, saved state and errors visible.
7. **Motion.** Use shared 140/240/420/700ms timing and existing springs for
   local interactions; measure the runway separately. Suspend work when
   inactive. Avoid effects tied to component lifetime rather than decisions.
8. **QA.** Verify decision batches, stalled frames, chords, strict holds,
   missed notes, pause/resume, last note, resize, settings and regressions.
   Build both Android variants and inspect release isolation. Use a fresh,
   silent hosted AVD for matched views, real animation captures and separate
   CPU/memory/frame workloads. Inspect actual pixels, correct defects and
   rerun. Report holes rather than extrapolating to physical devices.

## File ownership agreed after the eight specialist audits

| Owner | Boundary |
| --- | --- |
| Principal designer | Home and `Phraseprint` hero |
| Android UX | `MusicStand`, `Controls` and visual preferences sheet |
| Instrument | `Tiles`, `Keyboard`, live materials, their component tests |
| GPU | Bounded effect picture, mask, samples, particle tests |
| React Native client | Non-practice routes apart from Home, supporting groups, completion and related UI coverage |
| Motion | Procedural environments under the measured rails |
| Music integration | Decision production in the existing evaluator and transport; parity and event tests |
| QA and performance | Hosted journeys, debug-only lab study, recording, profiling and artifact contracts |
| Architect / integrator | Shared types, palette, persistence, projection, lifecycle and player integration, silent preview, cross-lane tests, builds, capture review and handoff |

Use the current development branch and standard public Ubuntu runner only.
Keep screenshots and media in ignored `test-results/` with run provenance.
Do not modify or connect to a physical instrument, tablet or microphone.

# KeyFlow Nocturne: Android redesign review

The starting point was the [Studio application](UI_REDESIGN_REPORT.md),
not a new project. The practice screen now gives the eye one place to
look: the meeting point of pitch, label and key. Try the same phrase in
Learn and Concert. The music, timing and evaluation should not change.

## Student experience

| Where | What changed | What still drives it |
| --- | --- | --- |
| Setup and Home | An indigo sky behind the featured piece, one violet primary action and a floating dock or landscape rail | The opening phrase, local study plan, current piece and real checkpoint |
| Learn and Library | A connected path, compact rows, individual covers, outlined search and filters | Lesson prerequisites, today's drill, favorites, curriculum and imported pieces |
| Piece details and input | Part and bar selection, demo, concise connection state, Touch and microphone guidance | The selected score, real device state, channel and permission checks |
| Import and correction | Format-specific actions, score review and explicit correction before saving | Existing MIDI, MusicXML/MXL, printed PDF, opt-in recognition and PCM melody paths |
| Practice | Full-width instrument, local targets, readable hand cues and a control sheet with a silent preview | The existing evaluator, held keys, score, tempo map, active range, transport and input route |
| Results and Progress | Attempt feedback, retry actions and week/month views | Earned accuracy and time, missed notes, completion, adaptive suggestions and saved history |

The [design system](KEYFLOW_NEW_DESIGN_SYSTEM.md) describes the reference
material, palette and accessibility choices. React Native Paper supplies
Material 3 text fields, switches and icon actions with KeyFlow's bundled
Manrope and Lucide icons. The primary button, artwork, player and sheet
keep their own layouts. No online font, image or renderer is required.
The existing Kotlin, SQLite, optional sync and recognition boundaries
remain in place.

## Follow one phrase

1. Select Touch and start **Wait for Me** in Learn. The note names
   include octaves even if key labels are off. The right-hand C4 stops
   at the line. The field behind it contains no pitch strips, bar rules,
   target rectangles or horizon grid.
2. Switch to **Concert** in the toolbar. In a fresh profile this is
   Stardust over Ember Studio. Try D4 while C4 is waiting. The lesson
   corrects the pitch without firing a successful effect. Play C4.
   Its surface gives way to a plume while D4 becomes available.
3. In **Practice controls > Visualizer**, choose Aurora Dream. Under
   **Advanced**, choose Plasma in Notes, Fluid in Particles and Fluid
   Dream with a Gold rail in Scene. Replay the miniature keyboard. It
   grades no student input. Apply and resume at D4, then change just
   the material and background. **Minimal Black** removes the scenery.
4. In a multi-bar piece, pause and tap the **Playback** timeline,
   confirm the new bar and resume there. This is a seek, not a new
   attempt. Changing a lesson option such as Continuous Play instead
   shows **Apply and restart**. Missing timed notes is not a success.

## What to look for on the piano

Compare **Classic Studio**, **Cinematic Concert** and **Minimal** at
the same waiting pitch. The material and scenery can change, but the
tiles must stay straight. The target, key position and grade should not change.
Look for a narrow contact line, ivory front walls, elevated ebony caps
with rounded shadows, and the reflected edge on the cabinet. The wakes
fade to transparency rather than ending in a rectangular band.

Press C4 and then C-sharp 4. The pressed cap should cover part of its
front wall and uncover it again on release. A wrong key still moves
but cannot disintegrate a tile. A strict chord needs all its voices
and sufficient hold time before the edge lights up. Watch a long
note against a short one: the body stays intact above the rail and
each lane loses only the portion entering the keys. Releasing a note
with the pedal down should lift the cap while the note continues to
sound. The note-on, evaluation and sound lifetime are separate events.

The [visualizer engine](KEYFLOW_VISUALIZER_ENGINE.md) describes the
shared timing and note geometry. See [motion and performance](KEYFLOW_ANIMATION_PERFORMANCE.md)
for quality settings, measurement definitions and limitations.

## Developer instrument

In **Settings > Developer tools** on a debug build, choose **Fake MIDI**
and connect. The monitor separates received events from sent packets.
Velocity stays above the scrolling controls. Start the phrase and close
**Inspector** without disconnecting. Reopen it for pads, sequences, raw
note controls, pedal and bend. **Event history** has its own disclosure.
The lab never saves a student result. [Android Virtual MIDI](MIDI_LAB.md)
is a different route: Fake MIDI alone cannot establish Android port delivery.

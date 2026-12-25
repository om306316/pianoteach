# KeyFlow

An Android piano teacher for personal use with a 61-key keyboard and a
landscape tablet on a music stand. Portrait phones and resizable windows
must remain usable. Show connection state and controls outside the tiles,
keep the player awake and align notes to keys after every resize.
The first useful outcome is learning a phrase from the student's music, not
viewing a catalog. Every exercise must be playable offline without an account.

## User journeys and acceptance

- Choose experience, goals, input and pace. Start a short original lesson or
  return to a saved measure. No permission prompt until the related action.
- Open a USB MIDI keyboard, see its true state and test press, release,
  simultaneous notes, pedal and unplug. Bluetooth and single-note microphone
  input have their own capabilities and limitations. Touch is an explicit
  instrument, never proof of a physical connection.
- In **Wait for Me**, C4 stops at the strike line. Only a matching input
  unlocks D4. A wrong note highlights the mistake, not a completed event.
  A chord needs its remaining members. A strict hold needs sustained input.
  Switch to Continuous Play to rehearse in time, slow down, isolate hands,
  repeat measures or change the score/keyboard view.
- Pick a locally owned MIDI, MusicXML, PDF or supported recording. Show the
  source, limits and errors; never substitute sample notes for bad input. For
  printed scores, preview pages locally and explicitly opt into processing by
  a user-controlled recognizer. Compare notation to the original, correct
  interpretation and save only after review. Never infer quality from success.
- Get timing, hand, chord and pitch feedback based on actual attempts.
  Practice a specific weak passage. Return after closing the app, favorite or
  delete material and control any synchronization.

## Boundaries

Android only. No scraping, DRM extraction, generic OCR, recognition accuracy
claims from synthetic fixtures, microphone chord claims, background listening
or required subscription. No licensed catalog or external AI scoring.
Student music and recordings stay private. The student is responsible for
having rights to use the material. Opt-in progress sync is separate from OMR.
No remote credentials, service-role keys or raw audio in source or logs.

The keyboard is the primary input. Target 60 fps, MIDI feedback under 30 ms
and microphone feedback under 250 ms on suitable devices. Measure distributions
on hardware before promising those targets. Correct musical structure, timing
and usable recovery take precedence over decoration.

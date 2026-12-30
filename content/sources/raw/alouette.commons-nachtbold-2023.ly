\version "2.22.1"
\language "deutsch"
\paper {
	#(define fonts
		(set-global-fonts
			#:roman "Adobe Caslon Pro"
		))
}
\header {

	title = "Alouette"
	composer = "Traditional"
	tagline = "Public Domain"
}
\score {
	\midi {
		\tempo 4 = 150
	}
	\layout { }
	\new Staff \with {midiInstrument = "Marimba"} {
		\relative {
			\clef "treble"
			\time 4/4
			\key g \major
				g'4. a8 h4 h a8 g a h g4 d
				g4. a8 h4 h a8 g a h g2 \break
				g8 g g g g h d4
				d8 e d c h a g4 \break
				d'8 d d4 d,8 d d4
				d'8 d d4 d,8 d d4
				d' c h a \break
				g4. a8 h4 h a8 g a h g4 d
				g4. a8 h4 h a8 g a h g2 \bar "|."
		}
	}
}

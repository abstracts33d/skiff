# FM1 Perf: the gesture contract in Bitwig

`fm1-perf.control.js` is a Bitwig Studio controller script that binds the Felucca firmware's GESTURE OUT CC contract
([docs/GESTURE_OUT.md](../../docs/GESTURE_OUT.md)) to a six track bank, one pinned FX device and one pinned drum
device. Written against Bitwig 6.1.4 on Linux, `loadAPI(18)`, no dependencies.

## Install

Copy the script into one of the two folders Bitwig scans on Linux, then rescan from the Controllers panel or restart
Bitwig:

| Folder | What it is |
|---|---|
| `~/Bitwig Studio/Controller Scripts/` | the user library's script folder, default location |
| `~/.BitwigStudio/Controller Scripts/` | the settings folder's script folder |

Dashboard > Settings > Locations names the user library actually in use; if it was moved, use that folder's
`Controller Scripts`. A subfolder is fine: `Controller Scripts/s33d/FM1 Perf/fm1-perf.control.js`.

```
install -D fm1-perf.control.js ~/"Bitwig Studio/Controller Scripts/s33d/FM1 Perf/fm1-perf.control.js"
```

## Add the controller

1. Dashboard > Settings > Controllers > Add controller.
2. Vendor `s33d`, product `FM1 Perf`, Add.
3. Set both ports to `Felucca`: input `Felucca`, output `Felucca`. The script also declares a name based discovery
   pair, so a connected Felucca is usually picked up with no manual port choice.
4. The device's MENU > MIDI > GESTURE OUT must be CH 14, or the script's `Gesture channel` preference must match
   whatever the device is set to.
5. The mixer bindings assume MENU > MIDI > T1-T6 CHANNEL at its factory default, track *n* on CH *n*. A rebound track
   channel misroutes silently: its CC 7/10/91/93/94 land on whichever of the six tracks the new channel numbers, or
   nowhere above CH 6.

## Preferences

In the controller's panel (Settings > Controllers > FM1 Perf):

| Setting | Category | Default | What it does |
|---|---|---|---|
| Gesture channel | Gesture | 14 | the channel the contract's CCs arrive on, `OFF` or 1-16 |
| Pot sweep | Pots | 128 detents | how many POTS detents a full sweep of the target takes, 64/128/256 |
| Pot acceleration | Pots | Medium | gain on fast turns: Off, Gentle, Medium, Strong |
| FX routing | Perf FX | Remote pages | `Remote pages` binds the FX blocks to the pinned device, `User controls` routes them to 22 user controls you map once |
| FX switches A (CC 20-27) | Perf FX | 1 | which remote page of the pinned device block A uses |
| FX switches B (CC 34-39) | Perf FX | 2 | same, block B |
| FX macros and throws (CC 47-54) | Perf FX | 3 | same, block C |

`OFF` matches the device's own GESTURE OUT OFF: the gesture branch listens nowhere, and the mixer CCs on channels 1-6
keep working.

Setting the gesture channel to 1-6 makes that channel's mixer CCs unreachable: the gesture branch is tested first, so
CC 7/10/91/93/94 on that channel are swallowed. Keep the gesture channel at 7-16.

## The two pinned devices

The script creates two named cursors so they can be pinned in the GUI and stop following the selection:

| Cursor | Name in the GUI | Point it at |
|---|---|---|
| `Perf FX` | FM1 Perf FX | the first device of your performance FX chain |
| `Perf drum` | FM1 Perf drum | the drum machine whose pads the lane mutes should hit |

Pinning is done from the script's own settings (Bitwig offers no reliable pin UI for a script's cursors). Settings >
Controllers > FM1 Perf > Pinning has three buttons:

1. Select the FX chain device in the device panel, press **Pin FX**. A popup confirms.
2. Select the drum machine, press **Pin drum**. A popup confirms.
3. **Unpin both** frees the cursors to follow the selection again.

Pinned cursors stay put across track selection: the gestures keep hitting the performance chain while you work on
other tracks. Both cursors still work unpinned, they just follow whatever device is selected.

## The FX chain's remote pages

With `FX routing = Remote pages`, the first device of the pinned chain must expose three remote control pages in this
order. Add them in the device's Remote Controls editor and map each slot to whatever parameter that gesture should
drive.

Page 1, "switches A":

| Remote | CC | Gesture |
|---|---|---|
| 1 | 20 | repeat 1/2 |
| 2 | 21 | repeat 1/4 |
| 3 | 22 | repeat 1/6 |
| 4 | 23 | repeat 1/8 |
| 5 | 24 | repeat 1/16 |
| 6 | 25 | repeat 1/32 |
| 7 | 26 | reverse |
| 8 | 27 | tape stop |

Page 2, "switches B" (remotes 7 and 8 unused):

| Remote | CC | Gesture |
|---|---|---|
| 1 | 34 | LPF |
| 2 | 35 | HPF |
| 3 | 36 | gate 1/16 |
| 4 | 37 | gate 1/8 |
| 5 | 38 | echo throw |
| 6 | 39 | crush |

Page 3, "macros and throws":

| Remote | CC | Gesture | Range |
|---|---|---|---|
| 1 | 47 | macro FILTER | bipolar, 64 is centre |
| 2 | 48 | macro CRUSH | 0-127 |
| 3 | 49 | macro THROW | 0-127 |
| 4 | 50 | macro DEPTH | 0-127 |
| 5 | 51 | PERFORM throw 1 | 64 is rest |
| 6 | 52 | PERFORM throw 2 | 64 is rest |
| 7 | 53 | PERFORM throw 3 | 64 is rest |
| 8 | 54 | PERFORM throw 4 | 64 is rest |

A switch writes the remote at 0.0 released and 1.0 engaged, so a remote mapped to an on/off parameter works as a
latch and a remote mapped to a continuous parameter jumps between its ends. Values are 7 bit: 127 is exactly full,
and 64 lands at 0.504, half a step above centre. Nothing centres exactly on a 7 bit CC.

If the chain's pages are in another order, change the three page settings instead of rearranging the chain.

## Binding table

| CC | Channel | Target | Kind |
|---|---|---|---|
| 28-33 | gesture | tracks 1-6 mute, absolute | automatic |
| 41-46 | gesture | tracks 1-6 solo, absolute, additive | automatic |
| 7 | 1-6 | that track's volume | automatic |
| 10 | 1-6 | that track's pan | automatic |
| 91/93/94 | 1-6 | that track's sends 1/2/3 | automatic |
| 73/75/72/74/71/5 | 1-6 | that track's synth: remotes 1-6 of its page named `FM1` (attack, decay, release, brightness, resonance, glide) | needs the FM1 page |
| 56-63 | gesture | pinned drum device, pads 1-8 mute | automatic, to verify |
| 20-27 | gesture | pinned FX device, page 1 remotes 1-8 | needs the page layout above |
| 34-39 | gesture | pinned FX device, page 2 remotes 1-6 | needs the page layout above |
| 47-54 | gesture | pinned FX device, page 3 remotes 1-8 | needs the page layout above |
| 40 | gesture | fill, printed to the console | not bound |
| 55 | gesture | scene index, printed to the console | not bound |
| 64-79 | gesture | POTS banks F1-F4, 16 relative user controls `Pot F1.1` to `Pot F4.4` | map once |
| 80-87 | gesture | POTS banks A1-A2, remotes 1-8 of the selected device's selected remote page | automatic |
| 88-95 | gesture | POTS banks A3-A4, remotes 1-8 of the page after it | automatic |
| 19 | gesture | the device's selected track, selects the matching Bitwig track | automatic |
| 17 | gesture | SELECT on an AUTO bank, steps the selected device's remote page | automatic |
| 18 | gesture | PRESETS on a POTS bank, browses the selected device's presets (commit on a ~0.6 s rest) | automatic, to verify |

The six tracks are the first six of the main track bank: top level tracks in project order, effect and master tracks
excluded. Mute and solo are written as state, never toggled, so the device and Bitwig cannot drift apart. Solo uses
the plain additive write, not the exclusive behaviour that follows the solo preference.

Switch `FX routing` to `User controls` and the three FX blocks go to 22 user controls instead, labelled `CC 20 repeat
1/2` through `CC 54 throw 4`. Map each once by right clicking the target parameter, Learn controller assignment, and
tapping the gesture on the device. Mutes, solos and mixer CCs stay hard bound either way.

The FM-1's note, aftertouch and pitch bend messages arrive as seven selectable note inputs: `FM1 T1` to `FM1 T6`
(one per track channel, pick them in each Bitwig track's input chooser for fixed multitimbral routing) and `FM1 all`
(every channel merged, for sketching on whatever track is armed). The CCs are read by the script either way.

## The sound CCs: the DAW follows the groovebox

Beyond the mixer five, Skiff sends each track's sound parameters as CCs on the track's channel
(`firmware/src/midi_control.c` MIDI_CC_MAP): attack 73, decay 75, release 72, brightness 74, resonance 71, glide 5.
Live knob turns send them with MENU > MIDI > CC OUT on; **sequenced p-locks and automation send them only on EXT
tracks** (`seq.c`), and an EXT track makes no local sound - that is the "groovebox sequences, laptop sounds" mode:
set the track's engine to EXT and everything it sequences lands in Bitwig.

The script routes the six onto remotes 1-6 of the track's first instrument's remote page **named `FM1`**, in the
order above. Author that page once per synth (point attack at the synth's amp attack, brightness at its cutoff, and
so on) and p-locked sweeps on the device move the synth, preset by preset. A track whose instrument has no `FM1`
page falls back to user controls (`T1 attack (CC 73)` .. `T6 glide (CC 5)`, 36 of them) and the console says so
once; the `Track CC routing` preference forces the user-control route for everything.

## Clock

A controller script cannot configure Bitwig's clock output. Enable it by hand: Dashboard > Settings > Synchronization,
find the `Felucca` MIDI output, and turn on Clock (and Start/Stop if the device should follow transport).

## Test sequence

Open the script console first (the controller entry in Settings > Controllers has a console button; it prints
`FM1 Perf ready, gesture channel 14` on load).

| Step | On the device | Expected in Bitwig |
|---|---|---|
| 1 | hold the FX layer, tap MUTE track 1 | track 1 mutes, tap again unmutes |
| 2 | tap MUTE tracks 2-6 | tracks 2-6 mute one by one |
| 3 | tap SOLO track 2, then SOLO track 3 | both tracks solo at once, nothing exclusive |
| 4 | tap REPEAT 1/8 | page 1 remote 4 of the pinned FX device goes to full |
| 5 | release it | that remote returns to zero |
| 6 | tap LPF | page 2 remote 1 goes to full |
| 7 | turn the FX macro KNOB 1 | page 3 remote 1 sweeps |
| 8 | move PERFORM throw 1 | page 3 remote 5 sweeps, rest sits mid |
| 9 | mute drum lane 1 on a drum track | pad 1 of the pinned drum device mutes |
| 10 | move a track's volume on the device | that track's fader moves |
| 11 | tap FILL | the console prints `FM1 Perf: fill on, no binding` |
| 12 | recall a scene | the console prints `FM1 Perf: scene N, no binding` |

Replug the device or restart Bitwig and the device resends the whole contract (the firmware's resync on host
connect), so Bitwig lands on the device's current state with no manual sync.

## To verify on the running host

None of this could be tested against Bitwig while the script was written. These are the calls to check first, each
marked `VERIFY` in the source:

| What | Risk | If it fails |
|---|---|---|
| `pageNames()` observer reporting a string array | the page index would not be re-applied when the pinned device changes | set the page by hand in the device, the page settings become advisory |
| `DrumPad.mute()` on `createDrumPadBank(8)` items | drum lane mutes CC 56-63 | already guarded: the script catches, prints once and disables those CCs, nothing else breaks |
| `solo().set()` being additive | solo could act exclusive if the host routes it through the solo preference | use `toggleUsingPreferences()` or its inverse, depending on what is observed |

The three page cursors carry distinct names, which is the documented way each keeps its own page selection rather
than following the device's. Watch them anyway on the first run: if blocks B and C follow block A's page, set
`FX routing` to `User controls` and map the 22 controls once.

Also unverified: which of the two install folders this Bitwig install scans, and the exact console button location.
Both are cosmetic, not behavioural.

The CC dispatch itself (channel routing, every CC in the table, the user control fallback, the channel setting
change, `OFF`, and the note input masks) was exercised against a stub host, and the file passes `node --check`.

## POTS banks (HYP_LAYOUT firmware)

The firmware's POTS pages ([docs/GESTURE_OUT.md](../../docs/GESTURE_OUT.md), POTS section) are eight banks of four
assignable knobs, reached with a double tap of GLO (first lands FREE 1, another double tap flips to AUTO 1). They
send relative CCs 64-95 on the gesture channel, raw encoder detents in two's complement; the script decodes them and
moves targets with `inc`, so a pot picks up wherever its target sits: no takeover, no jumps.

The FREE banks F1-F4 (CC 64-79) land on 16 user controls, `Pot F1.1` to `Pot F4.4` (bank.knob, matching the device's
cards). Map one by right-clicking the Bitwig parameter, Learn controller assignment, and turning the pot. The
crossfader rig's macro belongs here: map it to `Pot F1.1` and it is the crossfader from any state, for good.

The AUTO banks A1-A4 (CC 80-95) are the automap: A1+A2 drive remotes 1-8 of whatever device is selected in Bitwig,
on its selected remote page; A3+A4 drive the page after it, so two curated pages sit under the hands at once.
Nothing to map, and it follows the selection even while the Perf FX and drum cursors stay pinned. On an AUTO bank
the device's SELECT knob steps the remote page (CC 17) and the PRESETS knob browses the device's presets (CC 18,
committed when the knob rests). CC 19 carries the device's selected track, so ALGORITHM on the unit moves Bitwig's
selection, the keys' channel and the automap together.

Two preferences make the feel. `Pot sweep` is the base resolution: a full sweep of the target takes 64, 128 or 256
detents. `Pot acceleration` multiplies fast turns (CCs arriving close together): a slow turn keeps single-detent
precision, a flick crosses the whole range in under a physical turn. The firmware sends plain detents with no
acceleration of its own, so the feel lives entirely here.

## Spare knobs (T6)

With the preference `T6 knobs = Assignable` (Gesture category), track 6's five MIXER-page knobs stop driving its
mixer and become five always-active user controls, `Spare 1 (T6 LEVEL)` to `Spare 5 (T6 send 3)`. Map any Bitwig
parameter to one by right-clicking it, Learn controller assignment, and turning the knob (device: select T6,
GLO MIXER page). Absolute knobs that stay where you leave them - crossfaders, looper feedback, anything. Track 6's
real mixer is then reachable only from Bitwig; flip the preference back any time.

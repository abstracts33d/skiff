# GESTURE OUT: the gesture CC contract

MENU › MIDI › GESTURE OUT (`firmware/src/gesture_out.c`/`.h`) sends the FX layer's effects, the six tracks' MUTE and
SOLO, FILL, the drum lanes, PERFORM's throws and the current scene as MIDI CC, each a fixed id on one dedicated
channel. CH 14 out of the box (a byte of 0 in storage, unset: a fresh unit or one upgraded from a record that never
had this setting, reads as CH 14); set OFF to silence it, or CH 1-16 explicit (17 or anything past 16 in storage is
OFF, same as the menu's own OFF).

## The CC contract

CC = 20 + id. One array index per id, never a switch and a value on the same one.

| CC | Id | What | Kind |
|---|---|---|---|
| 20 | GO_RPT12 | REPEAT 1/2 | switch |
| 21 | GO_RPT14 | REPEAT 1/4 | switch |
| 22 | GO_RPT16R | REPEAT 1/6 | switch |
| 23 | GO_RPT18 | REPEAT 1/8 | switch |
| 24 | GO_RPT116 | REPEAT 1/16 | switch |
| 25 | GO_RPT132 | REPEAT 1/32 | switch |
| 26 | GO_REVERSE | REVERSE | switch |
| 27 | GO_TAPESTOP | TAPE STOP | switch |
| 28-33 | GO_MUTE1-6 | tracks 1-6's MUTE | switch |
| 34 | GO_LPF | LPF | switch |
| 35 | GO_HPF | HPF | switch |
| 36 | GO_GATE16 | GATE 1/16 | switch |
| 37 | GO_GATE8 | GATE 1/8 | switch |
| 38 | GO_ECHOTHROW | ECHO THROW | switch |
| 39 | GO_CRUSH | CRUSH | switch |
| 40 | GO_FILL | FILL | switch |
| 41-46 | GO_SOLO1-6 | tracks 1-6's SOLO | switch |
| 47-50 | GO_MACRO1-4 | the FX layer's macros: FILTER, CRUSH, THROW, DEPTH | value |
| 51-54 | GO_THROW1-4 | PERFORM's four throws | value |
| 55 | GO_SCENE | the recalled scene (0-based) | value |
| 56-63 | GO_LANE1-8 | the selected track's drum lanes' MUTE | switch |

A switch sends 127 engaged, 0 released. A value sends 0-127 (`GO_THROW1-4`: a gauge centred on 64, +-63 each way, as
the card draws it; `GO_SCENE`: nothing while no scene is recalled or stored yet).

## Emission

Every main-loop pass (`ui_layer.c layer_keys`) calls `go_switch`/`go_value` for every id with its current value; each
call is deduped against the last value actually sent for that id (`go_state[]`, "last sent + 1", 0 = never sent), so a
steady gesture costs nothing and a change sends exactly one CC.

The dedup state commits only when the packet is actually queued (`mo_put`, `usb.c`, returns non-zero): a ring-full
drop (`mo_put` returns 0) leaves the id able to re-emit on the next pass instead of marking itself sent for a CC that
never left the device.

**Full-state resync.** Two cases get the whole contract resent, not just what changes after them:

- **A host connects** (`usb.c`'s SET_CONFIGURATION: a cold boot, a replug, a host waking up, a DAW restarting):
  `go_resync_req` is set from that ISR context and consumed at the top of the next `layer_keys` pass, which zeroes
  `go_state` so every id looks unsent and resends. Needed because `mo_put` reports success even while no host is
  configured (the packet is silently dropped), so a gesture that happened with nobody listening would otherwise
  commit as sent and never reach the host that connects afterward. SET_CONFIGURATION re-issued while already
  configured just re-arms it: one more full dump, harmless.
- **The channel goes from OFF to CH n:** the OFF guard returns before any `go_state` write, so an id that never
  changed while OFF stays deduped against its last real send and would not resend on its own; `menu_items.c`'s
  `menu_put` calls `go_resync` directly on this transition (main-loop context, no flag needed) so the newly-listening
  channel gets every id, not only the ones that happened to change while OFF.

OFF only silences the CC out; the gesture itself still acts (a mute still mutes).

## HYP_LAYOUT

`HYP_LAYOUT=1` (`BUILDING.md`) replaces the FX layer's 14-key map with the HYP-1 firmware's 27-key one, identity by
position with this contract (`ui_layer.c GO_OF_PF`, `perform.c perf_key`): white keys F3-D4 the six REPEAT rates (1/2
1/4 1/6 1/8 1/16 1/32), E4 REVERSE, F4 TAPE STOP, G4-E5 the six tracks' MUTE, F5 LPF, G5 HPF; black keys F#3 GATE
1/16, G#3 GATE 1/8, A#3 ECHO THROW, C#4 CRUSH, D#4 FILL, F#4-F#5 the six tracks' SOLO. ECHO THROW and CRUSH push their
macro (KNOB 3 / 2) while held, at a fixed depth, and leave the knob itself untouched.

SAVE held while the FX layer is open is the latch: what is tapped while SAVE is held stays on when SAVE and the layer
both let go, and its own next tap alone turns it off (`perform.c perf_latch_on`).

The default build (`HYP_LAYOUT=0`) keeps Skiff's own 14-key FX map; [README.md](../README.md)'s "The FX layer's keys"
table describes that map only, not the HYP-1 one above.

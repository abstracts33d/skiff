/* SPDX-License-Identifier: GPL-3.0-only */
/* Gesture CC out: the CC contract, its emission semantics and the resync behaviour - docs/GESTURE_OUT.md */
#include "gesture_out.h"

#ifdef GO_TEST
#define GO_SECTION
#else
#define GO_SECTION __attribute__((section(".pool")))   /* main-loop-only state, off the ISR's merged globals (bank.c,
                                                          * motion.c, launch.c) */
/* MENU > MIDI > GESTURE OUT (ui.c GO_CH_BYTE, menu_items.c MI_GESTURE: favorites.factory[14][30], read here as
 * MSET(14, 30) - ui.c's named macro isn't in scope yet, this file sits before it in the unity build, as seq.c's own
 * MSET(1, 1) does for AUTO CHANNEL): stored 0 = unset, the default (every zeroed row: a fresh unit, and an upgrade
 * from an already-marked Skiff record, since nothing ever wrote this byte before) -> CH 14; 1..16 an explicit
 * channel; 17 an explicit OFF (the menu's own way to turn it off, so OFF survives a reload as OFF, not as "unset");
 * 18..255 (corrupt flash) -> OFF, same as 17, via mset_ch's clamp */
uint32_t go_channel(void) { uint32_t b = MSET(14, 30); return b == 0u ? 14u : mset_ch(b); }
#define GO_CH() go_channel()
/* usb.c's mo ring takes events from three producers (the audio ISR, TIMER5 outside a render, the main loop with IRQs
 * off); go_switch/go_value are the main loop's, as midi_learn.c cc_knob. fm1_irq_off()/fm1_irq_on() (fm1_irq.h) is a
 * plain cli/sti, not a nesting counter, and fm1_flash.h's irq_save/irq_restore is the same thing behind a value that
 * is never really saved (irq_save returns 0 always, irq_restore ignores its argument) - neither is safe to call with
 * IRQs already off, so this stays main-loop-only: a future ISR hook (perform.c perf_held) must defer into the main
 * loop first, never call go_switch/go_value from the ISR itself */
/* 1 queued, 0 the ring was full (mo_put, usb.c): the caller commits go_state only on 1, so a drop never marks an id
 * sent */
static int go_emit(uint32_t ch, uint32_t cc, uint32_t v)
{
    int ok;
    fm1_irq_off();
    ok = mo_put(0x0Bu | (0xB0u | ((ch - 1u) & 15u)) << 8 | cc << 16 | v << 24, mo.now);
    fm1_irq_on();
    return ok;
}
#define GO_EMIT(ch, cc, v) go_emit((ch), (cc), (v))
#endif

/* last sent + 1 per id; 0 = never sent. A switch stores on+1 (1 or 2), a value stores v+1 (1..128): both fit a uint8_t
 * (0..255) with room to spare, so the top of the value range (v = 127 -> stored 128) dedups the same as any other -
 * one array, since an id is a switch or a value, never both */
static uint8_t go_state[GO_N] GO_SECTION;
/* (the fork) the selected track's slot, the same stored-value+1 scheme: sel (0..5) + 1, 0 = never sent */
static uint8_t go_track_state GO_SECTION;

void go_resync(void)
{
    uint32_t i;                                     /* the tree is freestanding (libc.c): no <string.h>, a plain loop */
    for (i = 0; i < GO_N; i++)
        go_state[i] = 0;
    go_track_state = 0;                             /* (the fork) the connect burst carries the track too */
}

void go_switch(uint32_t id, uint32_t on)
{
    uint32_t ch = GO_CH();          /* one read: the guard and the emit see the same channel */
    if (id >= GO_N || !ch)
        return;
    on = on ? 1u : 0u;
    if (go_state[id] == on + 1u)
        return;
    if (GO_EMIT(ch, GO_CC_BASE + id, on ? 127u : 0u))
        go_state[id] = (uint8_t)(on + 1u);     /* committed only on a delivered packet: a dropped one (the ring full)
                                                 * re-emits next call instead of marking itself sent */
}

void go_value(uint32_t id, uint32_t v)
{
    uint32_t ch = GO_CH();          /* one read: the guard and the emit see the same channel */
    if (id >= GO_N || !ch)
        return;
    v = v > 127u ? 127u : v;
    if (go_state[id] == v + 1u)
        return;
    if (GO_EMIT(ch, GO_CC_BASE + id, v))
        go_state[id] = (uint8_t)(v + 1u);
}

/* (the fork) the selected track, GO_CC_TRACK: the main-loop poll (ui_layer.c layer_keys) hands song.sel in every
 * pass (this file sits before seq.c in the unity build, so song is not in scope here), and one emission path covers
 * ALGORITHM, a project load and MIDI SEL alike. Deduped and committed on a delivered packet, as go_value */
void go_track(uint32_t sel)
{
    uint32_t ch = GO_CH();          /* one read: the guard and the emit see the same channel */
    if (!ch)
        return;
    sel = sel > 127u ? 127u : sel;
    if (go_track_state == sel + 1u)
        return;
    if (GO_EMIT(ch, GO_CC_TRACK, sel))
        go_track_state = (uint8_t)(sel + 1u);
}

/* (the fork) POTS' relative pots: the detents turned since the last main-loop pass, as a knob's panel_enc gives them
 * (ui_input.c, one read a pass: a fast turn's detents arrive summed, and go out as one CC). Two's complement, the
 * encoding REMOTE already reads on the way in (midi_control.c midi_event: d2 < 64 that many clicks right, else
 * d2 - 128 left), so a host template written for one direction reads the other. 0 and 64 say nothing, so a still
 * knob sends nothing and a turn is never swallowed. No dedup and no go_state: a relative CC has no value to be
 * deduped against, and nothing for go_resync to resend. A drop (the ring full, GO_EMIT 0) loses that detent rather
 * than re-sending it later, where it would land on top of the turns that followed. go_rel_cc is the same event by
 * bare CC number: the host-page step (GO_CC_PAGE) SELECT feeds on an AUTO bank rides it too (ui_input.c) */
void go_rel_cc(uint32_t cc, int32_t d)
{
    uint32_t ch = GO_CH();          /* one read: the guard and the emit see the same channel */
    if (!ch || !d)
        return;
    d = d > 63 ? 63 : d < -63 ? -63 : d;
    (void)GO_EMIT(ch, cc, (uint32_t)d & 0x7Fu);
}

void go_rel(uint32_t i, int32_t d)
{
    if (i >= GO_REL_N)              /* the pots' own range check; go_rel_cc carries the encoding */
        return;
    go_rel_cc(GO_REL_BASE + i, d);
}

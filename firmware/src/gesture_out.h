/* SPDX-License-Identifier: GPL-3.0-only */
#pragma once
#include <stdint.h>

/* Gesture ids: contract order, CC = GO_CC_BASE + id - docs/GESTURE_OUT.md has the full table. */
enum {
    GO_RPT12, GO_RPT14, GO_RPT16R, GO_RPT18, GO_RPT116, GO_RPT132,   /* 0-5  CC 20-25 */
    GO_REVERSE, GO_TAPESTOP,                                          /* 6-7  CC 26-27 */
    GO_MUTE1, GO_MUTE2, GO_MUTE3, GO_MUTE4, GO_MUTE5, GO_MUTE6,       /* 8-13 CC 28-33 */
    GO_LPF, GO_HPF,                                                   /* 14-15 CC 34-35 */
    GO_GATE16, GO_GATE8, GO_ECHOTHROW, GO_CRUSH, GO_FILL,             /* 16-20 CC 36-40 */
    GO_SOLO1, GO_SOLO2, GO_SOLO3, GO_SOLO4, GO_SOLO5, GO_SOLO6,       /* 21-26 CC 41-46 */
    GO_MACRO1, GO_MACRO2, GO_MACRO3, GO_MACRO4,                       /* 27-30 CC 47-50 */
    GO_THROW1, GO_THROW2, GO_THROW3, GO_THROW4,                       /* 31-34 CC 51-54 */
    GO_SCENE,                                                         /* 35    CC 55 */
    GO_LANE1, GO_LANE2, GO_LANE3, GO_LANE4,                           /* 36-39 CC 56-59 */
    GO_LANE5, GO_LANE6, GO_LANE7, GO_LANE8,                           /* 40-43 CC 60-63 */
    GO_N
};
#define GO_CC_BASE 20u

/* (the fork) the host's remote-page step, relative two's complement as the pots (go_rel_cc): SELECT's detents on an
 * AUTO bank (params.c POTS_AUTO; ui_input.c select_turn) leave here instead of walking PAGES. An event: no state,
 * no dedup, nothing in go_resync */
#define GO_CC_PAGE 17u
/* (the fork) the host's preset browse, the same relative event: PRESETS' detents on any POTS bank (ui_input.c
 * presets_turn) leave here instead of loading a track sound */
#define GO_CC_PRESET 18u

/* (the fork) the selected track out, CC 19 with song.sel (0..5): CC = GO_CC_BASE + id is fully allocated, so this is
 * no GO id - its own slot beside go_state, deduped the same way and cleared by go_resync, so the connect burst
 * carries the track too. It sits just under the contract's range */
#define GO_CC_TRACK 19u
_Static_assert(GO_CC_TRACK < GO_CC_BASE, "the track CC sits under the contract's ids");

/* (the fork) POTS: eight pages of four assignable knobs, CC GO_REL_BASE + page * 4 + knob (64..95). Relative, so
 * these carry no state: no dedup, no go_state slot, nothing for go_resync to resend - a detent is an event, and an
 * event missed is gone. They sit above the contract's own ids and below CC 96 (the channel-mode numbers) */
#define GO_REL_BASE 64u
#define GO_REL_N 32u
_Static_assert(GO_CC_BASE + GO_N <= GO_REL_BASE, "the relative range starts past the contract's last id");
_Static_assert(GO_REL_BASE + GO_REL_N <= 96u, "the relative range ends before the channel-mode CCs");

/* Main loop only (as midi_learn.c cc_knob): GO_EMIT guards mo_put with fm1_irq_off()/fm1_irq_on(), and the HAL has no
 * real nesting-safe variant (fm1_irq.h, fm1_flash.h irq_save/irq_restore: both plain cli/sti, no saved state) - a
 * caller that already has IRQs off (an ISR) would get them switched back on early. A hook on an ISR path (perform.c
 * perf_held) must defer into the main loop before calling these, not call them directly */
void go_switch(uint32_t id, uint32_t on);     /* 127 / 0, deduped per id */
void go_value(uint32_t id, uint32_t v);       /* continuous 0..127, deduped per id */
void go_track(uint32_t sel);                  /* (the fork) the selected track on GO_CC_TRACK, deduped */
void go_rel(uint32_t i, int32_t d);           /* (the fork) detents turned on relative pot i (0..GO_REL_N-1), two's
                                                 * complement: nothing deduped, nothing stored */
void go_rel_cc(uint32_t cc, int32_t d);       /* (the fork) the same event by bare CC number (GO_CC_PAGE ..) */
uint32_t go_channel(void);                     /* 0 = off, else 1..16 (from settings) */

void go_resync(void);                          /* main-loop context only: zero go_state, so the next poll's
                                                 * go_switch/go_value calls see nothing as already sent and resend
                                                 * everything (the full-state dump a fresh host needs) */
extern volatile uint8_t go_resync_req;          /* usb.c's own (the ISR context that can set it, on SET_CONFIGURATION;
                                                 * a build without gesture_out.c, e.g. hostsim's DSP-only render,
                                                 * still links): the main loop's poll (ui_layer.c layer_keys, the one
                                                 * pass every gesture id goes through) checks this at the top, clears
                                                 * it and calls go_resync - an ISR must not zero go_state itself
                                                 * (main-loop-owned, GO_SECTION). Re-issuing SET_CONFIGURATION while
                                                 * already configured just re-arms it: one more full dump, harmless */

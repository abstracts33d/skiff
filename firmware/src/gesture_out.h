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

/* Main loop only (as midi_learn.c cc_knob): GO_EMIT guards mo_put with fm1_irq_off()/fm1_irq_on(), and the HAL has no
 * real nesting-safe variant (fm1_irq.h, fm1_flash.h irq_save/irq_restore: both plain cli/sti, no saved state) - a
 * caller that already has IRQs off (an ISR) would get them switched back on early. A hook on an ISR path (perform.c
 * perf_held) must defer into the main loop before calling these, not call them directly */
void go_switch(uint32_t id, uint32_t on);     /* 127 / 0, deduped per id */
void go_value(uint32_t id, uint32_t v);       /* continuous 0..127, deduped per id */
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

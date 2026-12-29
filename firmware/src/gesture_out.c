/* SPDX-License-Identifier: GPL-3.0-only */
/* Gesture CC out. Spec: ai-projects specs/2026-12-29-fm1-skiff-performance-firmware.md */
#include "gesture_out.h"

#ifdef GO_TEST
#define GO_SECTION
#else
#define GO_SECTION __attribute__((section(".pool")))   /* main-loop-only state, off the ISR's merged globals (bank.c,
                                                          * motion.c, launch.c) */
uint32_t go_channel(void) { return 14u; }   /* Task 6 replaces this with the MSET read */
#define GO_CH() go_channel()
/* usb.c's mo ring takes events from three producers (the audio ISR, TIMER5 outside a render, the main loop with IRQs
 * off); go_switch/go_value are the main loop's, as midi_learn.c cc_knob. fm1_irq_off()/fm1_irq_on() (fm1_irq.h) is a
 * plain cli/sti, not a nesting counter, and fm1_flash.h's irq_save/irq_restore is the same thing behind a value that
 * is never really saved (irq_save returns 0 always, irq_restore ignores its argument) - neither is safe to call with
 * IRQs already off, so this stays main-loop-only: a future ISR hook (perform.c perf_held) must defer into the main
 * loop first, never call go_switch/go_value from the ISR itself */
#define GO_EMIT(cc, v) \
    do { \
        fm1_irq_off(); \
        (void)mo_put(0x0Bu | (0xB0u | ((GO_CH() - 1u) & 15u)) << 8 | (cc) << 16 | (v) << 24, mo.now); \
        fm1_irq_on(); \
    } while (0)
#endif

/* last sent + 1 per id; 0 = never sent. A switch stores on+1 (1 or 2), a value stores v+1 (1..128): both fit a uint8_t
 * (0..255) with room to spare, so the top of the value range (v = 127 -> stored 128) dedups the same as any other -
 * one array, since an id is a switch or a value, never both */
static uint8_t go_state[GO_N] GO_SECTION;

void go_switch(uint32_t id, uint32_t on)
{
    if (id >= GO_N || !GO_CH())
        return;
    on = on ? 1u : 0u;
    if (go_state[id] == on + 1u)
        return;
    go_state[id] = (uint8_t)(on + 1u);
    GO_EMIT(GO_CC_BASE + id, on ? 127u : 0u);
}

void go_value(uint32_t id, uint32_t v)
{
    if (id >= GO_N || !GO_CH())
        return;
    v = v > 127u ? 127u : v;
    if (go_state[id] == v + 1u)
        return;
    go_state[id] = (uint8_t)(v + 1u);
    GO_EMIT(GO_CC_BASE + id, v);
}

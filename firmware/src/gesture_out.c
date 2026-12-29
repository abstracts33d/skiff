/* Gesture CC out. Spec: ai-projects specs/2026-12-29-fm1-skiff-performance-firmware.md */
#include "gesture_out.h"

#ifndef GO_TEST
uint32_t go_channel(void) { return 14u; }   /* Task 6 replaces this with the MSET read */
#define GO_CH() go_channel()
#define GO_EMIT(cc, v) \
    (void)mo_put(0x0Bu | (0xB0u | ((GO_CH() - 1u) & 15u)) << 8 | (cc) << 16 | (v) << 24, mo.now)
#endif

/* last sent + 1 per id; 0 = never sent. A switch stores on+1 (1 or 2), a value stores v+1 (1..128): both fit a uint8_t
 * (0..255) with room to spare, so the top of the value range (v = 127 -> stored 128) dedups the same as any other -
 * one array, since an id is a switch or a value, never both */
static uint8_t go_state[GO_N];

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

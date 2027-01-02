/* SPDX-License-Identifier: GPL-3.0-only */
/* gesture_out.c: the CC contract (GO_CC_BASE + id), dedup per id (a switch's 127/0, a value's 0..127 incl. 127 itself),
 * channel 0 = nothing out. The GO_TEST seam: GO_EMIT/GO_CH redefined before the include, so this is the real state
 * machine, not a mock of it. GO_EMIT takes the channel go_switch/go_value already read (one GO_CH() per call, not
 * one for the guard and another for the emit): test_emit captures it too, so a channel change mid-test is visible.
 * test_emit returns 1 (queued) or 0 (test_emit_fail: as mo_put returns with the ring full); go_switch/go_value
 * commit go_state only on 1, so a 0 must leave the id able to re-emit next call */
#include <assert.h>
#include <stdint.h>
#include <stdio.h>

#define GO_TEST 1
static uint32_t cap_cc[64], cap_v[64], cap_ch[64], cap_n;
static int test_emit_fail;
static int test_emit(uint32_t ch, uint32_t cc, uint32_t v)
{
    if (test_emit_fail)
        return 0;
    cap_ch[cap_n] = ch; cap_cc[cap_n] = cc; cap_v[cap_n] = v; cap_n++;
    return 1;
}
static uint32_t test_ch = 14;
#define GO_EMIT(ch, cc, v) test_emit((ch), (cc), (v))
#define GO_CH() test_ch
#include "../firmware/src/gesture_out.c"

int main(void)
{
    /* switch: engage emits 127 on base+id, release emits 0, dedup repeats */
    go_switch(GO_MUTE1, 1);
    assert(cap_n == 1 && cap_cc[0] == 28 && cap_v[0] == 127 && cap_ch[0] == 14);
    go_switch(GO_MUTE1, 1);                  /* same state: nothing */
    assert(cap_n == 1);
    go_switch(GO_MUTE1, 0);
    assert(cap_n == 2 && cap_v[1] == 0);

    /* value: dedup equal values, pass changes */
    go_value(GO_MACRO1, 64);
    go_value(GO_MACRO1, 64);
    go_value(GO_MACRO1, 65);
    assert(cap_n == 4 && cap_cc[2] == 47 && cap_v[3] == 65);

    /* value: the top of the range (127) dedups too, no uint8_t wrap in the stored state */
    go_value(GO_MACRO2, 127);
    assert(cap_n == 5 && cap_v[4] == 127);
    go_value(GO_MACRO2, 127);
    assert(cap_n == 5);

    /* channel off: nothing emitted */
    test_ch = 0;
    go_switch(GO_FILL, 1);
    assert(cap_n == 5);

    /* the channel read once per call reaches the emit: a change shows up on the next event */
    test_ch = 5;
    go_switch(GO_TAPESTOP, 1);
    assert(cap_n == 6 && cap_ch[5] == 5 && cap_cc[5] == 27);
    test_ch = 14;

    /* contract spot checks: fill 40, solo6 46, scene 55, lane4 59 */
    go_switch(GO_FILL, 1);  assert(cap_cc[cap_n - 1] == 40);
    go_switch(GO_SOLO6, 1); assert(cap_cc[cap_n - 1] == 46);
    go_value(GO_SCENE, 7);  assert(cap_cc[cap_n - 1] == 55 && cap_v[cap_n - 1] == 7);
    go_switch(GO_LANE4, 1); assert(cap_cc[cap_n - 1] == 59);

    /* out-of-range id: ignored, nothing emitted */
    {
        uint32_t before = cap_n;
        go_switch(GO_N, 1);
        assert(cap_n == before);
        go_value(GO_N, 1);
        assert(cap_n == before);
    }

    /* a failing emit (the ring full: mo_put returns 0) leaves go_state uncommitted, so the next call re-emits the
     * same value instead of staying deduped against it */
    {
        uint32_t before = cap_n;
        test_emit_fail = 1;
        go_switch(GO_GATE16, 1);
        assert(cap_n == before);                /* dropped: nothing captured */
        test_emit_fail = 0;
        go_switch(GO_GATE16, 1);                 /* retried: not deduped against the drop */
        assert(cap_n == before + 1 && cap_cc[cap_n - 1] == GO_CC_BASE + GO_GATE16 && cap_v[cap_n - 1] == 127);
        go_switch(GO_GATE16, 1);                 /* now committed: the repeat dedups as usual */
        assert(cap_n == before + 1);
    }

    /* (the fork) go_rel: POTS' relative pots, CC GO_REL_BASE + i, two's complement, nothing deduped */
    {
        uint32_t before = cap_n;
        go_rel(0, 1);                            /* one detent right: CC 64, 1 */
        assert(cap_n == before + 1u && cap_cc[cap_n - 1u] == 64u && cap_v[cap_n - 1u] == 1u &&
               cap_ch[cap_n - 1u] == 14u);
        go_rel(0, 1);                            /* the same turn again: an event stream, no dedup */
        assert(cap_n == before + 2u && cap_v[cap_n - 1u] == 1u);
        go_rel(0, -1);                           /* one detent left: 127 */
        assert(cap_n == before + 3u && cap_v[cap_n - 1u] == 127u);
        go_rel(0, -3);
        assert(cap_v[cap_n - 1u] == 125u);       /* -3: 128 - 3 */
        go_rel(0, 7);                            /* a pass' detents summed into one CC (ui_input.c reads them once) */
        assert(cap_v[cap_n - 1u] == 7u);
        go_rel(0, 0);                            /* a still knob says nothing (0 would read as no move) */
        assert(cap_n == before + 5u);
    }

    /* the ends of the range clamp, and never onto 0 or 64 (both of which say "nothing turned") */
    {
        go_rel(0, 10000);
        assert(cap_v[cap_n - 1u] == 63u);
        go_rel(0, -10000);
        assert(cap_v[cap_n - 1u] == 65u);        /* -63: 128 - 63 */
    }

    /* the page math: CC = 64 + page * 4 + knob. POTS 1 KNOB 1 is 64, POTS 4 KNOB 2 is 77, POTS 8 KNOB 4 is 95 */
    go_rel(0, 1);                   assert(cap_cc[cap_n - 1u] == 64u);
    go_rel(3u * 4u + 1u, 1);        assert(cap_cc[cap_n - 1u] == 77u);
    go_rel(GO_REL_N - 1u, 1);       assert(cap_cc[cap_n - 1u] == 95u);

    /* channel off: nothing out, as the contract's own ids */
    {
        uint32_t before = cap_n;
        test_ch = 0;
        go_rel(5, 4);
        assert(cap_n == before);
        test_ch = 9;                             /* the channel read once per call reaches the emit */
        go_rel(5, 4);
        assert(cap_n == before + 1u && cap_ch[cap_n - 1u] == 9u);
        test_ch = 14;
    }

    /* out-of-range pot: ignored */
    {
        uint32_t before = cap_n;
        go_rel(GO_REL_N, 1);
        assert(cap_n == before);
    }

    /* a dropped relative CC is not retried: it has no value to re-send, and the turns after it have gone out */
    {
        uint32_t before = cap_n;
        test_emit_fail = 1;
        go_rel(2, 5);
        assert(cap_n == before);
        test_emit_fail = 0;
        go_rel(2, 1);                            /* the next turn is its own detent, not the dropped one again */
        assert(cap_n == before + 1u && cap_v[cap_n - 1u] == 1u);
    }

    /* go_resync leaves the relative pots alone: they hold no state for it to clear */
    {
        uint32_t before = cap_n;
        go_resync();
        assert(cap_n == before);
    }

    /* (the fork) go_rel_cc: the same relative event by bare CC number (SELECT's host-page step rides it on the AUTO
     * banks, ui_input.c); go_rel is its GO_REL_BASE + i face, so the encoding tests above cover both */
    {
        uint32_t before = cap_n;
        go_rel_cc(GO_CC_PAGE, 2);
        assert(cap_n == before + 1u && cap_cc[cap_n - 1u] == GO_CC_PAGE && cap_v[cap_n - 1u] == 2u);
        go_rel_cc(GO_CC_PAGE, -2);
        assert(cap_v[cap_n - 1u] == 126u);
        go_rel_cc(GO_CC_PAGE, 10000);            /* clamped onto 63, never 64 */
        assert(cap_v[cap_n - 1u] == 63u);
        go_rel_cc(GO_CC_PAGE, 0);                /* a still knob says nothing */
        assert(cap_n == before + 3u);
        test_ch = 0;                             /* OFF: dropped */
        go_rel_cc(GO_CC_PAGE, 1);
        assert(cap_n == before + 3u);
        test_ch = 14;
    }

    /* (the fork) go_track: the selected track on GO_CC_TRACK (19, under the contract's ids), deduped as a value's
     * (track 0 stores 1, not "unsent"), cleared by go_resync so the connect burst carries it, silent when OFF,
     * committed only on a delivered packet */
    {
        uint32_t before = cap_n;
        go_track(0);
        assert(cap_n == before + 1u && cap_cc[cap_n - 1u] == GO_CC_TRACK && cap_v[cap_n - 1u] == 0u &&
               cap_ch[cap_n - 1u] == 14u);
        go_track(0);                             /* the same track again: deduped */
        assert(cap_n == before + 1u);
        go_track(3);                             /* a change emits */
        assert(cap_n == before + 2u && cap_cc[cap_n - 1u] == GO_CC_TRACK && cap_v[cap_n - 1u] == 3u);
        go_resync();                             /* resync: the same track resends once */
        go_track(3);
        assert(cap_n == before + 3u && cap_cc[cap_n - 1u] == GO_CC_TRACK && cap_v[cap_n - 1u] == 3u);
        test_ch = 0;                             /* OFF: nothing out, nothing committed */
        go_track(5);
        assert(cap_n == before + 3u);
        test_ch = 14;
        go_track(5);                             /* back on: the change made while OFF goes out */
        assert(cap_n == before + 4u && cap_v[cap_n - 1u] == 5u);
        test_emit_fail = 1;                      /* a drop (the ring full) never marks the track sent */
        go_track(2);
        assert(cap_n == before + 4u);
        test_emit_fail = 0;
        go_track(2);
        assert(cap_n == before + 5u && cap_v[cap_n - 1u] == 2u);
        go_track(2);                             /* now committed: deduped as usual */
        assert(cap_n == before + 5u);
    }

    puts("gesture_out_test OK");
    return 0;
}

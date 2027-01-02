// SPDX-License-Identifier: GPL-3.0-only
//
// FM1 Perf. A Bitwig Studio controller script that binds the GESTURE OUT CC
// contract of the Felucca firmware (Skiff fork, branch feat/gesture-out;
// docs/GESTURE_OUT.md, firmware/src/gesture_out.h) to Bitwig targets: the six
// tracks' MUTE and SOLO, the FX layer's switches and macros, PERFORM's throws,
// the selected drum track's lane mutes, and the per-track mixer CCs the device
// sends on the track channels.
//
// Dispatch style. The classic setMidiCallback with a switch over the CC number,
// not createHardwareSurface. The device sends plain CC on two groups of
// channels and asks for nothing back: no LED feedback, no display, no value
// takeover. The binding is a 40 row table, and one switch that reads like that
// table beats 40 HardwareButton objects whose only job is to be matched. The
// hardware surface earns its keep when a script needs takeover, hardware state
// or a drawn controller layout; this one needs none of those.
//
// API version. loadAPI(18). Version 18 is present in every Bitwig 5.x and 6.x
// release, newer hosts load older API versions unchanged, and nothing here
// needs an interface added after 18. Pinning low keeps the script loadable on
// an older Bitwig as well as on 6.1.4.
//
// Calls marked VERIFY are the ones to check against the running host first;
// README.md lists them and what to do when one misbehaves.

loadAPI(18);

host.defineController("s33d", "FM1 Perf", "0.1", "024b6c4e-59ab-4aea-9790-f382b5239d05", "s33d");
host.defineMidiPorts(1, 1);
host.addDeviceNameBasedDiscoveryPair(["Felucca"], ["Felucca"]);

var TRACK_COUNT = 6;
var SEND_COUNT = 3;
var PAD_COUNT = 8;

var CC_MUTE_FIRST = 28;   // CC 28-33, tracks 1-6
var CC_SOLO_FIRST = 41;   // CC 41-46, tracks 1-6
var CC_LANE_FIRST = 56;   // CC 56-63, drum lanes 1-8
var CC_FILL = 40;         // no binding in v1
var CC_SCENE = 55;        // no binding in v1

var CC_VOLUME = 7;
var CC_PAN = 10;
var CC_SEND = [91, 93, 94];

// Skiff's remaining per-track CCs (midi_control.c MIDI_CC_MAP): the sound
// parameters a knob turn sends with CC OUT on, and an EXT track's p-locks and
// automation send while sequencing. Routed so the DAW synth follows the
// groovebox: each lands on the track's first instrument's remote page named
// "FM1", slots in this order (author that page once per synth), or on 36 user
// controls when the preference says so or the page is missing.
var TRACK_CC_SLOT = { 73: 0, 75: 1, 72: 2, 74: 3, 71: 4, 5: 5 };
var TRACK_CC_NAMES = ["attack (CC 73)", "decay (CC 75)", "release (CC 72)",
                      "brightness (CC 74)", "resonance (CC 71)", "glide (CC 5)"];

// POTS, the 8x4 assignable knob banks (HYP_LAYOUT firmware). CC 64-95 on the
// gesture channel, relative two's complement: 1-63 that many detents right,
// 127-65 left, one CC per main loop pass with the detents summed. The F banks
// (F1-F4, CC 64-79) land on 16 relative user controls; the A banks (A1-A4,
// CC 80-95) are the automap: A1+A2 drive remotes 1-8 of the selected device's
// selected remote page, A3+A4 remotes 1-8 of the page after it.
var CC_POT_FIRST = 64;
var CC_POT_LAST = 95;
var POT_BANKS = 8;
var POT_KNOBS = 4;
var POT_FREE = 16;        // F1.1..F4.4, then the 16 AUTO pots

// The device-side navigation CCs (ergonomy round, specs/2027-01-02):
var CC_PAGE_STEP = 17;    // SELECT on an AUTO bank: relative, steps the remote page
var CC_PRESET_STEP = 18;  // PRESETS on a POTS bank: relative, browses the device's presets
var CC_TRACK_SEL = 19;    // selected track 0-5, state, in the resync burst

// The three blocks of the contract that land on remote controls. Each block is
// one contiguous CC run, one remote controls page, and one run of user
// controls for the map-once fallback.
var BLOCKS = [
  {
    key: "A",
    label: "FX switches A (CC 20-27)",
    firstCc: 20,
    size: 8,
    ucFirst: 0,
    defaultPage: "1",
    page: null,
    params: null,
    wantedPage: 0,
    pageCount: -1
  },
  {
    key: "B",
    label: "FX switches B (CC 34-39)",
    firstCc: 34,
    size: 6,
    ucFirst: 8,
    defaultPage: "2",
    page: null,
    params: null,
    wantedPage: 1,
    pageCount: -1
  },
  {
    key: "C",
    label: "FX macros and throws (CC 47-54)",
    firstCc: 47,
    size: 8,
    ucFirst: 14,
    defaultPage: "3",
    page: null,
    params: null,
    wantedPage: 2,
    pageCount: -1
  }
];

var SPARE_FIRST = 22;          // controls 22-26: Spare 1-5 (track 6's mixer CCs, when assignable)
var POT_FIRST_UC = 27;         // controls 27-42: Pot F1.1 to Pot F4.4 (the free banks)
var TRACK_CC_FIRST = 43;       // controls 43-78: T1-T6 attack/decay/release/brightness/resonance/glide
var USER_CONTROL_COUNT = 79;   // 22 FX fallback + 5 spare + 16 free pots + 36 track CCs

var USER_CONTROL_LABELS = [
  "CC 20 repeat 1/2", "CC 21 repeat 1/4", "CC 22 repeat 1/6", "CC 23 repeat 1/8",
  "CC 24 repeat 1/16", "CC 25 repeat 1/32", "CC 26 reverse", "CC 27 tape stop",
  "CC 34 LPF", "CC 35 HPF", "CC 36 gate 1/16", "CC 37 gate 1/8",
  "CC 38 echo throw", "CC 39 crush",
  "CC 47 macro filter", "CC 48 macro crush", "CC 49 macro throw", "CC 50 macro depth",
  "CC 51 throw 1", "CC 52 throw 2", "CC 53 throw 3", "CC 54 throw 4",
  "Spare 1 (T6 LEVEL)", "Spare 2 (T6 PAN)", "Spare 3 (T6 send 1)",
  "Spare 4 (T6 send 2)", "Spare 5 (T6 send 3)"
];
for (var potBank = 1; potBank <= 4; potBank++) {
  for (var potKnob = 1; potKnob <= POT_KNOBS; potKnob++) {
    USER_CONTROL_LABELS.push("Pot F" + potBank + "." + potKnob);
  }
}
for (var ccTrack = 1; ccTrack <= 6; ccTrack++) {
  for (var ccSlot = 0; ccSlot < 6; ccSlot++) {
    USER_CONTROL_LABELS.push("T" + ccTrack + " " + TRACK_CC_NAMES[ccSlot]);
  }
}

var CHANNEL_OFF = "OFF";

// Zero based, device default CH 14. OFF is -1, which matches no channel, so
// the gesture branch listens nowhere and the mixer CCs on channels 1-6 keep
// working: the same split the firmware's own OFF makes.
var gestureChannel = 13;
var useRemotePages = true;      // false routes the three blocks to user controls
var tracks = [];
var padMutes = null;
var userControls = null;
var pinnables = { fx: [], drum: [] };   // cursor track + device per pin button
var spareKnobs = false;                 // true: T6's mixer CCs go to the Spare user controls
var followParams = null;                // AUTO banks A1+A2: selected device, selected page, remotes 1-8
var auto2Params = null;                 // AUTO banks A3+A4: the page after the selected one, remotes 1-8
var followPage = null;                  // the selection-following page cursor (CC 17 steps it)
var auto2Page = null;                   // the +1 page cursor, parked by the observer below
var followPageCount = -1;
var browser = null;                     // PopupBrowser state for CC 18
var browserSteps = 0;                   // detents queued while the browser opens
var browserCommitAt = 0;                // when the resting knob commits (ms)
var trackCcToDevice = true;             // false: the 36 track-CC user controls instead
var trackCc = [];                       // per track: the FM1 page's params and whether it was found
var potResolution = 128;                // detents for a full sweep of a pot target
var potAccel = null;                    // acceleration curve: [ms, gain] rows, fastest first; null = off
var potLastMs = [];                     // per pot: when its last detent arrived, for the accel's speed estimate

// The firmware sends raw detents with no acceleration (docs/GESTURE_OUT.md: "the host scales them"), so the feel is
// made here. The gain rises with turn speed: consecutive CCs closer than a row's ms get that row's gain. Slow turns
// stay at 1 detent of resolution; a flick crosses the range in under a physical turn.
var POT_ACCEL_CURVES = {
  "Off": null,
  "Gentle": [[15, 3], [40, 2]],
  "Medium": [[15, 6], [40, 3], [90, 1.5]],
  "Strong": [[15, 12], [40, 6], [90, 2]]
};
var warned = {};

function warnOnce(message) {
  if (warned[message]) {
    return;
  }
  warned[message] = true;
  host.println(message);
}

function channelOptions() {
  var options = [CHANNEL_OFF];
  for (var i = 1; i <= 16; i++) {
    options.push("" + i);
  }
  return options;
}

function pageOptions() {
  var options = [];
  for (var i = 1; i <= 8; i++) {
    options.push("" + i);
  }
  return options;
}

function initPreferences() {
  var prefs = host.getPreferences();

  var channel = prefs.getEnumSetting("Gesture channel", "Gesture", channelOptions(), "14");
  channel.addValueObserver(function (value) {
    gestureChannel = value === CHANNEL_OFF ? -1 : parseInt(value, 10) - 1;
    host.println("FM1 Perf: gesture channel " + value);
  });

  var spare = prefs.getEnumSetting("T6 knobs", "Gesture", ["Track 6 mixer", "Assignable"], "Track 6 mixer");
  spare.addValueObserver(function (value) {
    spareKnobs = value === "Assignable";
    host.println("FM1 Perf: T6 knobs " + value);
  });

  // Detents for a pot's full sweep. The firmware sends raw detents with no
  // acceleration, so this is the only speed lever.
  var potRes = prefs.getEnumSetting("Pot sweep", "Pots", ["64 detents", "128 detents", "256 detents"], "128 detents");
  potRes.addValueObserver(function (value) {
    potResolution = parseInt(value, 10);
    host.println("FM1 Perf: pot sweep " + value);
  });

  var accel = prefs.getEnumSetting("Pot acceleration", "Pots", ["Off", "Gentle", "Medium", "Strong"], "Medium");
  accel.addValueObserver(function (value) {
    potAccel = POT_ACCEL_CURVES[value];
    host.println("FM1 Perf: pot acceleration " + value);
  });

  var tcc = prefs.getEnumSetting("Track CC routing", "Track CCs", ["Device FM1 page", "User controls"], "Device FM1 page");
  tcc.addValueObserver(function (value) {
    trackCcToDevice = value === "Device FM1 page";
    host.println("FM1 Perf: track CCs to " + value);
  });

  var routing = prefs.getEnumSetting("FX routing", "Perf FX", ["Remote pages", "User controls"], "Remote pages");
  routing.addValueObserver(function (value) {
    useRemotePages = value === "Remote pages";
    host.println("FM1 Perf: FX routing " + value);
  });

  for (var i = 0; i < BLOCKS.length; i++) {
    bindPageSetting(prefs, BLOCKS[i]);
  }

  // The host offers no reliable UI to pin a script's cursors, so the script does it.
  // Both cursors follow the selection, so each gets its own button: select the FX
  // chain, press Pin FX; select the drum device, press Pin drum. Unpin frees both.
  prefs.getSignalSetting("Pin Perf FX to the selected device", "Pinning", "Pin FX").addSignalObserver(function () {
    setPinned(pinnables.fx, "Perf FX pinned", true);
  });
  prefs.getSignalSetting("Pin Perf drum to the selected device", "Pinning", "Pin drum").addSignalObserver(function () {
    setPinned(pinnables.drum, "Perf drum pinned", true);
  });
  prefs.getSignalSetting("Follow the selection again", "Pinning", "Unpin both").addSignalObserver(function () {
    setPinned(pinnables.fx.concat(pinnables.drum), "cursors following the selection", false);
  });
}

function setPinned(list, note, on) {
  for (var i = 0; i < list.length; i++) {
    list[i].isPinned().set(on);
  }
  host.showPopupNotification("FM1 Perf: " + note);
  host.println("FM1 Perf: " + note);
}

function bindPageSetting(prefs, block) {
  var setting = prefs.getEnumSetting(block.label, "Perf FX", pageOptions(), block.defaultPage);
  setting.addValueObserver(function (value) {
    block.wantedPage = parseInt(value, 10) - 1;
    applyPageIndex(block);
  });
}

function initTrackBank() {
  var bank = host.createMainTrackBank(TRACK_COUNT, SEND_COUNT, 0);
  for (var i = 0; i < TRACK_COUNT; i++) {
    tracks.push(makeTrackTarget(bank.getItemAt(i)));
    initTrackCc(i, bank.getItemAt(i));
  }
}

// The track-CC landing: the track's first instrument (FIRST_INSTRUMENT skips
// note FX like a chord device) and a page cursor hunted onto the remote page
// literally named "FM1" - the page the operator authors once per synth, slots
// in TRACK_CC_NAMES order. No such page: the track falls back to its user
// controls and says so once.
function initTrackCc(i, bankTrack) {
  var entry = { params: [], ready: false };
  var device = bankTrack.createCursorDevice("FM1_TCC" + i, "FM1 T" + (i + 1) + " synth", 0,
    CursorDeviceFollowMode.FIRST_INSTRUMENT);
  var page = device.createCursorRemoteControlsPage("FM1 TCC" + i, 8, "");
  for (var k = 0; k < 6; k++) {
    entry.params.push(page.getParameter(k));
  }
  page.pageNames().addValueObserver(function (names) {
    for (var n = 0; n < names.length; n++) {
      if (("" + names[n]).trim().toUpperCase() === "FM1") {
        page.selectedPageIndex().set(n);
        entry.ready = true;
        return;
      }
    }
    entry.ready = false;
  });
  trackCc.push(entry);
}

function makeTrackTarget(track) {
  var target = {
    track: track,
    mute: track.mute(),
    solo: track.solo(),
    volume: track.volume(),
    pan: track.pan(),
    sends: []
  };
  for (var i = 0; i < SEND_COUNT; i++) {
    target.sends.push(track.sendBank().getItemAt(i));
  }
  return target;
}

function initFxDevice() {
  var fxTrack = host.createCursorTrack("FM1_PERF_FX_TRACK", "FM1 Perf FX", 0, 0, true);
  var device = fxTrack.createCursorDevice("FM1_PERF_FX", "Perf FX", 0, CursorDeviceFollowMode.FIRST_DEVICE);
  fxTrack.isPinned().markInterested();
  device.isPinned().markInterested();
  pinnables.fx.push(fxTrack, device);

  for (var i = 0; i < BLOCKS.length; i++) {
    initBlockPage(device, BLOCKS[i]);
  }
}

// Three page cursors on one device, each parked on its own page index. Their
// distinct names are what keeps them independent: a named page cursor carries
// its own selection instead of following the device's. The "FX routing"
// preference is the way out if a host ties them together anyway.
function initBlockPage(device, block) {
  block.page = device.createCursorRemoteControlsPage("FM1 " + block.key, 8, "");
  block.params = [];
  for (var i = 0; i < block.size; i++) {
    block.params.push(block.page.getParameter(i));
  }
  // VERIFY: pageNames() reports a string array to the observer.
  block.page.pageNames().addValueObserver(function (names) {
    block.pageCount = names.length;
    applyPageIndex(block);
  });
}

function applyPageIndex(block) {
  if (block.page === null) {
    return;
  }
  if (block.pageCount >= 0 && block.wantedPage >= block.pageCount) {
    warnOnce("FM1 Perf: " + block.label + " wants page " + (block.wantedPage + 1) +
      ", the pinned device has " + block.pageCount);
    return;
  }
  block.page.selectedPageIndex().set(block.wantedPage);
}

// VERIFY: DrumPad extends Channel, so mute() exists on a drum pad bank item.
// The whole path is guarded: a failure disables the lane bindings and prints.
function initDrumDevice() {
  var drumTrack = host.createCursorTrack("FM1_PERF_DRUM_TRACK", "FM1 Perf drum", 0, 0, true);
  var device = drumTrack.createCursorDevice("FM1_PERF_DRUM", "Perf drum", 0, CursorDeviceFollowMode.FIRST_INSTRUMENT);
  drumTrack.isPinned().markInterested();
  device.isPinned().markInterested();
  pinnables.drum.push(drumTrack, device);
  try {
    var pads = device.createDrumPadBank(PAD_COUNT);
    var mutes = [];
    for (var i = 0; i < PAD_COUNT; i++) {
      mutes.push(pads.getItemAt(i).mute());
    }
    padMutes = mutes;
  } catch (e) {
    padMutes = null;
    host.println("FM1 Perf: drum pad mutes unavailable, CC 56-63 print only (" + e + ")");
  }
}

// The AUTO surface. A third cursor pair that is never pinned: it follows the
// device selected in the GUI (and CC 19's track selection moves that), the
// unnamed page cursor follows that device's selected remote page, and a second
// named page cursor is parked one page after it, so A1+A2 show the selected
// page and A3+A4 the next one. CC 17 steps the first; the observer drags the
// second along.
function initFollowDevice() {
  var followTrack = host.createCursorTrack("FM1_FOLLOW_TRACK", "FM1 Follow", 0, 0, true);
  var device = followTrack.createCursorDevice("FM1_FOLLOW_DEV", "Follow", 0, CursorDeviceFollowMode.FOLLOW_SELECTION);
  // VERIFY: the unnamed overload tracks the page selected in the editor, and
  // selecting a track via CC 19 lands this cursor on that track's device. If
  // it stays put, switch the follow mode to FIRST_DEVICE.
  followPage = device.createCursorRemoteControlsPage(8);
  auto2Page = device.createCursorRemoteControlsPage("FM1 A2", 8, "");
  followParams = [];
  auto2Params = [];
  for (var i = 0; i < 8; i++) {
    followParams.push(followPage.getParameter(i));
    auto2Params.push(auto2Page.getParameter(i));
  }
  followPage.pageNames().addValueObserver(function (names) {
    followPageCount = names.length;
  });
  // Park A3+A4 one page after the selected one (clamped to the last page).
  followPage.selectedPageIndex().addValueObserver(function (index) {
    if (auto2Page === null) {
      return;
    }
    var next = index + 1;
    if (followPageCount >= 0 && next >= followPageCount) {
      next = followPageCount - 1;
    }
    if (next >= 0) {
      auto2Page.selectedPageIndex().set(next);
    }
  });
  initBrowser(device);
}

// CC 18's preset browsing: the PopupBrowser flow the big controller scripts
// use. First detent opens a replace-device browser on the followed device,
// detents move the result selection, and the knob resting ~600 ms commits.
// Every call is guarded: if this host's browser API misbehaves, CC 18 prints
// once and goes dead, nothing else breaks. VERIFY on the live host.
function initBrowser(device) {
  try {
    browser = {
      popup: host.createPopupBrowser(),
      insertion: device.replaceDeviceInsertionPoint(),
      open: false,
      dead: false
    };
    browser.popup.exists().addValueObserver(function (exists) {
      browser.open = exists;
      if (exists && browserSteps !== 0) {
        browserMove(browserSteps);
        browserSteps = 0;
      }
    });
    browser.cursor = browser.popup.resultsColumn().createCursorItem();
  } catch (e) {
    browser = null;
    host.println("FM1 Perf: preset browser unavailable, CC 18 print only (" + e + ")");
  }
}

function browserMove(steps) {
  var i;
  for (i = 0; i < steps; i++) {
    browser.cursor.selectNext();
  }
  for (i = 0; i > steps; i--) {
    browser.cursor.selectPrevious();
  }
}

function onPresetStep(delta) {
  if (browser === null || browser.dead) {
    warnOnce("FM1 Perf: CC 18 received, preset browser off");
    return;
  }
  try {
    if (!browser.open) {
      browserSteps += delta;
      browser.insertion.browse();
    } else {
      browserMove(delta);
    }
    browserCommitAt = Date.now() + 600;
    host.scheduleTask(browserCommitTick, 620);
  } catch (e) {
    browser.dead = true;
    host.println("FM1 Perf: preset browse failed, CC 18 disabled (" + e + ")");
  }
}

function browserCommitTick() {
  if (browser === null || browser.dead || !browser.open || browserCommitAt === 0) {
    return;
  }
  if (Date.now() < browserCommitAt) {
    return;                      // a later detent rescheduled its own tick
  }
  browserCommitAt = 0;           // one commit per rest, whatever ticks remain
  try {
    browser.popup.commit();
  } catch (e) {
    browser.dead = true;
    host.println("FM1 Perf: preset commit failed, CC 18 disabled (" + e + ")");
  }
}

function initUserControls() {
  userControls = host.createUserControls(USER_CONTROL_COUNT);
  for (var i = 0; i < USER_CONTROL_COUNT; i++) {
    userControls.getControl(i).setLabel(USER_CONTROL_LABELS[i]);
  }
}

// The channel nibble is a wildcard: the device plays each track on its own
// channel (1-6), so a mask that pins the status byte to channel 1 would drop
// five tracks' keys.
function initNoteInput(inPort) {
  // One note input per track channel, so Bitwig's input chooser offers FM1 T1..T6
  // and each track picks its own (the device plays every track on its own channel).
  // FM1 all is the merged input for sketching on whatever track is armed.
  var hex = "0123456789ABCDEF";
  for (var ch = 0; ch < TRACK_COUNT; ch++) {
    var c = hex.charAt(ch);
    var perChannel = inPort.createNoteInput("FM1 T" + (ch + 1),
      "8" + c + "????", "9" + c + "????", "A" + c + "????", "D" + c + "????", "E" + c + "????");
    perChannel.setShouldConsumeEvents(false);
  }
  var notes = inPort.createNoteInput("FM1 all", "8?????", "9?????", "A?????", "D?????", "E?????");
  notes.setShouldConsumeEvents(false);
}

function init() {
  initPreferences();
  initTrackBank();
  initFxDevice();
  initDrumDevice();
  initFollowDevice();
  initUserControls();

  var inPort = host.getMidiInPort(0);
  inPort.setMidiCallback(onMidi);
  initNoteInput(inPort);

  host.showPopupNotification("FM1 Perf ready");
  host.println("FM1 Perf ready, gesture channel " + (gestureChannel + 1));
}

function exit() {
  host.println("FM1 Perf stopped");
}

function onMidi(status, data1, data2) {
  if ((status & 0xF0) !== 0xB0) {
    return;
  }
  var channel = status & 0x0F;
  if (channel === gestureChannel) {
    onGestureCc(data1, data2);
    return;
  }
  if (channel < TRACK_COUNT) {
    onMixerCc(channel, data1, data2);
  }
}

function onGestureCc(cc, value) {
  if (cc >= CC_MUTE_FIRST && cc < CC_MUTE_FIRST + TRACK_COUNT) {
    tracks[cc - CC_MUTE_FIRST].mute.set(isOn(value));
    return;
  }
  if (cc >= CC_SOLO_FIRST && cc < CC_SOLO_FIRST + TRACK_COUNT) {
    // VERIFY: plain set() on a SoloValue is additive solo, not the exclusive
    // behaviour of toggleUsingPreferences().
    tracks[cc - CC_SOLO_FIRST].solo.set(isOn(value));
    return;
  }
  if (cc >= CC_LANE_FIRST && cc < CC_LANE_FIRST + PAD_COUNT) {
    setPadMute(cc - CC_LANE_FIRST, isOn(value));
    return;
  }
  if (cc === CC_FILL) {
    host.println("FM1 Perf: fill " + (isOn(value) ? "on" : "off") + ", no binding");
    return;
  }
  if (cc === CC_SCENE) {
    host.println("FM1 Perf: scene " + value + ", no binding");
    return;
  }
  if (cc >= CC_POT_FIRST && cc <= CC_POT_LAST) {
    onPotCc(cc - CC_POT_FIRST, value);
    return;
  }
  if (cc === CC_TRACK_SEL) {
    if (value < TRACK_COUNT) {
      tracks[value].track.selectInEditor();
      tracks[value].track.makeVisibleInArranger();
    }
    return;
  }
  if (cc === CC_PAGE_STEP) {
    onPageStep(relDelta(value));
    return;
  }
  if (cc === CC_PRESET_STEP) {
    var d = relDelta(value);
    if (d !== 0) {
      onPresetStep(d);
    }
    return;
  }
  var block = blockForCc(cc);
  if (block !== null) {
    writeBlock(block, cc - block.firstCc, value);
  }
}

function onMixerCc(trackIndex, cc, value) {
  // The sound CCs: p-locked sweeps and knob moves land on the track's synth,
  // so the DAW follows the groovebox (EXT tracks sequence them; CC OUT sends
  // the live turns). Before the T6 spare branch: these are never spares.
  var tccSlot = TRACK_CC_SLOT[cc];
  if (tccSlot !== undefined) {
    if (trackCcToDevice && trackCc[trackIndex].ready) {
      trackCc[trackIndex].params[tccSlot].set(value, 128);
      return;
    }
    if (trackCcToDevice) {
      warnOnce("FM1 Perf: T" + (trackIndex + 1) + " has no remote page named FM1, its sound CCs go to user controls");
    }
    userControls.getControl(TRACK_CC_FIRST + trackIndex * 6 + tccSlot).set(value, 128);
    return;
  }
  // Track 6's five knobs become freely mappable user controls when the preference
  // says so: the spare track's mixer page turns into an assignable pot bank.
  if (spareKnobs && trackIndex === TRACK_COUNT - 1) {
    var slot = cc === CC_VOLUME ? 0 : cc === CC_PAN ? 1 :
               cc === CC_SEND[0] ? 2 : cc === CC_SEND[1] ? 3 : cc === CC_SEND[2] ? 4 : -1;
    if (slot >= 0) {
      userControls.getControl(SPARE_FIRST + slot).set(value, 128);
    }
    return;
  }
  var track = tracks[trackIndex];
  if (cc === CC_VOLUME) {
    track.volume.set(value, 128);
    return;
  }
  if (cc === CC_PAN) {
    track.pan.set(value, 128);
    return;
  }
  for (var i = 0; i < CC_SEND.length; i++) {
    if (cc === CC_SEND[i]) {
      track.sends[i].set(value, 128);
      return;
    }
  }
}

function blockForCc(cc) {
  for (var i = 0; i < BLOCKS.length; i++) {
    var block = BLOCKS[i];
    if (cc >= block.firstCc && cc < block.firstCc + block.size) {
      return block;
    }
  }
  return null;
}

// Switches and values share this path: the firmware sends 127 or 0 for a
// switch and 0-127 for a value, and a remote control takes both the same way.
function writeBlock(block, slot, value) {
  if (useRemotePages && block.params !== null) {
    block.params[slot].set(value, 128);
    return;
  }
  userControls.getControl(block.ucFirst + slot).set(value, 128);
}

// A POTS turn. The value is a two's complement detent count (1-63 right,
// 127-65 left; the firmware never sends 0 or 64), the same encoding the
// device's own REMOTE input reads. inc() moves the target by delta detents
// out of potResolution, so the knob picks up wherever the target sits: no
// takeover, no jumps.
// 0 and 64 mean no movement in this encoding; the firmware never sends
// either, and decoding 64 as -64 would be a wild jump.
function relDelta(value) {
  if (value === 0 || value === 64) {
    return 0;
  }
  return value < 64 ? value : value - 128;
}

function onPotCc(index, value) {
  var delta = relDelta(value);
  if (delta === 0) {
    return;
  }
  delta *= accelGain(index);
  if (index < POT_FREE) {
    userControls.getControl(POT_FIRST_UC + index).inc(delta, potResolution);
    return;
  }
  var a = index - POT_FREE;             // 0-7 the selected page, 8-15 the next
  if (a < 8) {
    followParams[a].inc(delta, potResolution);
    return;
  }
  auto2Params[a - 8].inc(delta, potResolution);
}

// CC 17, SELECT on an AUTO bank: step the remote page once per detent unit
// (coalesced detents arrive summed; a flick is still one or two pages, capped
// so a wild turn cannot strand the cursor pages away).
function onPageStep(delta) {
  if (followPage === null) {
    return;
  }
  var steps = delta > 3 ? 3 : delta < -3 ? -3 : delta;
  while (steps > 0) {
    followPage.selectNextPage(false);
    steps--;
  }
  while (steps < 0) {
    followPage.selectPreviousPage(false);
    steps++;
  }
}

// Speed is the gap between this pot's CCs: the firmware already sums a pass'
// detents into one CC, so close-together CCs mean a genuinely fast turn.
function accelGain(index) {
  var now = Date.now();
  var dt = now - (potLastMs[index] || 0);
  potLastMs[index] = now;
  if (potAccel === null) {
    return 1;
  }
  for (var i = 0; i < potAccel.length; i++) {
    if (dt < potAccel[i][0]) {
      return potAccel[i][1];
    }
  }
  return 1;
}

function setPadMute(index, on) {
  if (padMutes === null) {
    warnOnce("FM1 Perf: drum lane CC received with no pad bank");
    return;
  }
  try {
    padMutes[index].set(on);
  } catch (e) {
    padMutes = null;
    host.println("FM1 Perf: drum pad mute failed, CC 56-63 disabled (" + e + ")");
  }
}

function isOn(value) {
  return value >= 64;
}

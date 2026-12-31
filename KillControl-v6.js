// @param: switch | enabled | Swipe Down to Close All | true
log("[KillControl v6] START script evaluated");
// KillControl v6 for iPhone 15 Pro Max / iOS 27.0.1 / Cyanide Beta 8+.
// Based on Ginsu KillControl Lite 1.0.0 (@GinsuDev). Drag down on a card in
// the app switcher to close every app except Cyanide/LiveContainer/lara/
// SideStore/jinsb. Keep Cyanide in the background. A respring removes it.
//
// v5 = v3 + minimal safe fixes only. v4 respringed DURING INSTALL, so v4's
// install-time additions are dropped: no per-app isRunning check (205 extra
// RemoteCalls into SBApplication objects while installing), no self-disable
// target. Fire path is exactly v3's.
// Changes vs v3:
//  1. Close ops own()ed (original Ginsu code did this via prepare(); v3
//     leaked 205 ops+invocations per run, accumulating across reinstalls).
//     JS-side bookkeeping only; the ops stay alive via closeCalls/invocations
//     array retained by close-all, alloc reference released at end as usual.
//  2. Failure cleanup: if install throws partway, unregister observers,
//     detach gestures, drop saved keys (original removeSaved() behaviour).
//     Error path only, best-effort, cannot affect a successful install.
//  3. Drag distance 200 -> 250 (~125pt; original 470). Slightly fewer
//     accidental fires than v3, same KVC mechanism, no install-time change.
//  4. Cleanup prefixes now include killcontrol.v4. (v4 may have left a
//     partial install if it did not respring). Same pattern as v3 cleanup.
//  5. Key prefix killcontrol.v6. so v3 leftovers are cleaned, not reused.
// v6 change: jinsb (com.34306.jinsb) added to protected apps, so kill-all
// does not stop its date/network-speed display. Key prefix v6, cleanup
// includes v5/v6. Everything else is v5 unchanged.
// NOT changed: notification gate, close calls prepared
// for all installed apps, delegate/haptic, observer/tap design, logging.
// If START is absent, Cyanide never evaluated this file (after a reboot,
// Confirm does NOT re-run repo JS in Beta 7; uninstall+reinstall or Update).
(function () {
  var t0 = Date.now();
  var made = [], call = null, failCleanup = null;
  function say(m) { log("[KillControl v6] " + m + " (" + ((Date.now() - t0) / 1000).toFixed(1) + "s)"); }
  try {
    var enabled = true;
    try {
      var raw = r_pref_bool("enabled");
      say("enabled raw=" + raw + " type=" + typeof raw);
      enabled = !(raw === false || raw === 0 || raw === "0" || raw === "false");
    } catch (e) { say("r_pref_bool failed, defaulting ON: " + e); }
    if (!enabled) { say("OFF by switch, done"); return; }

    call = r_msg2; var main = r_msg2_main;
    function isNil(o) { return !o || /^0x0*$/.test(String(o)); }
    function need(o, n) { if (isNil(o)) throw new Error(n + " nil"); return o; }
    function own(o, n) { made.push(need(o, n)); return o; }
    function cls(n) { return need(r_class(n), n); }
    function text(s) { return own(r_nsstr(s), "NSString"); }
    function make(n, init) {
      var args = Array.prototype.slice.call(arguments, 2);
      return own(main.apply(null, [call(cls(n), "alloc"), init || "init"].concat(args)), n);
    }
    function follow(o) {
      var ms = Array.prototype.slice.call(arguments, 1);
      for (var i = 0; i < ms.length; i++) o = need(main(o, ms[i]), ms[i]);
      return o;
    }
    function prepare(target, method, arg) {
      return own(call(call(cls("NSInvocationOperation"), "alloc"),
        "initWithTarget:selector:object:", target, r_sel(method), arg || 0), method);
    }
    function fetch(target, method, arg) {
      var p = prepare(target, method, arg);
      main(p, "start");
      return need(call(p, "result"), method);
    }

    var saved = follow(cls("NSThread"), "mainThread", "threadDictionary");
    function key(n) { return text("killcontrol.v6." + n); }
    function save(n, o) { main(saved, "setObject:forKey:", o, key(n)); return o; }
    // Error-path cleanup (v5): no partial installs left attached.
    failCleanup = function () {
      var c = follow(cls("NSNotificationCenter"), "defaultCenter");
      ["turn-on", "turn-off"].forEach(function (n) {
        var op = main(saved, "objectForKey:", key(n));
        if (!isNil(op)) { var inv = main(op, "invocation"); if (!isNil(inv)) main(c, "removeObserver:", inv); }
      });
      ["gesture", "tap"].forEach(function (n) {
        var g = main(saved, "objectForKey:", key(n));
        if (!isNil(g)) { var v = main(g, "view"); if (!isNil(v)) main(v, "removeGestureRecognizer:", g); }
      });
      ["gesture", "tap", "delegate", "haptic", "close-all", "turn-on", "turn-off"]
        .forEach(function (n) { main(saved, "removeObjectForKey:", key(n)); });
    };

    // Full cleanup of original/v2/v3/v4/v5 leftovers. Best-effort, never fatal.
    try {
      var center = follow(cls("NSNotificationCenter"), "defaultCenter");
      ["ginsu.killcontrol-lite.", "killcontrol.v2.", "killcontrol.v3.", "killcontrol.v4.", "killcontrol.v5.", "killcontrol.v6."].forEach(function (prefix) {
        ["turn-on", "turn-off"].forEach(function (n) {
          var op = main(saved, "objectForKey:", text(prefix + n));
          if (!isNil(op)) {
            var inv = main(op, "invocation");
            if (!isNil(inv)) main(center, "removeObserver:", inv);
          }
        });
        ["gesture", "tap"].forEach(function (n) {
          var g = main(saved, "objectForKey:", text(prefix + n));
          if (!isNil(g)) {
            var v = main(g, "view");
            if (!isNil(v)) main(v, "removeGestureRecognizer:", g);
          }
        });
        ["gesture", "tap", "delegate", "haptic", "close-all", "turn-on", "turn-off"]
          .forEach(function (n) { main(saved, "removeObjectForKey:", text(prefix + n)); });
      });
      say("old gestures+observers cleaned");
    } catch (e) { say("cleanup skipped: " + e); }

    // --- Close-all prep first (original order): if this fails, nothing
    // is attached to SpringBoard at all. ---
    var prot = ["cyanide", "livecontainer", "lara", "sidestore", "jinsb"];
    var rules = ["hasHiddenTag == NO"].concat(prot.map(function (n) {
      return "NOT (bundleIdentifier CONTAINS[c] '" + n + "')";
    }));
    var filter = fetch(cls("NSPredicate"), "predicateWithFormat:", text(rules.join(" AND ")));
    var installed = fetch(follow(cls("SBApplicationController"), "sharedInstance"),
      "allInstalledApplications");
    var apps = make("NSMutableArray");
    main(apps, "addObjectsFromArray:", installed);
    main(apps, "filterUsingPredicate:", filter);
    var ids = fetch(apps, "valueForKey:", text("bundleIdentifier"));
    var total = parseInt(call(ids, "count"), 16);
    say("preparing close calls for " + total + " apps");
    var switcher = follow(cls("SBMainSwitcherControllerCoordinator"), "sharedInstanceIfExists");
    var closeCalls = make("NSMutableArray");
    var added = 0;
    while (added < total && Date.now() - t0 < 9000) {
      var bid = call(ids, "objectAtIndex:", added);
      var op = own(call(call(cls("NSInvocationOperation"), "alloc"),
        "initWithTarget:selector:object:", switcher,
        r_sel("_deleteAppLayoutsMatchingBundleIdentifier:"), bid), "closeOp");
      call(closeCalls, "addObject:", op);
      added++;
    }
    say("prepared " + added + "/" + total);
    var closeAll = save("close-all",
      prepare(fetch(closeCalls, "valueForKey:", text("invocation")),
        "makeObjectsPerformSelector:", r_sel("invoke")));

    // --- Gesture, gated to switcher visibility (original design) ---
    var view = follow(cls("UIApplication"), "sharedApplication",
      "embeddedDisplayWindowScene", "switcherController",
      "contentViewController", "view");
    say("switcher view=" + view);
    var haptic = save("haptic", make("UIImpactFeedbackGenerator", "initWithStyle:", 1));
    var delegate = save("delegate", make("UIDebuggingInformationOverlayInvokeGestureHandler"));
    var gesture = save("gesture",
      make("UISwipeGestureRecognizer", "initWithTarget:action:", haptic, r_sel("impactOccurred")));
    var limits = { _minimumPrimaryMovement: 250, _maximumSecondaryMovement: 150,
      _maximumOppositeMovement: 1000000, _maximumDuration: 1000000,
      _rateOfMinimumMovementDecay: 0, _rateOfMaximumMovementDecay: 0 };
    Object.keys(limits).forEach(function (n) {
      main(gesture, "setValue:forKey:", text(String(limits[n])), text(n));
    });
    main(gesture, "addTarget:action:", call(closeAll, "invocation"), r_sel("invoke"));
    main(gesture, "setDirection:", 8); // Down
    main(gesture, "setDelegate:", delegate);
    main(gesture, "setEnabled:", 0); // off until switcher reveals

    var turnOn = save("turn-on", prepare(gesture, "setEnabled:", 1));
    var turnOff = save("turn-off", prepare(gesture, "setEnabled:", 0));
    var center2 = follow(cls("NSNotificationCenter"), "defaultCenter");
    main(center2, "addObserver:selector:name:object:",
      call(turnOn, "invocation"), r_sel("invoke"),
      text("SBUIAppSwitcherWillRevealNotification"), 0);
    main(center2, "addObserver:selector:name:object:",
      call(turnOff, "invocation"), r_sel("invoke"),
      text("SBUIAppSwitcherObscuredNotification"), 0);

    var tap = save("tap", make("UITapGestureRecognizer",
      "initWithTarget:action:", call(turnOff, "invocation"), r_sel("invoke")));
    main(tap, "setCancelsTouchesInView:", 0);
    main(tap, "setDelegate:", delegate);

    main(view, "addGestureRecognizer:", gesture);
    main(view, "addGestureRecognizer:", tap);
    say("ON (gated). Open switcher, drag a card DOWN. Buzz+close = success");
  } catch (e) {
    log("[KillControl v6] FAILED: " + e);
    try { if (failCleanup) failCleanup(); } catch (e2) {}
  }
  try { made.splice(0).forEach(function (o) { call(o, "release"); }); } catch (e) {}
})();

// @param: switch | enabled | Swipe Down to Close All | true
log("[KillControl v2] START script evaluated");
// KillControl v2 for iPhone 15 Pro Max / iOS 27.0.1 / Cyanide Beta 7 QuickLoader.
// Based on Ginsu KillControl Lite 1.0.0. Drag down on a card in the app
// switcher to close every app except Cyanide/LiveContainer/lara/SideStore.
// Keep Cyanide in the background. A respring removes it.
//
// v2 changes vs the earlier fix (which produced no log on device):
//  1. First statement logs. If "[JS] [KillControl v2] START" is absent,
//     Cyanide never evaluated this file at all (not a script bug).
//  2. Old-gesture cleanup is best-effort and cannot abort the run.
//     (Earlier version ran cleanup before any log, outside try/catch.)
//  3. Gesture is attached AND enabled before the slow close-all prep,
//     with a haptic target: if you feel a buzz on drag but apps stay,
//     the gesture works and only the close calls failed.
//  4. No notification gate, drag distance 470 -> 120 (~60pt finger travel).
//  5. Every stage logs; prep failure leaves the haptic gesture in place.
(function () {
  var t0 = Date.now();
  var made = [], call = null;
  function say(m) { log("[KillControl v2] " + m + " (" + ((Date.now() - t0) / 1000).toFixed(1) + "s)"); }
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
    function key(n) { return text("killcontrol.v2." + n); }
    function save(n, o) { main(saved, "setObject:forKey:", o, key(n)); return o; }

    // Best-effort removal of v1/original gestures. Never fatal.
    try {
      ["ginsu.killcontrol-lite.gesture", "ginsu.killcontrol-lite.tap",
       "killcontrol.v2.gesture"].forEach(function (k) {
        var g = main(saved, "objectForKey:", text(k));
        if (!isNil(g)) {
          var v = main(g, "view");
          if (!isNil(v)) main(v, "removeGestureRecognizer:", g);
        }
        main(saved, "removeObjectForKey:", text(k));
      });
      say("old gestures cleaned");
    } catch (e) { say("cleanup skipped: " + e); }

    // --- Gesture first ---
    var view = follow(cls("UIApplication"), "sharedApplication",
      "embeddedDisplayWindowScene", "switcherController",
      "contentViewController", "view");
    say("switcher view=" + view);
    var haptic = save("haptic", make("UIImpactFeedbackGenerator", "initWithStyle:", 1));
    var delegate = null;
    try { delegate = save("delegate", make("UIDebuggingInformationOverlayInvokeGestureHandler")); }
    catch (e) { say("no simultaneous delegate: " + e); }
    var gesture = save("gesture",
      make("UISwipeGestureRecognizer", "initWithTarget:action:", haptic, r_sel("impactOccurred")));
    var limits = { _minimumPrimaryMovement: 120, _maximumSecondaryMovement: 200,
      _maximumOppositeMovement: 1000000, _maximumDuration: 1000000,
      _rateOfMinimumMovementDecay: 0, _rateOfMaximumMovementDecay: 0 };
    Object.keys(limits).forEach(function (n) {
      main(gesture, "setValue:forKey:", text(String(limits[n])), text(n));
    });
    main(gesture, "setDirection:", 8); // Down
    if (delegate) main(gesture, "setDelegate:", delegate);
    main(gesture, "setEnabled:", 1);
    main(view, "addGestureRecognizer:", gesture);
    say("gesture attached+enabled (haptic only so far)");

    // --- Close-all prep (failure here leaves haptic diagnostic) ---
    try {
      var prot = ["cyanide", "livecontainer", "lara", "sidestore"];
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
        var op = need(call(call(cls("NSInvocationOperation"), "alloc"),
          "initWithTarget:selector:object:", switcher,
          r_sel("_deleteAppLayoutsMatchingBundleIdentifier:"), bid), "closeOp");
        call(closeCalls, "addObject:", op);
        added++;
      }
      say("prepared " + added + "/" + total);
      var closeAll = save("close-all",
        prepare(fetch(closeCalls, "valueForKey:", text("invocation")),
          "makeObjectsPerformSelector:", r_sel("invoke")));
      main(gesture, "addTarget:action:", call(closeAll, "invocation"), r_sel("invoke"));
      say("ON. Drag a switcher card DOWN. Buzz+close = success, buzz only = close calls failed");
    } catch (e2) {
      say("close prep FAILED (gesture+haptic still on): " + e2);
    }
  } catch (e) {
    log("[KillControl v2] FAILED: " + e);
  }
  try { made.splice(0).forEach(function (o) { call(o, "release"); }); } catch (e) {}
})();

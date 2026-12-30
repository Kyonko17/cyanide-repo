// @param: switch | enabled | Tap Clock to Show Date | true
log("[TapDate v1] START script evaluated");
// TapDate v1 for iPhone 15 Pro Max / iOS 27.0.1 / Cyanide Beta 7.
// Tap the top-left status bar clock -> clock text becomes today's date
// with weekday, e.g. 12月30日(水). The system clock update overwrites it
// again within about a minute, so it reverts by itself.
//
// Mechanism (same invocation pattern as KillControl):
//  1. UIApplication.sharedApplication -> statusBar (guarded by
//     respondsToSelector; no KVC ivar access, so a renamed ivar in
//     iOS 27 cannot raise NSUnknownKeyException in SpringBoard).
//  2. Walk the status bar subview tree (depth <= 5, node cap 120)
//     collecting _UIStatusBarStringView instances. The clock is the
//     one whose text matches HH:MM if text comes back readable,
//     otherwise the first string view (leading region = time).
//  3. Attach a tap recognizer to that view; its target is a prepared
//     NSInvocationOperation: [clockView setText:<date string>].
//     The date string is computed in JS at install time.
//  4. If no clock view is found, attach NOTHING and log FAILED.
//     (iOS 27 may render the bar via SystemStatusUI outside
//     SpringBoard's view tree; then this fails safe, no partial state.)
//
// Known limits:
//  - Date is fixed at install time. After midnight it is stale until
//    reinstall/Update (Cyanide tweaks die at respring anyway).
//  - "12月30日(水)" is wider than the clock; the string view may
//    truncate it. Unverified on device.
//  - SpringBoard's status bar only; in-app bars may not follow.
//  - QuickLoader runs one JS tweak at a time: installing this may
//    replace KillControl as the active QuickLoader package.
(function () {
  var t0 = Date.now();
  var made = [], call = null, failCleanup = null;
  function say(m) { log("[TapDate v1] " + m + " (" + ((Date.now() - t0) / 1000).toFixed(1) + "s)"); }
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
    function prepare(target, method, arg) {
      return own(call(call(cls("NSInvocationOperation"), "alloc"),
        "initWithTarget:selector:object:", target, r_sel(method), arg || 0), method);
    }
    function truthy(v) { return v === true || parseInt(String(v), 16) > 0; }
    function responds(o, sel) {
      try { return truthy(main(o, "respondsToSelector:", r_sel(sel))); }
      catch (e) { return false; }
    }

    var saved = main(main(cls("NSThread"), "mainThread"), "threadDictionary");
    need(saved, "threadDictionary");
    function key(n) { return text("tapdate.v1." + n); }
    function save(n, o) { main(saved, "setObject:forKey:", o, key(n)); return o; }
    failCleanup = function () {
      ["tap"].forEach(function (n) {
        var g = main(saved, "objectForKey:", key(n));
        if (!isNil(g)) { var v = main(g, "view"); if (!isNil(v)) main(v, "removeGestureRecognizer:", g); }
      });
      ["tap", "delegate", "haptic", "show-date", "clock"]
        .forEach(function (n) { main(saved, "removeObjectForKey:", key(n)); });
    };
    // Clean a previous TapDate install. Best-effort, never fatal.
    try { failCleanup(); say("old tap cleaned"); } catch (e) { say("cleanup skipped: " + e); }

    // --- Find the clock string view (read-only traversal) ---
    var app = need(main(cls("UIApplication"), "sharedApplication"), "sharedApplication");
    if (!responds(app, "statusBar")) throw new Error("UIApplication has no statusBar selector");
    var bar = main(app, "statusBar");
    if (isNil(bar)) throw new Error("statusBar nil");
    say("statusBar=" + bar);
    var stringCls = cls("_UIStatusBarStringView");
    var found = [], nodes = 0;
    (function walk(view, depth) {
      if (isNil(view) || depth > 5 || nodes >= 120) return;
      nodes++;
      try {
        if (truthy(main(view, "isKindOfClass:", stringCls))) found.push(view);
      } catch (e) {}
      var subs = null;
      try { subs = main(view, "subviews"); } catch (e) { return; }
      if (isNil(subs)) return;
      var count = parseInt(call(subs, "count"), 16);
      if (!(count >= 0) || count > 200) return;
      for (var i = 0; i < count; i++) walk(call(subs, "objectAtIndex:", i), depth + 1);
    })(bar, 0);
    say("walked " + nodes + " nodes, stringViews=" + found.length);
    if (!found.length) throw new Error("no _UIStatusBarStringView under statusBar (SystemStatusUI?)");

    var clock = null;
    for (var i = 0; i < found.length; i++) {
      var t = null;
      try { t = main(found[i], "text"); } catch (e) {}
      say("stringView[" + i + "]=" + found[i] + " text=" + t);
      if (!clock && typeof t === "string" && /\d{1,2}:\d{2}/.test(t)) clock = found[i];
    }
    if (!clock) { clock = found[0]; say("clock text unreadable, using first stringView"); }
    if (!responds(clock, "setText:")) throw new Error("clock view has no setText:");
    save("clock", clock);

    // --- Date string, computed at install: 12月30日(水) ---
    var now = new Date();
    var wd = ["日", "月", "火", "水", "木", "金", "土"][now.getDay()];
    var dateStr = (now.getMonth() + 1) + "月" + now.getDate() + "日(" + wd + ")";
    say("date string = " + dateStr);
    var showDate = save("show-date", prepare(clock, "setText:", text(dateStr)));

    // --- Tap recognizer on the clock view ---
    var haptic = save("haptic", make("UIImpactFeedbackGenerator", "initWithStyle:", 1));
    var delegate = save("delegate", make("UIDebuggingInformationOverlayInvokeGestureHandler"));
    var tap = save("tap", make("UITapGestureRecognizer",
      "initWithTarget:action:", haptic, r_sel("impactOccurred")));
    main(tap, "addTarget:action:", call(showDate, "invocation"), r_sel("invoke"));
    main(tap, "setCancelsTouchesInView:", 0);
    main(tap, "setDelegate:", delegate);
    main(clock, "setUserInteractionEnabled:", 1);
    main(clock, "addGestureRecognizer:", tap);
    say("ON. Tap the status bar clock -> " + dateStr);
  } catch (e) {
    log("[TapDate v1] FAILED: " + e);
    try { if (failCleanup) failCleanup(); } catch (e2) {}
  }
  try { made.splice(0).forEach(function (o) { call(o, "release"); }); } catch (e) {}
})();

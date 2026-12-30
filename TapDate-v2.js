// @param: switch | enabled | Tap Clock to Show Date | true
log("[TapDate v2] START script evaluated");
// TapDate v2 for iPhone 15 Pro Max / iOS 27.0.1 / Cyanide Beta 7.
// Tap the top-left status bar clock -> clock text becomes today's date
// with weekday, e.g. 12月30日(水). System clock update reverts it
// within about a minute.
//
// v1 FAILED on device: walked 18 nodes under UIApplication.statusBar,
// stringViews=0. Cause: v1 only looked for _UIStatusBarStringView
// (iOS 16 name). Cyanide's own StatBar source notes the iOS 17+ class
// is STUIStatusBarStringView (SystemStatusUI). v2 changes:
//  1. Candidate classes: STUIStatusBarStringView,
//     _UIStatusBarStringView, UILabel (each guarded; a missing class
//     is logged, not fatal).
//  2. Clock detection by content first: any view that responds to
//     text/setText: and whose text matches HH:MM is the clock,
//     whatever its class. Class match is only a fallback ranking.
//  3. Deeper walk (depth 12) and, if statusBar yields no clock,
//     a search of UIApplication.windows: every window is logged,
//     windows whose description mentions StatusBar are walked deep.
//     (SBStatusBarWindow / STUIStatusBarForegroundView live there.)
//  4. Diagnostic dump: class name + description (truncated) for
//     every walked node, capped, so a FAILED log shows the real
//     iOS 27 hierarchy instead of just a count.
//  5. Fallback if a foreground container is found but no clock text
//     view: a hidden date UILabel is added to the container;
//     tapping the bar shows it, tapping the label hides it.
//     Logged as FALLBACK so device results are unambiguous.
//  6. Still no KVC ivar access anywhere; every optional selector is
//     respondsToSelector:-guarded. If nothing is found, attach
//     NOTHING and log FAILED (no partial state).
//
// Known limits (same as v1):
//  - Date fixed at install time; reinstall/Update after midnight.
//  - Date string wider than clock; may truncate. Unverified.
//  - QuickLoader runs one JS tweak at a time; may replace
//    KillControl as the active package.
(function () {
  var t0 = Date.now();
  var made = [], call = null, failCleanup = null;
  function say(m) { log("[TapDate v2] " + m + " (" + ((Date.now() - t0) / 1000).toFixed(1) + "s)"); }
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
    function tryClass(n) {
      try { var c = r_class(n); return isNil(c) ? null : c; } catch (e) { return null; }
    }
    function cls(n) { return need(tryClass(n), n); }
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
    function str(v) { return typeof v === "string" ? v : null; }
    function className(o) {
      try {
        var c = main(o, "class");
        if (isNil(c)) return "?";
        var d = str(main(c, "description"));
        return d || String(c);
      } catch (e) { return "?"; }
    }
    function desc(o) {
      try {
        var d = str(main(o, "description"));
        return d ? d.replace(/\s+/g, " ").slice(0, 140) : String(o);
      } catch (e) { return String(o); }
    }

    var saved = main(main(cls("NSThread"), "mainThread"), "threadDictionary");
    need(saved, "threadDictionary");
    function keyFor(prefix, n) { return text(prefix + n); }
    function save(n, o) { main(saved, "setObject:forKey:", o, keyFor("tapdate.v2.", n)); return o; }
    failCleanup = function () {
      ["tapdate.v1.", "tapdate.v2."].forEach(function (prefix) {
        ["tap", "label-tap"].forEach(function (n) {
          var g = main(saved, "objectForKey:", keyFor(prefix, n));
          if (!isNil(g)) { var v = main(g, "view"); if (!isNil(v)) main(v, "removeGestureRecognizer:", g); }
        });
        var label = main(saved, "objectForKey:", keyFor(prefix, "label"));
        if (!isNil(label)) { try { main(label, "removeFromSuperview"); } catch (e) {} }
        ["tap", "label-tap", "delegate", "haptic", "show-date", "hide-date", "clock", "label", "container"]
          .forEach(function (n) { main(saved, "removeObjectForKey:", keyFor(prefix, n)); });
      });
    };
    try { failCleanup(); say("old tap cleaned"); } catch (e) { say("cleanup skipped: " + e); }

    // --- Candidate classes (existence logged, none fatal) ---
    var stringClasses = ["STUIStatusBarStringView", "_UIStatusBarStringView", "UILabel"]
      .map(function (n) { var c = tryClass(n); say("class " + n + " = " + (c || "MISSING")); return c; })
      .filter(function (c) { return !!c; });
    function classList(names) {
      return names.map(function (n) {
        var c = tryClass(n); say("class " + n + " = " + (c || "MISSING")); return c;
      }).filter(function (c) { return !!c; });
    }
    // Foreground view preferred for the overlay fallback; the wrapper /
    // bar itself is only a weaker candidate (layout-managed).
    var foregroundClasses = classList(["STUIStatusBarForegroundView", "_UIStatusBarForegroundView"]);
    var weakContainerClasses = classList(["STUIStatusBar", "STUIStatusBar_Wrapper"]);

    var clock = null, clockWhy = "", stringViews = [], container = null;
    var visited = {}, nodes = 0, dumpLines = 0;
    var NODE_CAP = 400, DUMP_CAP = 90, TIME_CAP = 6000;
    function isKind(o, classes) {
      for (var i = 0; i < classes.length; i++) {
        try { if (truthy(main(o, "isKindOfClass:", classes[i]))) return true; } catch (e) {}
      }
      return false;
    }
    function walk(view, depth, rootName) {
      if (isNil(view) || depth > 12 || nodes >= NODE_CAP) return;
      if (Date.now() - t0 > TIME_CAP) return;
      var ptr = String(view);
      if (visited[ptr]) return;
      visited[ptr] = 1;
      nodes++;
      var cn = className(view);
      if (dumpLines < DUMP_CAP) {
        dumpLines++;
        say("node[" + rootName + " d" + depth + "] " + cn + " " + desc(view));
      }
      if (foregroundClasses.length && isKind(view, foregroundClasses)) {
        if (container !== view) { container = view; say("container candidate (foreground) " + cn + " " + view); }
      } else if (!container && weakContainerClasses.length && isKind(view, weakContainerClasses)) {
        container = view; say("container candidate (weak) " + cn + " " + view);
      }
      var isString = stringClasses.length && isKind(view, stringClasses);
      if (isString) stringViews.push(view);
      if (!clock && responds(view, "text") && responds(view, "setText:")) {
        var t = null;
        try { t = str(main(view, "text")); } catch (e) {}
        if (t !== null && t.length) say("textView " + cn + " text='" + t + "'");
        if (t && /^\s*\d{1,2}:\d{2}/.test(t)) {
          clock = view; clockWhy = "text HH:MM in " + cn;
          say("CLOCK by text: " + cn + " '" + t + "'");
        }
      }
      var subs = null;
      try { subs = main(view, "subviews"); } catch (e) { return; }
      if (isNil(subs)) return;
      var count = parseInt(call(subs, "count"), 16);
      if (!(count >= 0) || count > 200) return;
      for (var i = 0; i < count; i++) walk(call(subs, "objectAtIndex:", i), depth + 1, rootName);
    }

    var app = need(main(cls("UIApplication"), "sharedApplication"), "sharedApplication");

    // Root 1: UIApplication.statusBar (v1 root; 18 nodes, no string view)
    if (responds(app, "statusBar")) {
      var bar = main(app, "statusBar");
      say("statusBar=" + bar + " class=" + (isNil(bar) ? "nil" : className(bar)));
      if (!isNil(bar)) walk(bar, 0, "statusBar");
    } else say("UIApplication has no statusBar selector");
    say("after statusBar: nodes=" + nodes + " stringViews=" + stringViews.length +
        " clock=" + !!clock + " container=" + !!container);

    // Root 2: all windows; walk StatusBar-ish windows deep
    if (!clock && responds(app, "windows")) {
      var wins = main(app, "windows");
      var wcount = isNil(wins) ? 0 : parseInt(call(wins, "count"), 16);
      say("windows count=" + wcount);
      if (wcount > 0 && wcount <= 64) {
        for (var w = 0; w < wcount && !clock; w++) {
          var win = call(wins, "objectAtIndex:", w);
          if (isNil(win)) continue;
          var wd = desc(win);
          say("window[" + w + "] " + className(win) + " " + wd);
          if (/StatusBar/.test(wd) || /StatusBar/.test(className(win))) {
            walk(win, 0, "window" + w);
            say("after window" + w + ": nodes=" + nodes +
                " stringViews=" + stringViews.length + " clock=" + !!clock);
          }
        }
      }
    }

    // Fallback ranking: first string-class view that can setText:
    if (!clock) {
      for (var s = 0; s < stringViews.length; s++) {
        if (responds(stringViews[s], "setText:")) {
          clock = stringViews[s];
          clockWhy = "first stringView " + className(clock);
          say("CLOCK by class fallback: " + clockWhy);
          break;
        }
      }
    }

    var now = new Date();
    var wd2 = ["日", "月", "火", "水", "木", "金", "土"][now.getDay()];
    var dateStr = (now.getMonth() + 1) + "月" + now.getDate() + "日(" + wd2 + ")";
    say("date string = " + dateStr);

    var haptic = save("haptic", make("UIImpactFeedbackGenerator", "initWithStyle:", 1));
    var delegate = save("delegate", make("UIDebuggingInformationOverlayInvokeGestureHandler"));
    function addTap(view, invocation, saveName) {
      var tap = save(saveName, make("UITapGestureRecognizer",
        "initWithTarget:action:", haptic, r_sel("impactOccurred")));
      main(tap, "addTarget:action:", call(invocation, "invocation"), r_sel("invoke"));
      main(tap, "setCancelsTouchesInView:", 0);
      main(tap, "setDelegate:", delegate);
      main(view, "setUserInteractionEnabled:", 1);
      main(view, "addGestureRecognizer:", tap);
      return tap;
    }

    if (clock) {
      save("clock", clock);
      var showDate = save("show-date", prepare(clock, "setText:", text(dateStr)));
      addTap(clock, showDate, "tap");
      say("ON (" + clockWhy + "). Tap the status bar clock -> " + dateStr);
    } else if (container) {
      // No clock text view anywhere, but a foreground container exists:
      // overlay a hidden date label; bar tap shows, label tap hides.
      save("container", container);
      var label = save("label", make("UILabel"));
      main(label, "setText:", text(dateStr));
      main(label, "setNumberOfLines:", 1);
      var UIColor = tryClass("UIColor");
      if (UIColor) {
        try {
          main(label, "setBackgroundColor:", main(UIColor, "blackColor"));
          main(label, "setTextColor:", main(UIColor, "whiteColor"));
        } catch (e) {}
      }
      try { main(label, "sizeToFit"); } catch (e) {}
      main(label, "setHidden:", 1);
      main(container, "addSubview:", label);
      var showLabel = save("show-date", prepare(label, "setHidden:", 0));
      var hideLabel = save("hide-date", prepare(label, "setHidden:", 1));
      addTap(container, showLabel, "tap");
      addTap(label, hideLabel, "label-tap");
      say("ON FALLBACK overlay on " + className(container) +
          ". Tap status bar -> " + dateStr + ", tap label to hide");
    } else {
      throw new Error("no clock text view and no status bar container " +
        "(nodes=" + nodes + " stringViews=" + stringViews.length + ") - see node dump above");
    }
  } catch (e) {
    log("[TapDate v2] FAILED: " + e);
    try { if (failCleanup) failCleanup(); } catch (e2) {}
  }
  try { made.splice(0).forEach(function (o) { call(o, "release"); }); } catch (e) {}
})();

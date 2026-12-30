// @param: switch | enabled | Tap Clock to Show Date | true
log("[TapDate v3] START script evaluated");
// TapDate v3 for iPhone 15 Pro Max / iOS 27.0.1 / Cyanide Beta 7.
// Tap the top-left status bar clock -> date with weekday, e.g.
// 12月30日(水). System clock update reverts it within about a minute.
// Test on the HOME SCREEN (in an app, the visible status bar belongs
// to that app's process, not SpringBoard).
//
// v2 device result: ON logged, tap did nothing, no date.
// Diagnosis from the v2 log (2026-12-30 21:27):
//  1. r_msg2/r_msg2_main return object pointers as hex strings; they
//     do NOT decode NSString contents. Every className/description/
//     text read in v2 came back as "0x..." (the text values were
//     NSTaggedPointerString pointers). So HH:MM detection could
//     never match, and the windows walk never ran because window
//     descriptions were hex, not text. Only the statusBar root was
//     walked: 18 nodes, 2 string views, clock=false.
//  2. "CLOCK by class fallback: first stringView 0x78190669a0" - that
//     address is not in the node dump because the dump printed
//     class/description pointers, never the view pointer itself.
//     The view may be real but unidentified: with 2 string views
//     (clock + battery % are the usual pair), first-in-DFS may be
//     the battery, and tapping the clock then does nothing.
//  3. v2 enabled userInteractionEnabled only on that one view. If
//     any ancestor (foreground view / status bar / window) has
//     interaction disabled, hit-testing skips the whole subtree and
//     the tap never fires - no buzz, no date. KillControl's gesture
//     worked on the switcher content view, which is interaction-
//     enabled by default; the status bar chain likely is not.
//  4. The date NSString was own()ed and released at script end,
//     retained only if NSInvocationOperation retains its object
//     argument. v3 also saves it in the thread dictionary.
//
// v3 changes (diagnostic-first, every outcome distinguishable):
//  1. Clock identification without reading string contents:
//     [text length] and [text isEqualToString:] against the current
//     time in HH:MM / H:MM / 12-hour forms (now +/- 1 minute).
//     BOOL/NSUInteger returns are parseable (v2 proved respondsTo-
//     Selector:/isKindOfClass:/count return hex numbers). Per-view
//     log: pointer, class-kind flags, text length, time match,
//     interaction/hidden state, superview and window pointers.
//  2. Tap recognizers on the foreground container, the statusBar
//     root, AND every string view (deduped by pointer), all with
//     the KillControl pattern: haptic impactOccurred target +
//     NSInvocation invoke target, cancelsTouchesInView=NO,
//     UIDebuggingInformationOverlayInvokeGestureHandler delegate.
//  3. userInteractionEnabled=YES on every tap target and on the
//     whole superview chain of each string view up to the window.
//  4. setText: date on the identified clock only; if identification
//     fails, on ALL string views (diagnostic: battery % showing the
//     date still proves tap+setText work). Date string saved in the
//     thread dictionary; retainArguments called when available.
//  5. Status-bar windows found by class (SBStatusBarWindow etc. via
//     isKindOfClass:), not by description text, and walked too.
//  6. Buzz = tap reached a recognizer. Buzz + no date = setText:
//     not visible on these views (next step would be an overlay
//     label, the StatBar route). No buzz = touches still not
//     reaching SpringBoard's status bar views.
//  7. Full cleanup of v1/v2/v3 taps/label/keys; failure attaches
//     nothing partial. No KVC ivar access; no struct/float args or
//     returns anywhere (frame/alpha/windowLevel deliberately unused).
//
// Known limits: date fixed at install time (reinstall/Update after
// midnight); date wider than clock may truncate; QuickLoader runs
// one JS tweak at a time, so this may replace KillControl.
(function () {
  var t0 = Date.now();
  var made = [], call = null, failCleanup = null;
  function say(m) { log("[TapDate v3] " + m + " (" + ((Date.now() - t0) / 1000).toFixed(1) + "s)"); }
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
      var op = own(call(call(cls("NSInvocationOperation"), "alloc"),
        "initWithTarget:selector:object:", target, r_sel(method), arg || 0), method);
      try {
        var inv = call(op, "invocation");
        if (!isNil(inv) && truthy(main(inv, "respondsToSelector:", r_sel("retainArguments"))))
          main(inv, "retainArguments");
      } catch (e) {}
      return op;
    }
    // BOOL / NSUInteger returns arrive as hex strings ("0x1", "0x15");
    // v2 device log proved this for respondsToSelector:/isKindOfClass:/
    // count (windows count printed 21 = parseInt("0x15", 16)).
    function truthy(v) { return v === true || parseInt(String(v), 16) > 0; }
    function num(v) { var n = parseInt(String(v), 16); return isNaN(n) ? -1 : n; }
    function responds(o, sel) {
      try { return truthy(main(o, "respondsToSelector:", r_sel(sel))); }
      catch (e) { return false; }
    }
    function boolProp(o, sel) {
      try { return responds(o, sel) ? truthy(main(o, sel)) : null; } catch (e) { return null; }
    }

    var saved = main(main(cls("NSThread"), "mainThread"), "threadDictionary");
    need(saved, "threadDictionary");
    var TAP_NAMES = ["tap", "label-tap", "tap-container", "tap-bar",
      "tap-sv0", "tap-sv1", "tap-sv2", "tap-sv3", "tap-sv4", "tap-sv5", "tap-sv6", "tap-sv7"];
    var KEY_NAMES = TAP_NAMES.concat(["delegate", "haptic", "show-date", "hide-date",
      "show-date0", "show-date1", "show-date2", "show-date3",
      "show-date4", "show-date5", "show-date6", "show-date7",
      "clock", "label", "container", "date-string"]);
    function keyFor(prefix, n) { return text(prefix + n); }
    function save(n, o) { main(saved, "setObject:forKey:", o, keyFor("tapdate.v3.", n)); return o; }
    failCleanup = function () {
      ["tapdate.v1.", "tapdate.v2.", "tapdate.v3."].forEach(function (prefix) {
        TAP_NAMES.forEach(function (n) {
          try {
            var g = main(saved, "objectForKey:", keyFor(prefix, n));
            if (!isNil(g)) { var v = main(g, "view"); if (!isNil(v)) main(v, "removeGestureRecognizer:", g); }
          } catch (e) {}
        });
        try {
          var label = main(saved, "objectForKey:", keyFor(prefix, "label"));
          if (!isNil(label)) main(label, "removeFromSuperview");
        } catch (e) {}
        KEY_NAMES.forEach(function (n) {
          try { main(saved, "removeObjectForKey:", keyFor(prefix, n)); } catch (e) {}
        });
      });
    };
    try { failCleanup(); say("old taps cleaned"); } catch (e) { say("cleanup skipped: " + e); }

    // --- Candidate classes (existence logged, none fatal) ---
    function classList(names) {
      return names.map(function (n) {
        var c = tryClass(n); say("class " + n + " = " + (c || "MISSING"));
        return c ? { name: n, cls: c } : null;
      }).filter(function (c) { return !!c; });
    }
    var stringClasses = classList(["STUIStatusBarStringView", "_UIStatusBarStringView", "UILabel"]);
    var foregroundClasses = classList(["STUIStatusBarForegroundView", "_UIStatusBarForegroundView"]);
    var weakContainerClasses = classList(["STUIStatusBar", "STUIStatusBar_Wrapper"]);
    var statusWindowClasses = classList(
      ["SBStatusBarWindow", "STUIStatusBarWindow", "_UIStatusBarWindow", "UIStatusBarWindow"]);
    function kindOf(o, entries) {
      var hits = [];
      entries.forEach(function (en) {
        try { if (truthy(main(o, "isKindOfClass:", en.cls))) hits.push(en.name); } catch (e) {}
      });
      return hits;
    }

    var stringViews = [], container = null, barRoot = null;
    var visited = {}, nodes = 0;
    var NODE_CAP = 600, TIME_CAP = 8000;
    function walk(view, depth, rootName) {
      if (isNil(view) || depth > 12 || nodes >= NODE_CAP) return;
      if (Date.now() - t0 > TIME_CAP) return;
      var ptr = String(view);
      if (visited[ptr]) return;
      visited[ptr] = 1;
      nodes++;
      if (kindOf(view, foregroundClasses).length) {
        if (String(container) !== ptr) { container = view; say("container (foreground) " + ptr + " via " + rootName); }
      } else if (!container && kindOf(view, weakContainerClasses).length) {
        container = view; say("container (weak) " + ptr + " via " + rootName);
      }
      if (kindOf(view, stringClasses).length) stringViews.push(view);
      var subs = null;
      try { subs = main(view, "subviews"); } catch (e) { return; }
      if (isNil(subs)) return;
      var count = num(call(subs, "count"));
      if (count < 0 || count > 200) return;
      for (var i = 0; i < count; i++) walk(call(subs, "objectAtIndex:", i), depth + 1, rootName);
    }

    var app = need(main(cls("UIApplication"), "sharedApplication"), "sharedApplication");

    // Root 1: UIApplication.statusBar (v2: 18 nodes, 2 string views)
    if (responds(app, "statusBar")) {
      var bar = main(app, "statusBar");
      say("statusBar=" + bar);
      if (!isNil(bar)) { barRoot = bar; walk(bar, 0, "statusBar"); }
    } else say("UIApplication has no statusBar selector");
    say("after statusBar: nodes=" + nodes + " stringViews=" + stringViews.length +
        " container=" + container);

    // Root 2: status-bar windows, identified by class (v2 used
    // description text, which is hex and never matched).
    if (responds(app, "windows")) {
      var wins = main(app, "windows");
      var wcount = isNil(wins) ? 0 : num(call(wins, "count"));
      say("windows count=" + wcount);
      if (wcount > 0 && wcount <= 64) {
        for (var w = 0; w < wcount; w++) {
          var win = call(wins, "objectAtIndex:", w);
          if (isNil(win)) continue;
          var wk = kindOf(win, statusWindowClasses);
          say("window[" + w + "] " + win + " statusBarClass=" + (wk.join(",") || "no") +
              " key=" + boolProp(win, "isKeyWindow"));
          if (wk.length) {
            walk(win, 0, "window" + w);
            say("after window" + w + ": nodes=" + nodes + " stringViews=" + stringViews.length);
          }
        }
      }
    }

    // --- Identify the clock without decoding NSString contents ---
    var now = new Date();
    var wd2 = ["日", "月", "火", "水", "木", "金", "土"][now.getDay()];
    var dateStr = (now.getMonth() + 1) + "月" + now.getDate() + "日(" + wd2 + ")";
    function timeForms(d) {
      var h = d.getHours(), m = d.getMinutes();
      var mm = (m < 10 ? "0" : "") + m;
      var h12 = h % 12; if (h12 === 0) h12 = 12;
      return [(h < 10 ? "0" : "") + h + ":" + mm, h + ":" + mm,
              (h12 < 10 ? "0" : "") + h12 + ":" + mm, h12 + ":" + mm];
    }
    var candidates = [];
    [-60000, 0, 60000].forEach(function (off) {
      timeForms(new Date(now.getTime() + off)).forEach(function (f) {
        if (candidates.indexOf(f) < 0) candidates.push(f);
      });
    });
    say("date string = " + dateStr + ", time candidates = " + candidates.join(" "));

    var clock = null;
    stringViews.forEach(function (v, i) {
      var kinds = kindOf(v, stringClasses).join(",");
      var len = -1, matched = null;
      if (responds(v, "text")) {
        var tp = null;
        try { tp = main(v, "text"); } catch (e) {}
        if (!isNil(tp)) {
          try { len = num(main(tp, "length")); } catch (e) {}
          for (var c = 0; c < candidates.length && !matched; c++) {
            try {
              if (truthy(main(tp, "isEqualToString:", text(candidates[c]))))
                matched = candidates[c];
            } catch (e) {}
          }
        }
      }
      var sup = null, win2 = null;
      try { sup = main(v, "superview"); } catch (e) {}
      try { win2 = main(v, "window"); } catch (e) {}
      say("sv[" + i + "] " + v + " kinds=" + kinds + " textLen=" + len +
          " timeMatch=" + (matched || "no") +
          " interaction=" + boolProp(v, "isUserInteractionEnabled") +
          " hidden=" + boolProp(v, "isHidden") +
          " superview=" + sup + " window=" + win2);
      if (matched && !clock) clock = v;
    });
    say("clock identified = " + (clock || "NO (will setText all string views)"));

    if (!stringViews.length && !container && !barRoot)
      throw new Error("no string views, no container, no statusBar (nodes=" + nodes + ")");

    var dateObj = save("date-string", text(dateStr));
    var haptic = save("haptic", make("UIImpactFeedbackGenerator", "initWithStyle:", 1));
    var delegate = save("delegate", make("UIDebuggingInformationOverlayInvokeGestureHandler"));

    // Enable interaction on a view and its whole superview chain:
    // a disabled ancestor makes hit-testing skip the subtree (v2 bug
    // candidate #3). Bounded, pointer-deduped, best-effort.
    var interactionDone = {};
    function enableChain(view, label) {
      var v = view, hops = 0;
      while (!isNil(v) && hops < 10) {
        var ptr = String(v);
        if (!interactionDone[ptr]) {
          interactionDone[ptr] = 1;
          try {
            var before = boolProp(v, "isUserInteractionEnabled");
            main(v, "setUserInteractionEnabled:", 1);
            say("interaction " + label + " " + ptr + " " + before + " -> 1");
          } catch (e) { say("interaction failed " + ptr + ": " + e); }
        }
        var sup = null;
        try { sup = main(v, "superview"); } catch (e) {}
        if (isNil(sup) || String(sup) === ptr) break;
        v = sup; hops++;
      }
    }

    var showOps = [];
    function addTap(view, saveName) {
      var tap = save(saveName, make("UITapGestureRecognizer",
        "initWithTarget:action:", haptic, r_sel("impactOccurred")));
      showOps.forEach(function (op) {
        main(tap, "addTarget:action:", call(op, "invocation"), r_sel("invoke"));
      });
      main(tap, "setCancelsTouchesInView:", 0);
      main(tap, "setDelegate:", delegate);
      main(view, "addGestureRecognizer:", tap);
      var recs = null, rc = -1;
      try { recs = main(view, "gestureRecognizers"); } catch (e) {}
      if (!isNil(recs)) { try { rc = num(call(recs, "count")); } catch (e) {} }
      say("tap attached " + saveName + " -> view " + view + " recognizersNow=" + rc);
      return tap;
    }

    if (stringViews.length) {
      var targets = clock ? [clock] : stringViews.slice(0, 8);
      targets.forEach(function (v, i) {
        showOps.push(save("show-date" + i, prepare(v, "setText:", dateObj)));
      });
      if (clock) save("clock", clock);
      stringViews.forEach(function (v, i) { enableChain(v, "sv" + i); });
      if (container) enableChain(container, "container");
      if (barRoot) enableChain(barRoot, "bar");
      var tapped = {}, tapCount = 0;
      function tapOnce(view, name) {
        if (!view || isNil(view) || tapped[String(view)]) return;
        tapped[String(view)] = 1;
        addTap(view, name); tapCount++;
      }
      tapOnce(container, "tap-container");
      tapOnce(barRoot, "tap-bar");
      stringViews.slice(0, 8).forEach(function (v, i) { tapOnce(v, "tap-sv" + i); });
      say("ON taps=" + tapCount + " setTextTargets=" + targets.length +
          " clockIdentified=" + !!clock + ". HOME SCREEN, tap clock -> buzz + " + dateStr +
          " (buzz only = setText invisible; no buzz = touch not reaching)");
    } else {
      // No string views anywhere, but a container/bar exists: overlay
      // a hidden date label (StatBar-style anchor), bar tap shows it,
      // label tap hides it. Logged as FALLBACK, unambiguous on device.
      var anchor = container || barRoot;
      save("container", anchor);
      var label = save("label", make("UILabel"));
      main(label, "setText:", dateObj);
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
      main(anchor, "addSubview:", label);
      showOps.push(save("show-date0", prepare(label, "setHidden:", 0)));
      enableChain(anchor, "anchor");
      addTap(anchor, "tap-container");
      // No label-tap-to-hide: the label is a subview of the anchor, so
      // a tap on it would fire BOTH recognizers (ancestor recognizers
      // are eligible for touches in descendants) and show/hide would
      // race. The label stays until respring/reinstall instead.
      say("ON FALLBACK overlay on " + anchor + ". Tap status bar -> buzz + " + dateStr +
          " (stays until respring)");
    }
  } catch (e) {
    log("[TapDate v3] FAILED: " + e);
    try { if (failCleanup) failCleanup(); } catch (e2) {}
  }
  try { made.splice(0).forEach(function (o) { call(o, "release"); }); } catch (e) {}
})();

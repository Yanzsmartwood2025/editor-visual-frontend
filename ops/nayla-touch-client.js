/* AJN touch policy for the pinned Selkies 2.3.1 dashboard.
   Uses its native same-origin messages, not a substitute gamepad protocol. */
(function (w) {
  "use strict";
  if (!w || w.__AJN_TOUCH_V1__) return;
  w.__AJN_TOUCH_V1__ = true;
  const s = { role: null, settings: null, input: null, visible: false,
    automaticDone: false, requestedEnable: false, touched: false };
  const send = (type, fields = {}) => w.postMessage({ type, ...fields }, w.location.origin);
  const excluded = () => /^(#shared|#player[234]|#display2)/i.test(w.location.hash || "");
  const touches = () => s.touched || w.matchMedia("(pointer: coarse)").matches ||
    Number(w.navigator.maxTouchPoints || 0) > 0;
  const controller = () => !excluded() && s.role === "controller";
  const permitted = () => controller() && s.settings &&
    s.settings.gamepad_enabled?.value !== false &&
    s.settings.ui_sidebar_show_gamepads?.value !== false;
  const physical = () => {
    try { return Array.from(w.navigator.getGamepads?.() || []).some(p =>
      p && p.connected && p.id !== "Universal Touch Gamepad" && p.mapping === "standard"); }
    catch { return false; }
  };
  function enable() {
    if (!s.requestedEnable) { s.requestedEnable = true; send("gamepadControl", {enabled:true}); }
  }
  function chooseDefault() {
    if (s.automaticDone || !permitted() || !touches() ||
        s.settings.gamepad_on_start?.value !== true || s.input === null ||
        !w.document.getElementById("touch-gamepad-host")) return;
    if (s.visible || physical()) { s.automaticDone = true; return; }
    if (!s.input) { enable(); return; }
    s.automaticDone = true;
    send("toggleTouchGamepad");
  }
  w.addEventListener("message", e => {
    if (e.source !== w || e.origin !== w.location.origin || !e.data || typeof e.data !== "object") return;
    const d = e.data;
    if (d.type === "clientRoleUpdate") { s.role = d.role; }
    else if (d.type === "serverSettings") {
      s.settings = d.payload && typeof d.payload === "object" ? d.payload : null;
    } else if (d.type === "sidebarButtonStatusUpdate" || d.type === "pipelineStatusUpdate") {
      if (typeof d.gamepad === "boolean") { s.input = d.gamepad; if (s.input) s.requestedEnable = false; }
    } else if (d.type === "TOUCH_GAMEPAD_SETUP" || d.type === "TOUCH_GAMEPAD_VISIBILITY") {
      if (d.payload?.targetDivId !== "touch-gamepad-host" || typeof d.payload.visible !== "boolean") return;
      s.visible = d.payload.visible;
      s.automaticDone = true; // honor the user's explicit hide/show during this visit
      if (s.visible && permitted() && s.input === false) enable();
      return;
    } else if (d.type === "gamepadControl") {
      // Do not override a requested manual off. A later explicit overlay tap may re-enable it.
      if (d.enabled === false && controller()) {
        s.input = false; s.requestedEnable = false; s.automaticDone = true;
      }
      return;
    } else return;
    chooseDefault();
  });
  w.addEventListener("touchstart", () => { s.touched = true; chooseDefault(); },
    {once:true,capture:true,passive:true});
})(typeof window === "undefined" ? null : window);

// Pauses the flow for 8 seconds without looking at the screen.
//
// WHY A FIXED PAUSE: Maestro has no "sleep" step, and its waits work by reading
// the screen over and over. If a read lands exactly as the app swaps its loading
// screen for the first real one, the iOS driver fails with
// kAXErrorInvalidUIElement and the whole flow dies. `retry` and `optional` don't
// help, because that is a driver error rather than a failed step. So we stay
// quiet until the app has normally finished opening (about 6-7 seconds).
const end = Date.now() + 8000;
while (Date.now() < end) {
  // busy-wait: timers aren't available in Maestro scripts
}

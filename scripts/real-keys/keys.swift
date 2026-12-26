import AppKit
import CoreGraphics

// Types real keyboard events (the OS event stream, like a person at the keyboard) into one app.
// Browser shortcuts such as extension commands only fire for these, not for CDP/Playwright input.
//
// Usage: keys --preflight | keys <pid> <step>...
//   steps: ctrl-down ctrl-up shift-down shift-up alt-down alt-up tab period esc enter
//          cmd-l 0-9 a-z left right wait:<ms> move:<x>,<y> (pointer, screen points)
// Brings <pid> to the front first. Before every step it checks that <pid> is still frontmost;
// if not (someone clicked elsewhere), it lets go of held modifiers and exits 3, so keystrokes
// never land in another app. After a move:<x>,<y> it also checks the pointer stays there; if it
// moved, a person is using the Mac and the result would not be the extension's: exit 4.
let args = Array(CommandLine.arguments.dropFirst())
// macOS silently drops synthetic input without this permission, including the pointer park.
// Check in the actual event sender before activating another application.
guard CGPreflightPostEventAccess() else {
  FileHandle.standardError.write("keys: macOS denied event posting. Check the launching app in System Settings › Privacy & Security › Accessibility.\n".data(using: .utf8)!)
  exit(2)
}
if args == ["--preflight"] { exit(0) }
guard let pid = Int32(args.first ?? ""), let app = NSRunningApplication(processIdentifier: pid) else {
  FileHandle.standardError.write("keys: no app with that pid\n".data(using: .utf8)!)
  exit(2)
}
// Without it macOS drops every event silently, and the pointer check below would blame a person.
guard CGPreflightPostEventAccess() else {
  FileHandle.standardError.write("keys: the app running this has no Accessibility permission (System Settings › Privacy & Security › Accessibility)\n".data(using: .utf8)!)
  exit(2)
}
app.activate()
usleep(400_000)

let src = CGEventSource(stateID: .hidSystemState)
var flags: CGEventFlags = []
var held: [CGKeyCode] = []

func post(_ code: CGKeyCode, _ down: Bool) {
  let e = CGEvent(keyboardEventSource: src, virtualKey: code, keyDown: down)!
  e.flags = flags
  e.post(tap: .cghidEventTap)
}

func modifier(_ code: CGKeyCode, _ mask: CGEventFlags, _ down: Bool) {
  if down { flags.insert(mask); held.append(code) } else { flags.remove(mask); held.removeAll { $0 == code } }
  post(code, down)
}

func tap(_ code: CGKeyCode) {
  post(code, true)
  usleep(30_000)
  post(code, false)
}

func releaseAll() {
  for code in held.reversed() { post(code, false) }
  held.removeAll()
  flags = []
}

let plainKeys: [String: CGKeyCode] = [
  "0": 29, "1": 18, "2": 19, "3": 20, "4": 21, "5": 23, "6": 22, "7": 26, "8": 28, "9": 25,
  "a": 0, "b": 11, "c": 8, "d": 2, "e": 14, "f": 3, "g": 5, "h": 4, "i": 34, "j": 38, "k": 40,
  "l": 37, "m": 46, "n": 45, "o": 31, "p": 35, "q": 12, "r": 15, "s": 1, "t": 17, "u": 32,
  "v": 9, "w": 13, "x": 7, "y": 16, "z": 6, "left": 123, "right": 124, "down": 125, "up": 126,
  "backspace": 51, "delete": 117,
]

var parkedAt: CGPoint?
func pointerMoved() -> Bool {
  guard let p = parkedAt, let now = CGEvent(source: nil)?.location else { return false }
  return abs(now.x - p.x) > 2 || abs(now.y - p.y) > 2
}
for step in args.dropFirst() {
  guard NSWorkspace.shared.frontmostApplication?.processIdentifier == pid else {
    releaseAll()
    let name = NSWorkspace.shared.frontmostApplication?.localizedName ?? "?"
    FileHandle.standardError.write("keys: \(name) is in front, not the test browser; stopped\n".data(using: .utf8)!)
    exit(3)
  }
  if pointerMoved() {
    releaseAll()
    FileHandle.standardError.write("keys: the pointer moved during the run (someone is using the Mac); stopped\n".data(using: .utf8)!)
    exit(4)
  }
  switch step {
  case "ctrl-down": modifier(59, .maskControl, true)
  case "ctrl-up": modifier(59, .maskControl, false)
  case "shift-down": modifier(56, .maskShift, true)
  case "shift-up": modifier(56, .maskShift, false)
  case "alt-down": modifier(58, .maskAlternate, true)
  case "alt-up": modifier(58, .maskAlternate, false)
  case "tab": tap(48)
  case "period": tap(47)
  case "esc": tap(53)
  case "enter": tap(36)
  case "cmd-l":
    modifier(55, .maskCommand, true); tap(37); modifier(55, .maskCommand, false)
  default:
    if step.hasPrefix("wait:"), let ms = UInt32(step.dropFirst(5)) { usleep(ms * 1000) }
    else if step.hasPrefix("move:") {
      let xy = step.dropFirst(5).split(separator: ",").compactMap { Double($0) }
      guard xy.count == 2 else { releaseAll(); exit(2) }
      CGEvent(mouseEventSource: nil, mouseType: .mouseMoved,
              mouseCursorPosition: CGPoint(x: xy[0], y: xy[1]), mouseButton: .left)?.post(tap: .cghidEventTap)
      usleep(50_000)
      parkedAt = CGPoint(x: xy[0], y: xy[1])
    }
    else if let c = plainKeys[step] { tap(c) }
    else {
      releaseAll()
      FileHandle.standardError.write("keys: unknown step \(step)\n".data(using: .utf8)!)
      exit(2)
    }
  }
  usleep(40_000)
}
releaseAll()
if pointerMoved() {
  FileHandle.standardError.write("keys: the pointer moved during the run (someone is using the Mac)\n".data(using: .utf8)!)
  exit(4)
}

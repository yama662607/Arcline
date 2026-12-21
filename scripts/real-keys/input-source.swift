// Prints the selected keyboard input source; with an argument, selects that one first.
//   input-source                                 → com.justsystems.inputmethod.atok36.Japanese
//   input-source com.apple.keylayout.ABC         → selects ABC, prints it
// Exit status 1 when no enabled input source has that id.
import Carbon
import Foundation

func current() -> String {
  let source = TISCopyCurrentKeyboardInputSource().takeRetainedValue()
  let id = TISGetInputSourceProperty(source, kTISPropertyInputSourceID)
  return Unmanaged<CFString>.fromOpaque(id!).takeUnretainedValue() as String
}

let args = CommandLine.arguments
if args.count > 1 {
  let filter = [kTISPropertyInputSourceID: args[1]] as CFDictionary
  guard let list = TISCreateInputSourceList(filter, false)?.takeRetainedValue() as? [TISInputSource],
    let source = list.first
  else {
    FileHandle.standardError.write("no enabled input source \(args[1])\n".data(using: .utf8)!)
    exit(1)
  }
  TISSelectInputSource(source)
  usleep(300_000)
}
print(current())

import AVFAudio
import ExpoModulesCore

public final class InputMuteModule: Module {
  public func definition() -> ModuleDefinition {
    Name("InputMute")
    Function("isInputMuted") { () -> Bool in
      guard #available(iOS 17.0, *) else { return false }
      return AVAudioApplication.shared.isInputMuted
    }
  }
}

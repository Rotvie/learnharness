import ExpoModulesCore
import ObjectiveC
import UIKit

public final class PasteImagesModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PasteImages")
    OnCreate { DispatchQueue.main.async { TextViewPaste.install() } }
    View(PasteImagesView.self) {
      Events("onPasteImages")
      Prop("enabled") { (view: PasteImagesView, enabled: Bool) in view.enabled = enabled }
    }
  }
}

/// Wraps a text field and receives the images pasted into it, as file URLs.
final class PasteImagesView: ExpoView {
  let onPasteImages = EventDispatcher()
  var enabled = true

  func receive(_ images: [UIImage]) {
    DispatchQueue.global(qos: .userInitiated).async { [weak self] in
      let uris = images.compactMap { image -> String? in
        let file = FileManager.default.temporaryDirectory
          .appendingPathComponent("paste-\(UUID().uuidString).png")
        guard let data = Self.flattened(image).pngData(), (try? data.write(to: file)) != nil
        else { return nil }
        return file.absoluteString
      }
      DispatchQueue.main.async { self?.onPasteImages(["uris": uris]) }
    }
  }

  /// Whiteboard apps copy ink without its page. Photos are sent as JPEG, which
  /// has no transparency: on mid grey both white and black ink stay readable.
  private static func flattened(_ image: UIImage) -> UIImage {
    let format = UIGraphicsImageRendererFormat()
    format.opaque = true
    format.scale = image.scale
    return UIGraphicsImageRenderer(size: image.size, format: format).image { context in
      UIColor(white: 0.45, alpha: 1).setFill()
      context.fill(CGRect(origin: .zero, size: image.size))
      image.draw(at: .zero)
    }
  }
}

/// React Native's multiline field offers Paste for text only. Extend its own
/// paste action (the long-press menu and Cmd+V) for fields inside a
/// PasteImagesView; every other field, and all text, behaves as before.
private enum TextViewPaste {
  private static var installed = false

  static func install() {
    guard !installed, let type = NSClassFromString("RCTUITextView") else { return }
    installed = true
    let can = #selector(UIResponder.canPerformAction(_:withSender:))
    let paste = #selector(UIResponderStandardEditActions.paste(_:))
    guard let canMethod = class_getInstanceMethod(type, can),
      let pasteMethod = class_getInstanceMethod(type, paste)
    else { return }

    typealias Can = @convention(c) (UITextView, Selector, Selector, Any?) -> Bool
    let originalCan = unsafeBitCast(method_getImplementation(canMethod), to: Can.self)
    let newCan: @convention(block) (UITextView, Selector, Any?) -> Bool = { view, action, sender in
      if action == paste, view.isEditable, target(of: view) != nil { return true }
      return originalCan(view, can, action, sender)
    }
    class_replaceMethod(
      type, can, imp_implementationWithBlock(newCan), method_getTypeEncoding(canMethod))

    typealias Paste = @convention(c) (UITextView, Selector, Any?) -> Void
    let originalPaste = unsafeBitCast(method_getImplementation(pasteMethod), to: Paste.self)
    let newPaste: @convention(block) (UITextView, Any?) -> Void = { view, sender in
      if let wrapper = target(of: view), let images = UIPasteboard.general.images, !images.isEmpty {
        wrapper.receive(images)
      } else {
        originalPaste(view, paste, sender)
      }
    }
    class_replaceMethod(
      type, paste, imp_implementationWithBlock(newPaste), method_getTypeEncoding(pasteMethod))
  }

  /// The wrapper that should take this paste: only for an image without text.
  private static func target(of view: UIView) -> PasteImagesView? {
    guard UIPasteboard.general.hasImages, !UIPasteboard.general.hasStrings else { return nil }
    var parent = view.superview
    while let current = parent {
      if let wrapper = current as? PasteImagesView { return wrapper.enabled ? wrapper : nil }
      parent = current.superview
    }
    return nil
  }
}

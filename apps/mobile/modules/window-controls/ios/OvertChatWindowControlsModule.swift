import ExpoModulesCore
import UIKit

// On iPadOS 26 and later an app in a resizable window has the system's close,
// minimise and full-screen controls drawn over its top-left corner. UIKit moves
// a navigation bar's buttons aside by itself; anything the app draws there is
// covered. The safe area does not include the controls, so UIKit is asked for
// the safe area adapted to the corner: beside the controls, and below them.
public class OvertChatWindowControlsModule: Module {
  private var probe: CornerProbe?
  private var reported: [String: Double]?

  public func definition() -> ModuleDefinition {
    Name("OvertChatWindowControls")

    // Sent with the same value as `getInset` whenever it changes.
    Events("onChange")

    // `left`: how far content at the top must move right to sit beside the
    // controls. `top`: how far it must move down to sit below them. Both are
    // zero in full screen and where there are no controls.
    AsyncFunction("getInset") { () -> [String: Double] in
      self.watch()
      return Self.inset()
    }.runOnQueue(.main)

    OnStartObserving {
      DispatchQueue.main.async { self.watch() }
    }

    OnDestroy {
      let probe = self.probe
      DispatchQueue.main.async { probe?.removeFromSuperview() }
    }
  }

  // UIKit announces no change to the corner. A view held to the adapted safe
  // area is laid out again whenever that area or the window changes.
  private func watch() {
    guard #available(iOS 26.0, *), probe?.window == nil, let window = Self.appWindow() else {
      return
    }
    probe?.removeFromSuperview()
    let probe = CornerProbe()
    probe.alpha = 0
    probe.isUserInteractionEnabled = false
    probe.isAccessibilityElement = false
    probe.translatesAutoresizingMaskIntoConstraints = false
    probe.onLayout = { [weak self] in self?.report() }
    window.insertSubview(probe, at: 0)
    let beside = window.layoutGuide(for: .safeArea(cornerAdaptation: .horizontal))
    let below = window.layoutGuide(for: .safeArea(cornerAdaptation: .vertical))
    NSLayoutConstraint.activate([
      probe.leftAnchor.constraint(equalTo: beside.leftAnchor),
      probe.topAnchor.constraint(equalTo: below.topAnchor),
      probe.rightAnchor.constraint(equalTo: window.rightAnchor),
      probe.bottomAnchor.constraint(equalTo: window.bottomAnchor),
    ])
    self.probe = probe
  }

  private func report() {
    let next = Self.inset()
    if next == reported { return }
    reported = next
    sendEvent("onChange", next)
  }

  private static func inset() -> [String: Double] {
    let none: [String: Double] = ["left": 0, "top": 0]
    guard #available(iOS 26.0, *), let window = appWindow() else { return none }
    // A window that fills its screen has no controls. UIKit keeps reporting
    // the corner for a while after a window is made full screen.
    if let screen = window.windowScene?.screen, window.bounds.size == screen.bounds.size {
      return none
    }
    let plain = window.safeAreaInsets
    let top = window.edgeInsets(for: .safeArea(cornerAdaptation: .vertical)).top - plain.top
    // Without controls the horizontal adaptation still reports the display's
    // rounded corner, a few points that nothing needs to avoid.
    guard top > 0 else { return none }
    let left = window.edgeInsets(for: .safeArea(cornerAdaptation: .horizontal)).left - plain.left
    return ["left": Double(max(0, left)), "top": Double(top)]
  }

  // A window beside another app's is not the key window while that app has
  // the keyboard, and still has its controls.
  private static func appWindow() -> UIWindow? {
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
    let scene = scenes.first { $0.activationState == .foregroundActive } ?? scenes.first
    return scene?.keyWindow ?? scene?.windows.first
  }
}

private final class CornerProbe: UIView {
  var onLayout: (() -> Void)?

  override func layoutSubviews() {
    super.layoutSubviews()
    onLayout?()
  }
}

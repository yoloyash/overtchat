import ExpoModulesCore
import UIKit

// URLSession's shared cache writes the responses it is given to
// Library/Caches, and the server's answers are chats: their text stayed on the
// device after sign-out. Nothing in the app is served from that cache (images
// have their own), so the app runs without one, and what earlier versions
// wrote is deleted at launch.
public class OvertChatHttpCacheAppDelegateSubscriber: ExpoAppDelegateSubscriber {
  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    // Before the first request: a session takes the shared cache as it is
    // when the session is made.
    URLCache.shared = URLCache(memoryCapacity: 0, diskCapacity: 0)
    Self.removeStoredResponses()
    return true
  }

  // The files of the default shared cache. Deleted rather than emptied:
  // rows removed from the database would leave their text in its free pages.
  private static func removeStoredResponses() {
    let files = FileManager.default
    guard
      let caches = files.urls(for: .cachesDirectory, in: .userDomainMask).first,
      let bundle = Bundle.main.bundleIdentifier
    else {
      return
    }
    let folder = caches.appendingPathComponent(bundle, isDirectory: true)
    for name in ["Cache.db", "Cache.db-wal", "Cache.db-shm", "fsCachedData"] {
      try? files.removeItem(at: folder.appendingPathComponent(name))
    }
  }
}

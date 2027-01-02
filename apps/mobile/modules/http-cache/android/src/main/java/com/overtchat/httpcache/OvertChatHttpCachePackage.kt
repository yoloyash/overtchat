package com.overtchat.httpcache

import android.app.Application
import android.content.Context
import com.facebook.react.modules.network.OkHttpClientFactory
import com.facebook.react.modules.network.OkHttpClientProvider
import expo.modules.core.interfaces.ApplicationLifecycleListener
import expo.modules.core.interfaces.Package
import java.io.File

// React Native gives every HTTP client it makes a cache on disk
// (`cache/http-cache`), and the server's answers are chats: their text stayed
// on the device after sign-out. Nothing in the app is served from that cache
// (images have their own), so clients are made without one, and what earlier
// versions wrote is deleted when the app starts.
class OvertChatHttpCachePackage : Package {
  override fun createApplicationLifecycleListeners(context: Context?): List<ApplicationLifecycleListener> =
    listOf(
      object : ApplicationLifecycleListener {
        override fun onCreate(application: Application) {
          // Before React Native starts: a client keeps the cache it was made
          // with. The builder without a context is the one without a cache.
          OkHttpClientProvider.setOkHttpClientFactory(
            OkHttpClientFactory { OkHttpClientProvider.createClientBuilder().build() }
          )
          // Off the main thread: no client uses the folder any more, and it
          // can hold a few hundred files.
          val folder = File(application.cacheDir, "http-cache")
          Thread { folder.deleteRecursively() }.start()
        }
      }
    )
}

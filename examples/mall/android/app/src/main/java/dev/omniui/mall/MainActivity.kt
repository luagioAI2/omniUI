package dev.omniui.mall

import android.graphics.BitmapFactory
import android.widget.ImageView
import dev.omniui.android.OmniActivity
import dev.omniui.quickjs.QuickJs
import dev.omniui.render.ImageLoader

/**
 * The entire app: one subclass that supplies a bundle.
 *
 * There is no screen code here on purpose. Pages, navigation and state live in
 * `android.js`; this class exists only so Android has something to launch.
 */
class MainActivity : OmniActivity() {

    override val bundleAsset: String = "omni/android.js"

    override fun onShellReady(root: android.widget.FrameLayout) {
        // Built by CMake under this name; must be set before the runtime is created.
        QuickJs.libraryName = "omni_quickjs"

        /*
         * Image loading is a host concern, so the mapping lives here rather than in
         * the renderer: a different app supplies a different loader.
         *
         * Pages say `src: './assets/p-watch.jpg'` — a web-relative path. The same
         * files are bundled under `assets/images/`, so the loader strips the web
         * prefix and reads the asset. Keeping the pages unchanged is the point:
         * a path is data, and the host decides where data lives.
         */
        ImageLoader.loader = { view: ImageView, src: String ->
            val name = src.substringAfterLast('/')
            if (!loadAsset(view, name)) {
                // A missing image must be visible, not silent: a tinted placeholder
                // reads as "image failed to load" instead of a mysterious gap.
                view.setImageDrawable(null)
                view.setBackgroundColor(0xFFE9ECF7.toInt())
            }
        }
    }

    /** Decodes from assets, downsampled to the view's expected size. */
    private fun loadAsset(view: ImageView, name: String): Boolean {
        return try {
            assets.open("omni/images/$name").use { stream ->
                val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                BitmapFactory.decodeStream(stream, null, options)
                // Full-resolution photos on a phone at 3x would be ~12MB each; a
                // quarter-size decode is indistinguishable in a 84dp thumbnail.
                val sample = if (options.outWidth > 720) 2 else 1

                assets.open("omni/images/$name").use { second ->
                    val decode = BitmapFactory.Options().apply { inSampleSize = sample }
                    val bitmap = BitmapFactory.decodeStream(second, null, decode)
                    if (bitmap == null) {
                        false
                    } else {
                        view.setImageBitmap(bitmap)
                        view.setBackgroundColor(0x00000000)
                        true
                    }
                }
            }
        } catch (error: Exception) {
            false
        }
    }
}

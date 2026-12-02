package com.auxa.academy

import android.content.Context
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/**
 * Instant news with Firebase Cloud Messaging. The phone registers its token with Supabase
 * (register_push), and the push-send function sends each news post the moment it is published.
 * Built without Firebase settings (no GOOGLE_SERVICES_JSON secret), all of this quietly does nothing
 * and the hourly news check still works.
 */
object Push {
    val configured get() = BuildConfig.FB_APP_ID.isNotEmpty()

    /** Start Firebase with the app's public settings (no google-services plugin needed). */
    fun init(c: Context): Boolean {
        if (!configured) return false
        return try {
            if (FirebaseApp.getApps(c).isEmpty()) {
                FirebaseApp.initializeApp(c, FirebaseOptions.Builder()
                    .setApplicationId(BuildConfig.FB_APP_ID).setApiKey(BuildConfig.FB_API_KEY)
                    .setProjectId(BuildConfig.FB_PROJECT_ID).setGcmSenderId(BuildConfig.FB_SENDER_ID).build())
            }
            true
        } catch (_: Throwable) { false }
    }

    /** Ask Firebase for this phone's token and register it (or remove it when news is off). */
    fun sync(c: Context) {
        if (!init(c)) return
        try {
            val on = Notify.prefs(c).getBoolean("news", true)
            FirebaseMessaging.getInstance().token.addOnSuccessListener { t -> if (t != null) send(c, if (on) "register_push" else "unregister_push", t) }
        } catch (_: Throwable) {}
    }

    fun send(c: Context, fn: String, token: String) {
        val p = Notify.prefs(c)
        val base = p.getString("url", "") ?: ""
        val key = p.getString("key", "") ?: ""
        if (base.isEmpty() || key.isEmpty()) return
        Thread {
            try {
                val conn = URL("$base/rest/v1/rpc/$fn").openConnection() as HttpURLConnection
                conn.requestMethod = "POST"; conn.doOutput = true
                conn.connectTimeout = 10_000; conn.readTimeout = 10_000
                conn.setRequestProperty("apikey", key)
                conn.setRequestProperty("Authorization", "Bearer $key")
                conn.setRequestProperty("Content-Type", "application/json")
                val body = if (fn == "register_push") JSONObject().put("p_kind", "fcm").put("p_token", token) else JSONObject().put("p_token", token)
                conn.outputStream.use { it.write(body.toString().toByteArray()) }
                conn.responseCode
                conn.disconnect()
            } catch (_: Throwable) {}
        }.start()
    }
}

/** Receives pushes from Firebase, whether Auxa is open or closed. */
class AuxaMessaging : FirebaseMessagingService() {
    override fun onNewToken(token: String) {
        if (Notify.prefs(this).getBoolean("news", true)) Push.send(this, "register_push", token)
    }

    override fun onMessageReceived(m: RemoteMessage) {
        val d = m.data
        val title = d["title"] ?: m.notification?.title ?: return
        val body = d["body"] ?: m.notification?.body ?: ""
        val id = d["id"]?.toLongOrNull() ?: 0L
        val p = Notify.prefs(this)
        if (!p.getBoolean("news", true)) return
        // the same notification id as the hourly check, so a post never shows twice
        Notify.post(this, Notify.CH_NEWS, 2000 + (id % 1000).toInt(), title, body)
        if (id > p.getLong("lastNews", -1)) p.edit().putLong("lastNews", id).apply()
    }
}

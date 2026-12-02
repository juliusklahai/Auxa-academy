package com.auxa.academy

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import org.json.JSONArray

/**
 * The home-screen widget: one number (your streak), one line and one button (docs/DESIGN.md, section 7).
 * The app writes the words for today and the next two days (src/outside.ts); the widget picks today's,
 * so it stays right after midnight even if the app is not opened.
 */
class AuxaWidget : AppWidgetProvider() {
    override fun onUpdate(c: Context, m: AppWidgetManager, ids: IntArray) = render(c, m, ids)

    companion object {
        private const val KEY = "widget"

        /** Called from the app with [{day, number, label, line, button}]. */
        fun save(c: Context, json: String) {
            Notify.prefs(c).edit().putString(KEY, json).apply()
            refresh(c)
        }

        fun refresh(c: Context) {
            val m = AppWidgetManager.getInstance(c)
            val ids = m.getAppWidgetIds(ComponentName(c, AuxaWidget::class.java))
            if (ids.isNotEmpty()) render(c, m, ids)
        }

        private fun render(c: Context, m: AppWidgetManager, ids: IntArray) {
            val today = java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US).format(java.util.Date())
            var number = "0"; var label = "days"
            var line = c.getString(R.string.widget_line); var button = c.getString(R.string.widget_button)
            try {
                val arr = JSONArray(Notify.prefs(c).getString(KEY, "[]"))
                // today's entry, else the latest one before today (the "days away" text holds from then on)
                var pick: org.json.JSONObject? = null
                for (i in 0 until arr.length()) { val o = arr.getJSONObject(i); if (o.optString("day") <= today) pick = o }
                if (pick == null && arr.length() > 0) pick = arr.getJSONObject(0)
                if (pick != null) {
                    number = pick.optString("number", number); label = pick.optString("label", label)
                    line = pick.optString("line", line); button = pick.optString("button", button)
                }
            } catch (_: Throwable) {}
            val open = PendingIntent.getActivity(c, 3001,
                Intent(c, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            for (id in ids) {
                val v = RemoteViews(c.packageName, R.layout.widget_auxa)
                v.setTextViewText(R.id.w_number, number)
                v.setTextViewText(R.id.w_label, label)
                v.setTextViewText(R.id.w_line, line)
                v.setTextViewText(R.id.w_button, button)
                v.setContentDescription(R.id.widget_root, "$number $label. $line")
                v.setOnClickPendingIntent(R.id.widget_root, open)
                v.setOnClickPendingIntent(R.id.w_button, open)
                m.updateAppWidget(id, v)
            }
        }
    }
}

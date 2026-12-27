package com.localtodo.app

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.util.Log
import androidx.core.app.AlarmManagerCompat
import androidx.core.app.NotificationCompat
import org.json.JSONObject
import java.util.Calendar

/** Decides when a quick note reminder fires. It repeats until midnight, and always fires at least once. */
internal object QuickNoteReminderPolicy {
  val MINUTES = 15..720

  fun until(now: Long, everyMinutes: Int): Long {
    val midnight = Calendar.getInstance().apply {
      timeInMillis = now
      add(Calendar.DATE, 1)
      set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
    }.timeInMillis
    return maxOf(midnight - 1, now + everyMinutes * 60_000L)
  }

  /** The first occurrence after now, or null when the reminder has ended. Missed ones are not replayed. */
  fun next(due: Long, everyMinutes: Int, until: Long, now: Long): Long? {
    val step = everyMinutes * 60_000L
    val next = due + (maxOf(0L, now - due) / step + 1) * step
    return next.takeIf { it <= until }
  }
}

internal object QuickNoteReminders {
  private const val CHANNEL = "quick-note-reminders"
  const val FIRE = "com.localtodo.app.QUICK_NOTE_FIRE"
  const val STOP = "com.localtodo.app.QUICK_NOTE_STOP"

  private fun operation(context: Context, id: String, action: String): PendingIntent = PendingIntent.getBroadcast(
    context, 0,
    Intent(context, QuickNoteReminderReceiver::class.java).setAction(action).setData(Uri.fromParts("quick-note", id, null)),
    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
  )

  fun arm(context: Context, note: JSONObject) {
    if (!note.has("remindAt")) return
    val alarms = context.getSystemService(AlarmManager::class.java)
    val operation = operation(context, note.getString("id"), FIRE)
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarms.canScheduleExactAlarms()) {
      AlarmManagerCompat.setExactAndAllowWhileIdle(alarms, AlarmManager.RTC_WAKEUP, note.getLong("remindAt"), operation)
    } else {
      AlarmManagerCompat.setAndAllowWhileIdle(alarms, AlarmManager.RTC_WAKEUP, note.getLong("remindAt"), operation)
    }
  }

  fun cancel(context: Context, id: String) {
    context.getSystemService(AlarmManager::class.java).cancel(operation(context, id, FIRE))
    context.getSystemService(NotificationManager::class.java).cancel(tag(id), 0)
  }

  private fun tag(id: String) = "quick-note:$id"

  fun notify(context: Context, note: JSONObject) {
    val manager = context.getSystemService(NotificationManager::class.java)
    if (Build.VERSION.SDK_INT >= 26) {
      manager.createNotificationChannel(
        NotificationChannel(CHANNEL, context.getString(R.string.quick_note_channel), NotificationManager.IMPORTANCE_HIGH),
      )
    }
    val id = note.getString("id")
    val open = Intent(
      Intent.ACTION_VIEW, Uri.parse("${context.packageName}://widget/quick-notes?id=${Uri.encode(id)}"), context, MainActivity::class.java,
    ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    val builder = NotificationCompat.Builder(context, CHANNEL)
      .setSmallIcon(R.drawable.ic_notification_reminder)
      .setContentTitle(context.getString(R.string.widget_quick_note_name))
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setCategory(NotificationCompat.CATEGORY_REMINDER)
      .setDefaults(NotificationCompat.DEFAULT_ALL)
      .setAutoCancel(true)
      .setContentIntent(PendingIntent.getActivity(
        context, tag(id).hashCode(), open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      ))
    // Follow the existing setting that hides item text on the lock screen and in the tray.
    if (RoutineNotificationSettings.showContent(context, false)) {
      val text = note.getString("text").take(1000)
      builder.setContentText(text).setStyle(NotificationCompat.BigTextStyle().bigText(text))
    }
    if (note.has("remindAt")) {
      builder.addAction(0, context.getString(R.string.quick_note_stop), operation(context, id, STOP))
    }
    manager.notify(tag(id), 0, builder.build())
  }
}

class QuickNoteReminderReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    try {
      val id = intent.data?.schemeSpecificPart
      when (intent.action) {
        QuickNoteReminders.FIRE -> QuickNoteStore.fireReminder(context, id ?: return)
        QuickNoteReminders.STOP -> QuickNoteStore.setReminder(context, id ?: return, 0)
        // Android drops alarms on restart and app update.
        Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED ->
          QuickNoteStore.load(context).forEach { QuickNoteReminders.arm(context, it) }
      }
    } catch (error: Exception) {
      Log.w("quick-notes", "Could not handle a quick note reminder", error)
    }
  }
}

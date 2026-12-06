package com.localtodo.app

import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.os.Build
import androidx.core.app.NotificationCompat

internal enum class ReminderGroup(val key: String, val label: String, val icon: Int, val accent: Int) {
  ROUTINES("localtodo.routines", "Routines", R.drawable.ic_notification_routine, Color.rgb(59, 110, 246)),
  REMINDERS("localtodo.reminders", "Reminders", R.drawable.ic_notification_reminder, Color.rgb(232, 173, 24));

  fun badge(context: Context): Bitmap {
    val size = (48 * context.resources.displayMetrics.density).toInt().coerceAtLeast(24)
    val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bitmap)
    val radius = size / 2f
    canvas.drawCircle(radius, radius, radius, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = accent })
    val inset = size / 6
    context.getDrawable(icon)?.mutate()?.apply {
      setBounds(inset, inset, size - inset, size - inset)
      if (this@ReminderGroup == REMINDERS) setTint(Color.rgb(61, 45, 4))
      draw(canvas)
    }
    return bitmap
  }

  companion object {
    fun fromTag(tag: String?): ReminderGroup? = when {
      tag == null -> null
      RoutineNotificationPolicy.isRoutine(tag) || tag.startsWith("local-todo:routine-preview:") -> ROUTINES
      tag.startsWith("local-todo:todo-alarm:") -> REMINDERS
      else -> null
    }
  }
}

internal object ReminderTray {
  const val DISMISSED = "com.localtodo.app.REMINDER_DISMISSED"
  const val SUMMARY_ID = 1
  const val ORIGIN = "localtodo.notification-origin"

  fun style(context: Context, built: Notification, group: ReminderGroup): Notification.Builder {
    val routine = group == ReminderGroup.ROUTINES
    val hidden = !RoutineNotificationSettings.showContent(context, routine)
    if (hidden) {
      listOf(
        Notification.EXTRA_BIG_TEXT, Notification.EXTRA_TITLE_BIG, Notification.EXTRA_SUMMARY_TEXT,
        Notification.EXTRA_TEXT_LINES, Notification.EXTRA_TEMPLATE,
      ).forEach { built.extras.remove(it) }
    }
    val builder = Notification.Builder.recoverBuilder(context, built)
      .setSmallIcon(group.icon)
      .setColor(group.accent)
      .setLargeIcon(group.badge(context))
      .setGroup(group.key)
      .setDeleteIntent(PendingIntent.getBroadcast(context, 0,
        Intent(context, LocalTodoNotificationsService::class.java).setAction(DISMISSED),
        PendingIntent.FLAG_IMMUTABLE))
    if (hidden) {
      val title = if (routine) RoutineNotificationSettings.text(context) else "Reminder"
      builder.setContentTitle(title).setContentText(null).setStyle(null).setTicker(title)
    }
    return builder
  }

  @Synchronized
  fun post(context: Context, tag: String, id: Int, child: Notification, group: ReminderGroup) {
    val manager = context.getSystemService(NotificationManager::class.java)
    manager.notify(tag, id, child)
    // A stable, silent summary prevents Samsung from bundling unrelated app alerts together.
    val channel = if (Build.VERSION.SDK_INT >= 26) child.channelId else "todo-alarms"
    val summary = NotificationCompat.Builder(context, channel)
      .setSmallIcon(group.icon)
      .setColor(group.accent)
      .setLargeIcon(group.badge(context))
      .setContentTitle(group.label)
      .setSubText(group.label)
      .setGroup(group.key)
      .setGroupSummary(true)
      .setGroupAlertBehavior(NotificationCompat.GROUP_ALERT_CHILDREN)
      .setSilent(true)
      .setOnlyAlertOnce(true)
      .setWhen(child.`when`)
      .build()
    manager.notify(group.key, SUMMARY_ID, summary)
  }

  @Synchronized
  fun removeEmptySummaries(context: Context) {
    val manager = context.getSystemService(NotificationManager::class.java)
    val active = manager.activeNotifications
    for (group in ReminderGroup.values()) {
      if (active.any { it.tag == group.key && it.id == SUMMARY_ID } &&
        active.none { ReminderGroup.fromTag(it.tag) == group }) {
        manager.cancel(group.key, SUMMARY_ID)
      }
    }
  }

  @Synchronized
  fun migratePosted(context: Context) {
    val manager = context.getSystemService(NotificationManager::class.java)
    for (entry in manager.activeNotifications.sortedBy { it.postTime }) {
      val group = ReminderGroup.fromTag(entry.tag) ?: continue
      if (entry.notification.group == group.key && entry.notification.getLargeIcon() != null) continue
      val child = style(context, entry.notification, group).setOnlyAlertOnce(true).build()
      if (!child.extras.containsKey(ORIGIN)) child.extras.putLong(ORIGIN, entry.postTime)
      post(context, entry.tag, entry.id, child, group)
    }
  }
}

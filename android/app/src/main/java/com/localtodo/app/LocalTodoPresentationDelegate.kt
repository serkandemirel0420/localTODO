package com.localtodo.app

import android.content.Context
import android.service.notification.StatusBarNotification
import expo.modules.notifications.notifications.model.Notification
import expo.modules.notifications.notifications.model.NotificationBehaviorRecord
import expo.modules.notifications.service.delegates.ExpoPresentationDelegate
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import java.util.Date

/** Keep receipt, tray readback, and tap response tied to the same history entry. */
class LocalTodoPresentationDelegate(context: Context) : ExpoPresentationDelegate(context) {
  override fun presentNotification(notification: Notification, behavior: NotificationBehaviorRecord?) {
    val request = notification.notificationRequest
    val group = ReminderGroup.fromTag(request.identifier)
    if (group == null || behavior?.shouldPresentAlert == false) {
      super.presentNotification(notification, behavior)
      return
    }
    CoroutineScope(Dispatchers.IO).launch {
      val child = ReminderTray.style(context, createNotification(notification, behavior), group).build()
      child.extras.putLong(ReminderTray.ORIGIN, notification.originDate.time)
      ReminderTray.post(context, request.identifier, getNotifyId(request), child, group)
    }
  }

  override fun dismissNotifications(identifiers: Collection<String>) {
    super.dismissNotifications(identifiers)
    ReminderTray.removeEmptySummaries(context)
  }

  override fun getAllPresentedNotifications(): Collection<Notification> {
    ReminderTray.removeEmptySummaries(context)
    return super.getAllPresentedNotifications()
  }

  override fun getNotification(statusBarNotification: StatusBarNotification): Notification? {
    if (statusBarNotification.notification.flags and android.app.Notification.FLAG_GROUP_SUMMARY != 0) return null
    val notification = super.getNotification(statusBarNotification) ?: return null
    val origin = statusBarNotification.notification.extras.getLong(ReminderTray.ORIGIN, notification.originDate.time)
    return Notification(notification.notificationRequest, Date(origin))
  }
}

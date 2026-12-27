package com.localtodo.app

import android.app.Activity
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.os.Bundle
import android.widget.Toast
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

/**
 * Raw text the user dropped into Local Todo. It lives in native storage so text selected in another app can be saved
 * without starting React.
 */
internal object QuickNoteStore {
  private const val NOTES_KEY = "notes"

  fun preferences(context: Context): SharedPreferences =
    context.applicationContext.getSharedPreferences("local_todo_quick_notes", Context.MODE_PRIVATE)

  /** Throws on unreadable data, so a later write can never replace notes that failed to load. */
  @Synchronized
  fun load(context: Context): List<JSONObject> {
    val notes = JSONArray(preferences(context).getString(NOTES_KEY, null) ?: "[]")
    return List(notes.length()) { notes.getJSONObject(it) }
  }

  @Synchronized
  fun put(context: Context, id: String, text: String, source: String, createdAt: Long) {
    require(text.isNotBlank()) { "The note is empty." }
    val note = JSONObject().put("id", id).put("text", text).put("source", source).put("createdAt", createdAt)
    save(context, load(context).filter { it.getString("id") != id } + note)
  }

  @Synchronized
  fun addPoints(context: Context, id: String, change: Int) {
    val notes = load(context)
    val note = notes.first { it.getString("id") == id }
    note.put("points", (note.optInt("points") + change).coerceAtLeast(0))
    save(context, notes)
  }

  /** Changes only the text, so the date, points and a running reminder stay. */
  @Synchronized
  fun edit(context: Context, id: String, text: String) {
    require(text.isNotBlank()) { "The note is empty." }
    val notes = load(context)
    notes.first { it.getString("id") == id }.put("text", text)
    save(context, notes)
  }

  @Synchronized
  fun remove(context: Context, id: String) {
    save(context, load(context).filter { it.getString("id") != id })
    QuickNoteReminders.cancel(context, id)
  }

  /** Repeats for the rest of today. Zero minutes stops the reminder. */
  @Synchronized
  fun setReminder(context: Context, id: String, everyMinutes: Int) {
    require(everyMinutes == 0 || everyMinutes in QuickNoteReminderPolicy.MINUTES) { "Unsupported reminder interval." }
    val notes = load(context)
    val note = notes.firstOrNull { it.getString("id") == id } ?: return QuickNoteReminders.cancel(context, id)
    if (everyMinutes == 0) {
      clearReminder(note)
    } else {
      val now = System.currentTimeMillis()
      note.put("remindEvery", everyMinutes).put("remindAt", now + everyMinutes * 60_000L)
        .put("remindUntil", QuickNoteReminderPolicy.until(now, everyMinutes))
    }
    save(context, notes)
    QuickNoteReminders.cancel(context, id)
    QuickNoteReminders.arm(context, note)
  }

  @Synchronized
  fun fireReminder(context: Context, id: String) {
    val notes = load(context)
    val note = notes.firstOrNull { it.getString("id") == id && it.has("remindAt") } ?: return
    val now = System.currentTimeMillis()
    if (note.getLong("remindAt") > now) return QuickNoteReminders.arm(context, note)
    val next = QuickNoteReminderPolicy.next(
      note.getLong("remindAt"), note.getInt("remindEvery"), note.getLong("remindUntil"), now,
    )
    if (next == null) clearReminder(note) else note.put("remindAt", next)
    save(context, notes)
    QuickNoteReminders.arm(context, note)
    QuickNoteReminders.notify(context, note)
  }

  private fun clearReminder(note: JSONObject) = listOf("remindEvery", "remindAt", "remindUntil").forEach { note.remove(it) }

  private fun save(context: Context, notes: List<JSONObject>) {
    val saved = preferences(context).edit().putString(NOTES_KEY, JSONArray(notes).toString()).commit()
    check(saved) { "Phone storage is unavailable." }
  }
}

class QuickNotesModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  // SharedPreferences keeps only a weak reference, so the module must hold the listener.
  private val listener = SharedPreferences.OnSharedPreferenceChangeListener { _, _ ->
    if (context.hasActiveReactInstance()) {
      context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
        .emit("LocalTodoQuickNotesChanged", null)
    }
  }

  override fun getName() = "LocalTodoQuickNotes"

  override fun initialize() {
    super.initialize()
    QuickNoteStore.preferences(context).registerOnSharedPreferenceChangeListener(listener)
  }

  override fun invalidate() {
    QuickNoteStore.preferences(context).unregisterOnSharedPreferenceChangeListener(listener)
    super.invalidate()
  }

  @ReactMethod fun list(promise: Promise) = settle(promise) {
    Arguments.createArray().apply {
      QuickNoteStore.load(context).forEach { note ->
        pushMap(Arguments.createMap().apply {
          putString("id", note.getString("id"))
          putString("text", note.getString("text"))
          putString("source", note.getString("source"))
          putDouble("createdAt", note.getLong("createdAt").toDouble())
          putInt("points", note.optInt("points"))
          if (note.has("remindAt")) {
            putInt("remindEvery", note.getInt("remindEvery"))
            putDouble("remindAt", note.getLong("remindAt").toDouble())
          }
        })
      }
    }
  }

  @ReactMethod fun put(id: String, text: String, source: String, createdAt: Double, promise: Promise) = settle(promise) {
    QuickNoteStore.put(context, id, text, source, createdAt.toLong())
    null
  }

  @ReactMethod fun edit(id: String, text: String, promise: Promise) = settle(promise) {
    QuickNoteStore.edit(context, id, text)
    null
  }

  @ReactMethod fun addPoints(id: String, change: Double, promise: Promise) = settle(promise) {
    QuickNoteStore.addPoints(context, id, change.toInt())
    null
  }

  @ReactMethod fun remove(id: String, promise: Promise) = settle(promise) {
    QuickNoteStore.remove(context, id)
    null
  }

  @ReactMethod fun setReminder(id: String, everyMinutes: Double, promise: Promise) = settle(promise) {
    QuickNoteStore.setReminder(context, id, everyMinutes.toInt())
    null
  }

  private fun settle(promise: Promise, action: () -> Any?) {
    try {
      promise.resolve(action())
    } catch (error: Exception) {
      promise.reject("quick_notes", error.message ?: "Quick notes are unavailable.", error)
    }
  }
}

/**
 * Adds "Local to do" to the text selection menu and the share sheet. Apps that draw their own selection menu often offer
 * only Share. Saves the text and never opens a screen.
 */
class SaveSelectionActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val shared = intent?.action == Intent.ACTION_SEND
    val text = when (intent?.action) {
      Intent.ACTION_PROCESS_TEXT -> intent.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT)
      Intent.ACTION_SEND -> intent.getCharSequenceExtra(Intent.EXTRA_TEXT)
      else -> null
    }?.toString()
    if (!text.isNullOrBlank()) {
      val message = try {
        QuickNoteStore.put(this, UUID.randomUUID().toString(), text, if (shared) "share" else "selection", System.currentTimeMillis())
        R.string.quick_note_saved
      } catch (_: Exception) {
        R.string.quick_note_failed
      }
      Toast.makeText(applicationContext, message, Toast.LENGTH_SHORT).show()
    }
    finish()
  }
}

class QuickNoteWidgetProvider : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    ids.forEach { LocalTodoWidgetUpdater.updateQuickNoteWidget(context, manager, it) }
  }
}

package com.localtodo.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.util.Calendar

class QuickNoteReminderPolicyTest {
  private fun at(day: Int, hour: Int, minute: Int) = Calendar.getInstance().apply {
    clear(); set(2026, Calendar.MARCH, day, hour, minute)
  }.timeInMillis

  @Test fun repeatsUntilMidnight() {
    val until = QuickNoteReminderPolicy.until(at(10, 21, 0), 60)
    assertEquals(at(10, 23, 0), QuickNoteReminderPolicy.next(at(10, 22, 0), 60, until, at(10, 22, 0)))
    assertNull(QuickNoteReminderPolicy.next(at(10, 23, 0), 60, until, at(10, 23, 0)))
  }

  @Test fun firesOnceWhenTheFirstReminderIsAfterMidnight() {
    val until = QuickNoteReminderPolicy.until(at(10, 22, 0), 300)
    assertEquals(at(11, 3, 0), until)
    assertNull(QuickNoteReminderPolicy.next(at(11, 3, 0), 300, until, at(11, 3, 0)))
  }

  @Test fun twelveHoursRepeatsOnlyWhenItFitsToday() {
    val until = QuickNoteReminderPolicy.until(at(10, 9, 0), 720)
    assertEquals(at(11, 0, 0) - 1, until)
    assertNull(QuickNoteReminderPolicy.next(at(10, 21, 0), 720, until, at(10, 21, 0)))
  }

  @Test fun skipsMissedRemindersWithoutShiftingTheRest() {
    val until = QuickNoteReminderPolicy.until(at(10, 9, 0), 15)
    assertEquals(at(10, 11, 15), QuickNoteReminderPolicy.next(at(10, 9, 15), 15, until, at(10, 11, 7)))
  }
}

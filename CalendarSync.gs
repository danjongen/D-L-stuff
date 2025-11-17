/**
 * Google Apps Script Calendar Sync - Year-Based Multi-Sheet Version
 * This script syncs multiple year-based spreadsheet tabs to Google Calendar
 *
 * Features:
 * - Automatically processes all year-based sheets (2024, 2025, etc.)
 * - Future-proof: automatically handles new year sheets
 * - Filters out placeholder columns (Column ##)
 * - Dynamic color mapping from sheet column colors to calendar events
 * - Cleans up events when sheet data changes
 * - Prevents duplicates with smart sync locking
 * - Comprehensive error handling and rate limiting
 */

// Configuration - UPDATE THESE VALUES
const CONFIG = {
  CALENDAR_ID: 'c_c4b3879a7e1c38875d06518b2aa0865b92c482a1d32995a554ac8d180526a31d@group.calendar.google.com',
  TIMEZONE: 'America/New_York',
  EVENT_PREFIX: '📅 ',
  SYNC_LOCK_PROPERTY: 'calendar_sync_lock',
  LAST_SYNC_PROPERTY: 'last_sync_timestamp',
  YEAR_SHEET_PATTERN: /^\d{4}$/, // Matches sheets named like "2024", "2025"
  PLACEHOLDER_COLUMN_PATTERN: /^Column\s*#*\d*$/i // Matches "Column ##", "Column #1", "Column 1", etc.
};

/**
 * Main sync function with year-based sheet support
 */
function syncSheetToCalendar() {
  // Check if sync is already running
  if (isSyncRunning()) {
    console.log('Sync already running, skipping...');
    return;
  }

  try {
    // Set sync lock
    setSyncLock(true);

    console.log('Starting calendar sync for all year sheets...');

    const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
    const calendar = CalendarApp.getCalendarById(CONFIG.CALENDAR_ID);

    if (!calendar) {
      throw new Error(`Calendar with ID "${CONFIG.CALENDAR_ID}" not found`);
    }

    let stats = {
      sheetsProcessed: 0,
      rowsProcessed: 0,
      eventsCreated: 0,
      eventsDeleted: 0,
      duplicatesRemoved: 0,
      placeholderColumnsSkipped: 0,
      errors: 0
    };

    // Get all year-based sheets
    const yearSheets = getYearBasedSheets(spreadsheet);

    if (yearSheets.length === 0) {
      console.log('No year-based sheets found (looking for sheets named like "2024", "2025", etc.)');
      return;
    }

    console.log(`Found ${yearSheets.length} year sheet(s): ${yearSheets.map(s => s.getName()).join(', ')}`);

    // Get the overall date range from all sheets
    const overallDateRange = getOverallDateRangeFromAllSheets(yearSheets);

    if (!overallDateRange.start || !overallDateRange.end) {
      console.log('No valid dates found in any year sheet');
      return;
    }

    console.log(`Overall date range: ${overallDateRange.start.toDateString()} to ${overallDateRange.end.toDateString()}`);

    // Clear ALL existing events in the overall date range
    stats.eventsDeleted = clearExistingEventsInRange(calendar, overallDateRange);
    Utilities.sleep(2000); // Rate limiting

    // Process each year sheet
    for (const sheet of yearSheets) {
      const sheetStats = processYearSheet(calendar, sheet);

      stats.sheetsProcessed++;
      stats.rowsProcessed += sheetStats.rowsProcessed;
      stats.eventsCreated += sheetStats.eventsCreated;
      stats.placeholderColumnsSkipped += sheetStats.placeholderColumnsSkipped;
      stats.errors += sheetStats.errors;
    }

    // Remove any remaining duplicates
    stats.duplicatesRemoved = removeDuplicateEvents(calendar, overallDateRange);

    // Update last sync timestamp
    PropertiesService.getScriptProperties().setProperty(
      CONFIG.LAST_SYNC_PROPERTY,
      new Date().toISOString()
    );

    console.log(`\n=== Sync completed successfully! ===`);
    console.log(`- Sheets processed: ${stats.sheetsProcessed}`);
    console.log(`- Rows processed: ${stats.rowsProcessed}`);
    console.log(`- Events created: ${stats.eventsCreated}`);
    console.log(`- Events deleted: ${stats.eventsDeleted}`);
    console.log(`- Duplicates removed: ${stats.duplicatesRemoved}`);
    console.log(`- Placeholder columns skipped: ${stats.placeholderColumnsSkipped}`);
    console.log(`- Errors: ${stats.errors}`);

  } catch (error) {
    console.error('Error syncing to calendar:', error);
    throw error;
  } finally {
    // Always release sync lock
    setSyncLock(false);
  }
}

/**
 * Get all sheets that match the year pattern
 */
function getYearBasedSheets(spreadsheet) {
  const allSheets = spreadsheet.getSheets();
  const yearSheets = [];

  for (const sheet of allSheets) {
    const sheetName = sheet.getName();
    if (CONFIG.YEAR_SHEET_PATTERN.test(sheetName)) {
      yearSheets.push(sheet);
    }
  }

  // Sort sheets by year (ascending)
  yearSheets.sort((a, b) => {
    const yearA = parseInt(a.getName());
    const yearB = parseInt(b.getName());
    return yearA - yearB;
  });

  return yearSheets;
}

/**
 * Check if a column is a placeholder
 */
function isPlaceholderColumn(columnName) {
  if (!columnName || columnName.trim() === '') {
    return true;
  }

  return CONFIG.PLACEHOLDER_COLUMN_PATTERN.test(columnName.toString().trim());
}

/**
 * Get header background colors from sheet
 * Returns an array of hex color codes for each column
 */
function getColumnHeaderColors(sheet) {
  const headerRange = sheet.getRange(1, 1, 1, sheet.getLastColumn());
  const backgrounds = headerRange.getBackgrounds()[0];
  return backgrounds;
}

/**
 * Convert hex color to closest Google Calendar event color
 */
function hexToCalendarColor(hexColor) {
  // Remove # if present and convert to uppercase
  const hex = hexColor.replace('#', '').toUpperCase();

  // If no color or white/transparent, use default blue
  if (!hex || hex === 'FFFFFF' || hex === 'FFF' || hex === '') {
    return CalendarApp.EventColor.BLUE;
  }

  // Convert hex to RGB
  const r = parseInt(hex.substring(0, 2), 16);
  const g = parseInt(hex.substring(2, 4), 16);
  const b = parseInt(hex.substring(4, 6), 16);

  // Define approximate RGB values for Google Calendar colors
  const calendarColors = {
    PALE_BLUE: { r: 160, g: 200, b: 240, color: CalendarApp.EventColor.PALE_BLUE },
    PALE_GREEN: { r: 180, g: 230, b: 180, color: CalendarApp.EventColor.PALE_GREEN },
    MAUVE: { r: 210, g: 180, b: 210, color: CalendarApp.EventColor.MAUVE },
    PALE_RED: { r: 240, g: 180, b: 180, color: CalendarApp.EventColor.PALE_RED },
    YELLOW: { r: 255, g: 230, b: 130, color: CalendarApp.EventColor.YELLOW },
    ORANGE: { r: 255, g: 180, b: 100, color: CalendarApp.EventColor.ORANGE },
    CYAN: { r: 150, g: 230, b: 230, color: CalendarApp.EventColor.CYAN },
    GRAY: { r: 160, g: 160, b: 160, color: CalendarApp.EventColor.GRAY },
    BLUE: { r: 80, g: 140, b: 240, color: CalendarApp.EventColor.BLUE },
    GREEN: { r: 80, g: 200, b: 120, color: CalendarApp.EventColor.GREEN },
    RED: { r: 230, g: 80, b: 80, color: CalendarApp.EventColor.RED },
    PINK: { r: 255, g: 150, b: 200, color: CalendarApp.EventColor.PALE_RED }, // Using PALE_RED for pink
    PURPLE: { r: 150, g: 100, b: 200, color: CalendarApp.EventColor.MAUVE }
  };

  // Find closest color using Euclidean distance
  let minDistance = Infinity;
  let closestColor = CalendarApp.EventColor.BLUE;

  for (const colorName in calendarColors) {
    const cal = calendarColors[colorName];
    const distance = Math.sqrt(
      Math.pow(r - cal.r, 2) +
      Math.pow(g - cal.g, 2) +
      Math.pow(b - cal.b, 2)
    );

    if (distance < minDistance) {
      minDistance = distance;
      closestColor = cal.color;
    }
  }

  return closestColor;
}

/**
 * Process a single year sheet
 */
function processYearSheet(calendar, sheet) {
  const sheetName = sheet.getName();
  console.log(`\n--- Processing sheet: ${sheetName} ---`);

  const stats = {
    rowsProcessed: 0,
    eventsCreated: 0,
    placeholderColumnsSkipped: 0,
    errors: 0
  };

  try {
    const data = sheet.getDataRange().getValues();

    if (data.length < 2) {
      console.log(`Sheet "${sheetName}" has no data rows, skipping`);
      return stats;
    }

    const headers = data[0];

    // Get header background colors
    const headerColors = getColumnHeaderColors(sheet);

    // Find date column
    const dateCol = findColumnIndex(headers, 'Date');
    if (dateCol === -1) {
      console.warn(`Sheet "${sheetName}" has no "Date" column, skipping`);
      return stats;
    }

    console.log(`Found date column at index: ${dateCol}`);
    console.log(`Available columns: ${headers.join(', ')}`);

    // Identify placeholder columns
    const placeholderColumns = [];
    for (let i = 0; i < headers.length; i++) {
      if (isPlaceholderColumn(headers[i])) {
        placeholderColumns.push(i);
        console.log(`Skipping placeholder column at index ${i}: "${headers[i]}"`);
      }
    }

    stats.placeholderColumnsSkipped = placeholderColumns.length;

    // Process each row
    for (let i = 1; i < data.length; i++) {
      const row = data[i];
      const date = row[dateCol];

      if (!date || !isValidDate(date)) {
        continue;
      }

      stats.rowsProcessed++;

      // Process all columns except date and placeholders
      for (let colIndex = 0; colIndex < headers.length; colIndex++) {
        // Skip date column
        if (colIndex === dateCol) continue;

        // Skip placeholder columns
        if (placeholderColumns.includes(colIndex)) continue;

        const columnName = headers[colIndex];
        const cellValue = row[colIndex];
        const columnColor = headerColors[colIndex];

        // Only create events if there's actual content
        if (cellValue && cellValue !== '' && cellValue.toString().trim() !== '') {
          const eventInfo = createEventFromColumn(columnName, cellValue, sheetName, columnColor);
          if (eventInfo) {
            if (createNewEvent(calendar, date, eventInfo)) {
              stats.eventsCreated++;
            } else {
              stats.errors++;
            }
            Utilities.sleep(500); // Rate limiting
          }
        }
      }
    }

    console.log(`Sheet "${sheetName}" completed: ${stats.rowsProcessed} rows, ${stats.eventsCreated} events created`);

  } catch (error) {
    console.error(`Error processing sheet "${sheetName}":`, error);
    stats.errors++;
  }

  return stats;
}

/**
 * Get overall date range from all year sheets
 */
function getOverallDateRangeFromAllSheets(yearSheets) {
  let startDate = null;
  let endDate = null;

  for (const sheet of yearSheets) {
    try {
      const data = sheet.getDataRange().getValues();
      if (data.length < 2) continue;

      const headers = data[0];
      const dateCol = findColumnIndex(headers, 'Date');
      if (dateCol === -1) continue;

      for (let i = 1; i < data.length; i++) {
        const date = data[i][dateCol];
        if (date && isValidDate(date)) {
          const dateObj = new Date(date);

          if (!startDate || dateObj < startDate) {
            startDate = new Date(dateObj);
          }
          if (!endDate || dateObj > endDate) {
            endDate = new Date(dateObj);
          }
        }
      }
    } catch (error) {
      console.error(`Error reading dates from sheet "${sheet.getName()}":`, error);
    }
  }

  // Extend range by 1 day on each side for safety
  if (startDate) {
    startDate.setDate(startDate.getDate() - 1);
  }
  if (endDate) {
    endDate.setDate(endDate.getDate() + 1);
  }

  return { start: startDate, end: endDate };
}

/**
 * Get date range from sheet data
 */
function getDateRangeFromData(data, dateCol) {
  let startDate = null;
  let endDate = null;

  for (let i = 1; i < data.length; i++) {
    const date = data[i][dateCol];
    if (date && isValidDate(date)) {
      if (!startDate || date < startDate) {
        startDate = new Date(date);
      }
      if (!endDate || date > endDate) {
        endDate = new Date(date);
      }
    }
  }

  // Extend range by 1 day on each side for safety
  if (startDate) {
    startDate.setDate(startDate.getDate() - 1);
  }
  if (endDate) {
    endDate.setDate(endDate.getDate() + 1);
  }

  return { start: startDate, end: endDate };
}

/**
 * Clear existing events in specific date range
 */
function clearExistingEventsInRange(calendar, dateRange) {
  console.log(`\nClearing existing events from ${dateRange.start.toDateString()} to ${dateRange.end.toDateString()}`);

  const events = calendar.getEvents(dateRange.start, dateRange.end);
  let deletedCount = 0;
  let batchCount = 0;

  events.forEach(event => {
    const title = event.getTitle();
    if (title.startsWith(CONFIG.EVENT_PREFIX)) {
      try {
        event.deleteEvent();
        deletedCount++;
        batchCount++;

        if (batchCount % 10 === 0) {
          console.log(`Pausing for rate limit... (deleted ${batchCount} events)`);
          Utilities.sleep(2000);
        }

      } catch (error) {
        console.error(`Failed to delete event "${title}":`, error);
        if (error.toString().includes('too many')) {
          console.log('Rate limit hit, waiting 10 seconds...');
          Utilities.sleep(10000);
        }
      }
    }
  });

  console.log(`Cleared ${deletedCount} existing events.`);
  return deletedCount;
}

/**
 * Create event info based on column with dynamic color from sheet
 */
function createEventFromColumn(columnName, cellValue, sheetName, columnColor) {
  const title = columnName.charAt(0).toUpperCase() + columnName.slice(1).toLowerCase();

  // Convert column header background color to calendar event color
  const color = hexToCalendarColor(columnColor);

  return {
    title: `${title}: ${cellValue}`,
    description: `${title} event: ${cellValue}\n\nYear: ${sheetName}\nTimezone: ${CONFIG.TIMEZONE}`,
    color: color
  };
}

/**
 * Create new event with retry mechanism
 */
function createNewEvent(calendar, date, eventInfo) {
  try {
    const eventTitle = CONFIG.EVENT_PREFIX + eventInfo.title;
    const startDate = new Date(date);

    if (!isValidDate(startDate)) {
      console.warn(`Invalid date for event: ${eventTitle}`);
      return false;
    }

    const newEvent = createEventWithRetry(calendar, eventTitle, startDate, {
      description: eventInfo.description
    });

    if (newEvent && eventInfo.color) {
      newEvent.setColor(eventInfo.color);
    }

    console.log(`Created event: ${eventTitle} on ${startDate.toDateString()}`);
    return true;

  } catch (error) {
    console.error(`Failed to create event ${eventInfo.title}:`, error);

    if (error.toString().includes('too many')) {
      console.log('Rate limit hit during event creation, waiting 5 seconds...');
      Utilities.sleep(5000);
    }

    return false;
  }
}

/**
 * Retry mechanism for event creation
 */
function createEventWithRetry(calendar, title, startDate, options, maxRetries = 3) {
  for (let i = 0; i < maxRetries; i++) {
    try {
      return calendar.createAllDayEvent(title, startDate, options);
    } catch (error) {
      if (i === maxRetries - 1) {
        throw error;
      }

      if (error.toString().includes('too many')) {
        console.log(`Rate limit hit, waiting ${(i + 1) * 5} seconds before retry...`);
        Utilities.sleep((i + 1) * 5000);
      } else {
        Utilities.sleep(1000 * Math.pow(2, i));
      }
    }
  }
}

/**
 * Remove duplicate events
 */
function removeDuplicateEvents(calendar, dateRange) {
  console.log('\nChecking for duplicate events...');

  const events = calendar.getEvents(dateRange.start, dateRange.end);
  const eventGroups = {};

  // Group events by date and title
  events.forEach(event => {
    const title = event.getTitle();
    if (title.startsWith(CONFIG.EVENT_PREFIX)) {
      const dateKey = event.getStartTime().toDateString();
      const baseTitle = title.replace(CONFIG.EVENT_PREFIX, '');
      const groupKey = `${dateKey}-${baseTitle}`;

      if (!eventGroups[groupKey]) {
        eventGroups[groupKey] = [];
      }
      eventGroups[groupKey].push(event);
    }
  });

  let deletedCount = 0;
  let batchCount = 0;

  // Remove duplicates (keep the oldest event)
  Object.keys(eventGroups).forEach(groupKey => {
    const duplicateEvents = eventGroups[groupKey];
    if (duplicateEvents.length > 1) {
      console.log(`Found ${duplicateEvents.length} duplicates for: ${groupKey}`);

      // Sort by creation date (oldest first)
      duplicateEvents.sort((a, b) => a.getDateCreated().getTime() - b.getDateCreated().getTime());

      // Keep the first (oldest) event, delete the rest
      for (let i = 1; i < duplicateEvents.length; i++) {
        try {
          console.log(`Deleting duplicate: ${duplicateEvents[i].getTitle()}`);
          duplicateEvents[i].deleteEvent();
          deletedCount++;
          batchCount++;

          if (batchCount % 5 === 0) {
            console.log(`Pausing for rate limit... (deleted ${batchCount} duplicates)`);
            Utilities.sleep(2000);
          }
        } catch (error) {
          console.error(`Failed to delete duplicate: ${duplicateEvents[i].getTitle()}`, error);
          if (error.toString().includes('too many')) {
            console.log('Rate limit hit during cleanup, waiting 10 seconds...');
            Utilities.sleep(10000);
          }
        }
      }
    }
  });

  console.log(`Removed ${deletedCount} duplicate events.`);
  return deletedCount;
}

/**
 * Enhanced date validation
 */
function isValidDate(date) {
  return date instanceof Date && !isNaN(date.getTime()) && date.getFullYear() > 1900;
}

/**
 * Helper function to find column indices
 */
function findColumnIndex(headers, columnName, occurrence = 0) {
  let found = 0;
  for (let i = 0; i < headers.length; i++) {
    if (headers[i].toString().toLowerCase().includes(columnName.toLowerCase())) {
      if (found === occurrence) {
        return i;
      }
      found++;
    }
  }
  return -1;
}

/**
 * Check if sync is already running
 */
function isSyncRunning() {
  const lock = PropertiesService.getScriptProperties().getProperty(CONFIG.SYNC_LOCK_PROPERTY);
  if (!lock) return false;

  const lockTime = new Date(lock);
  const now = new Date();
  const lockAge = now.getTime() - lockTime.getTime();

  // If lock is older than 10 minutes, consider it stale
  if (lockAge > 10 * 60 * 1000) {
    console.log('Removing stale sync lock');
    setSyncLock(false);
    return false;
  }

  return true;
}

/**
 * Set sync lock
 */
function setSyncLock(locked) {
  if (locked) {
    PropertiesService.getScriptProperties().setProperty(
      CONFIG.SYNC_LOCK_PROPERTY,
      new Date().toISOString()
    );
  } else {
    PropertiesService.getScriptProperties().deleteProperty(CONFIG.SYNC_LOCK_PROPERTY);
  }
}

/**
 * Setup automatic sync triggers (run this once)
 */
function setupAutomaticSync() {
  // Remove existing triggers
  const triggers = ScriptApp.getProjectTriggers();
  triggers.forEach(trigger => {
    if (trigger.getHandlerFunction() === 'syncSheetToCalendar') {
      ScriptApp.deleteTrigger(trigger);
    }
  });

  // Create new triggers
  ScriptApp.newTrigger('syncSheetToCalendar')
    .timeBased()
    .everyHours(1)
    .create();

  ScriptApp.newTrigger('syncSheetToCalendar')
    .forSpreadsheet(SpreadsheetApp.getActiveSpreadsheet())
    .onEdit()
    .create();

  console.log('Automatic sync triggers created!');
}

/**
 * Remove all automatic sync triggers
 */
function removeAutomaticSync() {
  const triggers = ScriptApp.getProjectTriggers();
  let removedCount = 0;

  triggers.forEach(trigger => {
    if (trigger.getHandlerFunction() === 'syncSheetToCalendar') {
      ScriptApp.deleteTrigger(trigger);
      removedCount++;
    }
  });

  console.log(`Removed ${removedCount} sync triggers.`);
}

/**
 * Conservative cleanup function for API efficiency
 */
function conservativeCleanup() {
  const calendar = CalendarApp.getCalendarById(CONFIG.CALENDAR_ID);

  if (!calendar) {
    throw new Error(`Calendar with ID "${CONFIG.CALENDAR_ID}" not found`);
  }

  console.log('Starting conservative cleanup...');

  // Use a smaller date range to reduce API calls
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - 60); // 2 months back
  const endDate = new Date();
  endDate.setDate(endDate.getDate() + 60); // 2 months forward

  console.log(`Searching for events from ${startDate.toDateString()} to ${endDate.toDateString()}`);

  // Single API call to get all events
  const allEvents = calendar.getEvents(startDate, endDate);
  console.log(`Found ${allEvents.length} total events`);

  // Filter in memory to avoid additional API calls
  const targetEvents = allEvents.filter(event => {
    const title = event.getTitle();
    return title.startsWith(CONFIG.EVENT_PREFIX);
  });

  console.log(`Found ${targetEvents.length} target events to delete`);

  if (targetEvents.length === 0) {
    console.log('No target events found to delete');
    return;
  }

  let deletedCount = 0;
  let batchCount = 0;

  // Delete events with minimal API calls
  for (let i = 0; i < targetEvents.length; i++) {
    const event = targetEvents[i];

    try {
      console.log(`Deleting: ${event.getTitle()}`);
      event.deleteEvent();
      deletedCount++;
      batchCount++;

      // Very conservative rate limiting
      if (batchCount % 2 === 0) {
        console.log(`Pausing... (deleted ${batchCount}/${targetEvents.length})`);
        Utilities.sleep(3000); // 3 second pause every 2 deletions
      }

    } catch (error) {
      console.error(`Failed to delete event "${event.getTitle()}":`, error);

      if (error.toString().includes('too many')) {
        console.log('Rate limit hit, stopping cleanup to preserve quota');
        console.log(`Successfully deleted ${deletedCount} events before hitting limits.`);
        return;
      } else {
        Utilities.sleep(2000);
      }
    }
  }

  console.log(`Conservative cleanup completed! Deleted ${deletedCount} events.`);
}

/**
 * Quick status check with minimal API usage
 */
function quickStatusCheck() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const calendar = CalendarApp.getCalendarById(CONFIG.CALENDAR_ID);

  if (!calendar) {
    throw new Error(`Calendar with ID "${CONFIG.CALENDAR_ID}" not found`);
  }

  console.log('\n=== Quick Status Check ===');

  // Check year sheets
  const yearSheets = getYearBasedSheets(spreadsheet);
  console.log(`\nYear-based sheets found: ${yearSheets.length}`);
  yearSheets.forEach(sheet => {
    console.log(`  - ${sheet.getName()}`);
  });

  // Small date range for quick check
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - 7);
  const endDate = new Date();
  endDate.setDate(endDate.getDate() + 7);

  const events = calendar.getEvents(startDate, endDate);
  const syncEvents = events.filter(event => event.getTitle().startsWith(CONFIG.EVENT_PREFIX));

  console.log(`\nCalendar events (14-day range):`);
  console.log(`- Total events: ${events.length}`);
  console.log(`- Sync events: ${syncEvents.length}`);

  if (syncEvents.length > 0) {
    console.log('\nSample sync events:');
    syncEvents.slice(0, 5).forEach(event => {
      console.log(`  - ${event.getTitle()} (${event.getStartTime().toDateString()})`);
    });
  }

  return {
    yearSheets: yearSheets.length,
    total: events.length,
    syncEvents: syncEvents.length
  };
}

/**
 * Test calendar access without making changes
 */
function testCalendarAccess() {
  try {
    const calendar = CalendarApp.getCalendarById(CONFIG.CALENDAR_ID);

    if (!calendar) {
      console.log('Calendar not found - check the ID');
      return false;
    }

    console.log('Calendar access successful!');
    console.log(`Calendar name: ${calendar.getName()}`);
    console.log(`Calendar ID: ${calendar.getId()}`);

    return true;
  } catch (error) {
    console.error('Calendar access failed:', error);
    return false;
  }
}

/**
 * Dry run function for testing
 */
function dryRunSync() {
  try {
    const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
    const yearSheets = getYearBasedSheets(spreadsheet);

    if (yearSheets.length === 0) {
      console.log('DRY RUN - No year-based sheets found');
      return;
    }

    console.log('=== DRY RUN - No changes will be made ===\n');
    console.log(`Found ${yearSheets.length} year sheet(s): ${yearSheets.map(s => s.getName()).join(', ')}`);

    let totalEventCount = 0;
    let totalRowCount = 0;
    let totalPlaceholders = 0;

    for (const sheet of yearSheets) {
      const sheetName = sheet.getName();
      console.log(`\n--- Sheet: ${sheetName} ---`);

      const data = sheet.getDataRange().getValues();

      if (data.length < 2) {
        console.log('No data rows');
        continue;
      }

      const headers = data[0];
      const dateCol = findColumnIndex(headers, 'Date');

      if (dateCol === -1) {
        console.log('No Date column found');
        continue;
      }

      console.log(`Columns: ${headers.join(', ')}`);

      // Count placeholder columns
      let placeholderCount = 0;
      const activeColumns = [];

      for (let i = 0; i < headers.length; i++) {
        if (i === dateCol) continue;

        if (isPlaceholderColumn(headers[i])) {
          placeholderCount++;
        } else {
          activeColumns.push(headers[i]);
        }
      }

      console.log(`Placeholder columns: ${placeholderCount}`);
      console.log(`Active columns: ${activeColumns.join(', ')}`);

      totalPlaceholders += placeholderCount;

      let eventCount = 0;
      let rowCount = 0;

      for (let i = 1; i < data.length; i++) {
        const row = data[i];
        const date = row[dateCol];

        if (!date || !isValidDate(date)) {
          continue;
        }

        rowCount++;

        // Count potential events from non-placeholder columns
        for (let colIndex = 0; colIndex < headers.length; colIndex++) {
          if (colIndex === dateCol) continue;
          if (isPlaceholderColumn(headers[colIndex])) continue;

          const cellValue = row[colIndex];
          if (cellValue && cellValue !== '' && cellValue.toString().trim() !== '') {
            eventCount++;
          }
        }
      }

      console.log(`Would process: ${rowCount} rows, ${eventCount} events`);
      totalRowCount += rowCount;
      totalEventCount += eventCount;
    }

    console.log('\n=== DRY RUN Summary ===');
    console.log(`Total sheets: ${yearSheets.length}`);
    console.log(`Total rows: ${totalRowCount}`);
    console.log(`Total events to create: ${totalEventCount}`);
    console.log(`Total placeholder columns skipped: ${totalPlaceholders}`);
    console.log('\nNo actual changes made to calendar');

  } catch (error) {
    console.error('Error in dry run:', error);
  }
}

/**
 * Get sync status
 */
function getSyncStatus() {
  const lastSync = PropertiesService.getScriptProperties().getProperty(CONFIG.LAST_SYNC_PROPERTY);
  const isLocked = isSyncRunning();

  console.log('=== Sync Status ===');
  console.log(`- Last sync: ${lastSync || 'Never'}`);
  console.log(`- Currently running: ${isLocked}`);

  const triggers = ScriptApp.getProjectTriggers();
  const syncTriggers = triggers.filter(t => t.getHandlerFunction() === 'syncSheetToCalendar');
  console.log(`- Active triggers: ${syncTriggers.length}`);

  return {
    lastSync: lastSync,
    isRunning: isLocked,
    activeTriggers: syncTriggers.length
  };
}

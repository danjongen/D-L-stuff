# Calendar Sync Script - Year-Based Multi-Sheet Version

## Overview

This Google Apps Script automatically syncs your Google Sheets data to Google Calendar with support for multiple year-based sheets. The script is future-proof and will automatically detect and process any new year sheets you add.

## Key Features

### 1. **Year-Based Sheet Support**
- Automatically detects sheets named with 4-digit years (e.g., "2024", "2025", "2026")
- Processes all year sheets in a single sync
- Future-proof: Just add a new year sheet (like "2026") and it will automatically be included

### 2. **Smart Placeholder Column Filtering**
- Automatically ignores placeholder columns named "Column ##", "Column #1", "Column 1", etc.
- Only creates events for columns with actual project content
- Helps keep your calendar clean and organized

### 3. **Seamless Sync & Cleanup**
- Clears old events before creating new ones to prevent duplicates
- Automatically removes any duplicate events that slip through
- Handles sheet changes gracefully (adds new events, removes deleted ones)

### 4. **Duplicate Prevention**
- Sync locking prevents multiple simultaneous syncs
- Smart duplicate detection and removal
- Rate limiting to avoid API quota issues

### 5. **Color-Coded Events**
- Automatically assigns colors based on column names:
  - Dan → Blue
  - Lily → Pink
  - Jasmine/Jas → Purple
  - Google → Green
  - BSB → Orange
  - Jelly → Red
  - Microsoft/MS → Blue
  - OpenAI → Gray
  - Visa → Yellow

## Setup Instructions

### 1. Open Your Google Sheet
Navigate to the Google Sheet you want to sync with your calendar.

### 2. Open Script Editor
- Click on **Extensions** → **Apps Script**
- Delete any existing code in the editor
- Copy and paste the entire `CalendarSync.gs` script

### 3. Update Configuration
At the top of the script, update the `CONFIG` object:

```javascript
const CONFIG = {
  CALENDAR_ID: 'YOUR_CALENDAR_ID_HERE',  // Update this!
  TIMEZONE: 'America/New_York',           // Update if needed
  // ... other settings
};
```

To find your Calendar ID:
1. Open Google Calendar
2. Click the three dots next to your calendar
3. Select "Settings and sharing"
4. Scroll down to "Integrate calendar"
5. Copy the "Calendar ID"

### 4. Save and Authorize
- Click the disk icon to save
- Run `testCalendarAccess()` to authorize the script
- Grant the necessary permissions

## Usage

### Running a Manual Sync

1. In the Apps Script editor, select `syncSheetToCalendar` from the function dropdown
2. Click the Run button (▶️)
3. Check the execution log for results

### Setting Up Automatic Sync

To enable automatic syncing:

1. Run the `setupAutomaticSync()` function once
2. This creates two triggers:
   - **Hourly sync**: Runs every hour
   - **On edit**: Runs whenever the sheet is edited

To remove automatic syncing:
- Run `removeAutomaticSync()`

### Testing Before Going Live

**Dry Run** (recommended first step):
```javascript
dryRunSync()
```
This shows what would happen without making any changes to your calendar.

**Quick Status Check**:
```javascript
quickStatusCheck()
```
Shows current sheets, event counts, and sample events.

## Sheet Structure Requirements

### Required Elements

1. **Year-based sheet names**: Name your sheets with 4-digit years (2024, 2025, etc.)
2. **Date column**: Each sheet must have a column containing "Date" in the header
3. **Project columns**: Any other columns with data will become calendar events

### Example Sheet Structure

**Sheet: "2024"**
| Date       | Dan      | Lily     | Column ## | Google   |
|------------|----------|----------|-----------|----------|
| 1/15/2024  | Meeting  | Workshop |           | Launch   |
| 1/16/2024  | Review   |          |           |          |

**Result**:
- Creates 3 events on 1/15/2024 (Dan, Lily, Google)
- Creates 1 event on 1/16/2024 (Dan)
- Skips "Column ##" completely

## Utility Functions

### `conservativeCleanup()`
Carefully removes all sync events from the calendar (2 months range). Use this if you need to start fresh.

### `quickStatusCheck()`
Shows a summary of your year sheets and recent calendar events without making changes.

### `testCalendarAccess()`
Verifies that the script can access your calendar. Run this first to ensure everything is set up correctly.

### `getSyncStatus()`
Shows when the last sync ran, if a sync is currently running, and how many triggers are active.

## How It Works

1. **Sheet Detection**: Scans for all sheets with year-based names (e.g., 2024, 2025)
2. **Date Range Calculation**: Determines the overall date range from all sheets
3. **Cleanup**: Removes existing sync events in the date range
4. **Processing**: For each year sheet:
   - Reads all data
   - Identifies and skips placeholder columns
   - Creates events for each non-empty cell (excluding Date and placeholders)
   - Applies color coding based on column names
5. **Duplicate Removal**: Final pass to catch any duplicate events
6. **Logging**: Provides detailed statistics on what was processed

## Troubleshooting

### No Events Created
- Verify sheet names are 4-digit years (2024, 2025, etc.)
- Check that you have a "Date" column
- Ensure dates are valid date objects
- Run `dryRunSync()` to see what would be processed

### Duplicate Events
- Run `removeDuplicateEvents()` manually
- Check that you don't have multiple triggers running
- Use `removeAutomaticSync()` then `setupAutomaticSync()` to reset triggers

### Rate Limit Errors
- The script includes built-in rate limiting
- If you hit limits, wait 10 minutes and try again
- For large sheets, consider syncing in smaller date ranges

### Placeholder Columns Not Being Skipped
- Verify the column name matches patterns like "Column ##", "Column #1", "Column 1"
- The pattern is case-insensitive
- Check the logs to see which columns are being skipped

## Best Practices

1. **Test First**: Always run `dryRunSync()` before your first real sync
2. **Start Fresh**: If migrating from an old script, run `conservativeCleanup()` first
3. **Monitor Logs**: Check execution logs after each sync to catch issues early
4. **Backup**: Keep a copy of your sheet before making major changes
5. **Year Sheets**: Name sheets consistently (2024, 2025, not "Year 2024")

## What's New in This Version

### Changes from Original Script

1. **Multi-Sheet Support**: Processes all year-based sheets instead of just "Sheet1"
2. **Placeholder Filtering**: Automatically skips "Column ##" placeholders
3. **Future-Proof**: Automatically detects new year sheets
4. **Better Organization**: Year context included in event descriptions
5. **Enhanced Logging**: More detailed status messages and statistics
6. **Improved Cleanup**: Cleans up based on actual sheet content

### Migration from Old Script

If you're migrating from the single-sheet version:

1. Rename your sheet to a year (e.g., "2024")
2. Run `conservativeCleanup()` to remove old events
3. Run `syncSheetToCalendar()` to create events with the new format
4. Set up automatic sync with `setupAutomaticSync()`

## Support

For issues or questions:
1. Check the execution logs in Apps Script
2. Run `quickStatusCheck()` to diagnose issues
3. Try `dryRunSync()` to see what would be processed
4. Use `testCalendarAccess()` to verify permissions

## Configuration Reference

```javascript
CONFIG = {
  CALENDAR_ID: 'your_calendar_id',              // Your Google Calendar ID
  TIMEZONE: 'America/New_York',                  // Your timezone
  EVENT_PREFIX: '📅 ',                           // Prefix for sync events
  SYNC_LOCK_PROPERTY: 'calendar_sync_lock',     // Lock property name
  LAST_SYNC_PROPERTY: 'last_sync_timestamp',    // Last sync timestamp
  YEAR_SHEET_PATTERN: /^\d{4}$/,               // Pattern for year sheets
  PLACEHOLDER_COLUMN_PATTERN: /^Column\s*#*\d*$/i  // Pattern for placeholders
}
```

## License

This script is provided as-is for personal use. Modify as needed for your specific use case.

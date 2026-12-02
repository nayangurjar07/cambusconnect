// src/utils/csv.js

/**
 * Escapes quotes and neutralizes spreadsheet formula injection (CWE-1236)
 * for any CSV cell value before triggering client download.
 */
export function sanitizeCsvCell(value) {
  let str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

/**
 * Exports scanned bus boarding entries to a downloadable CSV file.
 * Shared across Driver and Admin scanner terminals.
 */
export function exportBoardingsToCsv(boardingLog = [], selectedBus = null) {
  if (!Array.isArray(boardingLog) || boardingLog.length === 0) {
    return 0;
  }

  const busNum = selectedBus?.number || 'Bus';
  const dateStr = new Date().toISOString().split('T')[0];

  const headers = [
    'Student ID',
    'Passenger Name',
    'Email',
    'Bus Number',
    'Route Name',
    'Check-In Date',
    'Check-In Time',
    'Verification Method'
  ];

  const rows = boardingLog.map((log) => {
    const timeVal = log.time instanceof Date && !isNaN(log.time) ? log.time : null;
    const timeStr = timeVal
      ? timeVal.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      : '—';
    const dateVal = log.date || (timeVal ? timeVal.toISOString().split('T')[0] : dateStr);

    return [
      sanitizeCsvCell(log.studentId || ''),
      sanitizeCsvCell(log.studentName || 'Student'),
      sanitizeCsvCell(log.studentEmail || ''),
      sanitizeCsvCell(log.busNumber || selectedBus?.number || ''),
      sanitizeCsvCell(log.routeName || selectedBus?.route || 'Campus Route'),
      sanitizeCsvCell(dateVal),
      sanitizeCsvCell(timeStr),
      sanitizeCsvCell(log.method || 'Scanner')
    ].join(',');
  });

  const csvContent = `${headers.join(',')}\n${rows.join('\n')}\n`;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', `cambus_boardings_bus_${String(busNum).replace(/[^a-zA-Z0-9_-]/g, '_')}_${dateStr}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);

  return boardingLog.length;
}

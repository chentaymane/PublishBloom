export function toCsv(rows) {
  return '\ufeff' + rows.map((row) => row.map((value) => {
    if (typeof value === 'number') return String(value);
    let cell = value instanceof Date ? value.toISOString() : String(value ?? '');
    // A spreadsheet can interpret quoted cells as formulas too.
    if (/^(?:\s*[=+@-]|[\t\r\n])/.test(cell)) cell = "'" + cell;
    return '"' + cell.replaceAll('"', '""') + '"';
  }).join(',')).join('\r\n') + '\r\n';
}

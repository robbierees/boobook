import { csvName, toCsv, type Cell } from '../../shared/csv';
/** Saves a table as a spreadsheet file (CSV) through the browser's own download. */
export function downloadCsv(what: string, header: string[], rows: Cell[][]): void {
  const blob = new Blob(['\ufeff' + toCsv(header, rows)], { type: 'text/csv;charset=utf-8' }); // the first character tells Excel the file is UTF-8
  const a = document.createElement('a'), d = new Date();
  a.href = URL.createObjectURL(blob); a.download = csvName(what, `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
  document.body.appendChild(a); a.click(); a.remove();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

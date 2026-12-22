/**
 * Print / save as PDF one part of the page: the body gets data-print="<id>" while the browser's print dialog is open,
 * and the print CSS (index.css) shows only that section (the reports reader prints on a light page; the analysis
 * view keeps its dark colours). The browser's "Save as PDF" printer gives the PDF.
 */
export function printPart(id: string, title?: string) {
  const body = document.body
  const oldTitle = document.title
  body.dataset.print = id
  if (title) document.title = title                 // default PDF file name
  const done = () => {
    delete body.dataset.print
    document.title = oldTitle
    window.removeEventListener('afterprint', done)
  }
  window.addEventListener('afterprint', done)
  requestAnimationFrame(() => requestAnimationFrame(() => window.print()))
}

/**
 * Frontend mirror of the official Smart Properties Limited letterhead ("Pad")
 * from `Pad-Smart Properties-1.doc`. Used for in-app print previews and browser
 * Print-to-PDF exports with repeating headers, footers, and exact safe-zone margins.
 */
export const SMART_PROPERTIES_PAD = {
  companyName: 'Smart Properties Limited',
  tagline: '* Quality * Comfort * Luxury',
  logoSrc: '/images/spl_image.jpg',
  dividerHex: '#2d4a7c',
  footerLine1:
    'Jahir Smart Tower, 205/1-205/1/A, West Kafrul, Begum Rokeya Sharani, Mirpur, Dhaka-1207, Bangladesh.',
  footerLine2:
    'Tel: +880-9678-100500, Fax : +880-2-9141986, E-mail: info@smartpropertiesbd.com, www.smartpropertiesbd.com',
  pageCssMargin: '1.45in 0.65in 1.05in 0.65in',
} as const;

export interface PrintLetterheadOptions {
  title: string;
  bodyHtml: string;
  letterhead?: boolean;
  orientation?: 'portrait' | 'landscape';
}

/**
 * Opens an isolated printable window pre-configured with `@page` margins,
 * repeating Smart Properties Limited header & footer (or plain mode when
 * `letterhead: false`), and triggers the browser print dialog.
 */
export function printHtmlWithLetterhead({
  title,
  bodyHtml,
  letterhead = true,
  orientation = 'portrait',
}: PrintLetterheadOptions): void {
  const win = window.open('', '_blank', 'width=960,height=780');
  if (!win) {
    window.print();
    return;
  }

  const origin = window.location.origin;
  const logoUrl = `${origin}${SMART_PROPERTIES_PAD.logoSrc}`;
  const pageMargin = letterhead ? SMART_PROPERTIES_PAD.pageCssMargin : '0.55in 0.55in 0.55in 0.55in';

  const headerMarkup = letterhead
    ? `
      <div class="spl-print-header">
        <div class="spl-print-header-row">
          <img src="${logoUrl}" alt="${SMART_PROPERTIES_PAD.companyName}" class="spl-print-logo" />
          <div>
            <div class="spl-print-company">${SMART_PROPERTIES_PAD.companyName}</div>
            <div class="spl-print-tagline">${SMART_PROPERTIES_PAD.tagline}</div>
          </div>
        </div>
        <div class="spl-print-divider"></div>
      </div>`
    : '';

  const footerMarkup = letterhead
    ? `
      <div class="spl-print-footer">
        <div class="spl-print-footer-line">${SMART_PROPERTIES_PAD.footerLine1}</div>
        <div class="spl-print-footer-line">${SMART_PROPERTIES_PAD.footerLine2}</div>
      </div>`
    : '';

  win.document.write(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${title.replace(/</g, '&lt;')}</title>
  <style>
    @page {
      size: A4 ${orientation};
      margin: ${pageMargin};
      @bottom-right {
        content: "Page " counter(page) " of " counter(pages);
        font-family: "Segoe UI", Arial, sans-serif;
        font-size: 8pt;
        color: #475569;
      }
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: "Segoe UI", Arial, sans-serif;
      color: #0f172a;
      font-size: 9.5pt;
      line-height: 1.4;
      background: #fff;
    }
    .spl-print-header {
      position: fixed;
      top: -1.25in;
      left: 0;
      right: 0;
      height: 1.1in;
      background: #fff;
    }
    .spl-print-header-row {
      display: flex;
      align-items: center;
      gap: 12px;
      padding-bottom: 6px;
    }
    .spl-print-logo {
      width: 66px;
      height: 66px;
      object-fit: contain;
    }
    .spl-print-company {
      font-size: 16pt;
      font-weight: 700;
      color: #16386f;
      letter-spacing: -0.01em;
    }
    .spl-print-tagline {
      font-size: 9.5pt;
      font-style: italic;
      font-weight: 600;
      color: #15549a;
    }
    .spl-print-divider {
      height: 2.5px;
      width: 100%;
      background: linear-gradient(90deg, ${SMART_PROPERTIES_PAD.dividerHex} 0%, ${SMART_PROPERTIES_PAD.dividerHex} 45%, rgba(45, 74, 124, 0) 100%);
    }
    .spl-print-footer {
      position: fixed;
      bottom: -0.88in;
      left: 0;
      right: 0;
      border-top: 1px solid #cbd5e1;
      padding-top: 6px;
      text-align: center;
      font-size: 7.5pt;
      color: #334155;
      line-height: 1.45;
    }
    table { width: 100%; border-collapse: collapse; }
    thead { display: table-header-group; }
    tfoot { display: table-footer-group; }
    tr { page-break-inside: avoid; break-inside: avoid; }
    th, td { border: 1px solid #cbd5e1; padding: 5px 8px; text-align: left; font-size: 8.5pt; }
    th { background: #2d4a7c; color: #fff; font-weight: 600; }
    .right { text-align: right; font-variant-numeric: tabular-nums; }
  </style>
</head>
<body>
  ${headerMarkup}
  ${footerMarkup}
  <main>${bodyHtml}</main>
  <script>
    window.addEventListener('load', function () {
      setTimeout(function () { window.focus(); window.print(); }, 180);
    });
  </script>
</body>
</html>`);
  win.document.close();
}

const waitForImages = (doc) =>
  Promise.all(
    Array.from(doc.images || []).map((image) => {
      if (image.complete) {
        return Promise.resolve();
      }
      return new Promise((resolve) => {
        image.onload = resolve;
        image.onerror = resolve;
      });
    })
  );

/**
 * Self-contained print CSS only — do not pull page stylesheets.
 * Parent app CSS (overflow:hidden on #root/modals) was clipping deduction amounts in print.
 */
const PAYSLIP_PRINT_CSS = `
  * {
    box-sizing: border-box;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
    color-adjust: exact !important;
  }
  html, body {
    margin: 0;
    padding: 0;
    background: #fff !important;
    height: auto !important;
    overflow: visible !important;
    color: #1b2533;
  }
  body { padding: 0; }
  @page { size: A4 portrait; margin: 8mm 8mm 10mm; }

  .payslip-document {
    --payslip-primary: #0f4ca3;
    --payslip-secondary: #21aa9c;
    --payslip-ink: #1b2533;
    --payslip-muted: #667085;
    --payslip-line: #e4e7ec;
    --payslip-band: #f2f4f7;
    max-width: none !important;
    width: 100% !important;
    margin: 0 !important;
    padding: 0 !important;
    border: none !important;
    border-radius: 0 !important;
    box-shadow: none !important;
    background: #fff;
    font-family: "Segoe UI", "Helvetica Neue", Arial, sans-serif;
    font-size: 10.5px;
    line-height: 1.4;
    color: var(--payslip-ink);
    overflow: visible !important;
  }
  .payslip-letterhead { display: flex; justify-content: space-between; align-items: center; gap: 16px; }
  .payslip-brand { display: flex; align-items: center; gap: 12px; min-width: 0; }
  .payslip-logo { width: 56px; height: 56px; flex: 0 0 56px; object-fit: contain; }
  .payslip-logo-fallback {
    display: grid; place-items: center; border-radius: 50%;
    background: var(--payslip-primary); color: #fff; font-size: 20px; font-weight: 800;
  }
  .payslip-company-name {
    font-size: 18px; font-weight: 800; letter-spacing: 0.3px;
    color: var(--payslip-primary); text-transform: uppercase;
  }
  .payslip-company-tagline { font-size: 11px; color: var(--payslip-muted); font-style: italic; }
  .payslip-company-reg { font-size: 10.5px; color: var(--payslip-muted); }
  .payslip-company-contact {
    display: flex; flex-direction: column; align-items: flex-end; gap: 2px;
    text-align: right; font-size: 10.5px; color: var(--payslip-muted); max-width: 45%; white-space: pre-line;
  }
  .payslip-rule {
    height: 3px; margin: 12px 0 14px; border-radius: 2px;
    background: linear-gradient(90deg, var(--payslip-primary) 0 70%, var(--payslip-secondary) 70% 100%);
  }
  .payslip-title-row { display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; margin-bottom: 12px; }
  .payslip-title-row h1 { margin: 0; font-size: 22px; font-weight: 800; letter-spacing: 3px; color: var(--payslip-ink); }
  .payslip-title-row dl { display: flex; flex-wrap: wrap; gap: 14px; margin: 0; justify-content: flex-end; }
  .payslip-title-row dt { font-size: 9.5px; text-transform: uppercase; letter-spacing: 0.5px; color: var(--payslip-muted); }
  .payslip-title-row dd { margin: 0; font-weight: 700; max-width: 220px; overflow-wrap: anywhere; }
  .payslip-details {
    display: grid; grid-template-columns: repeat(3, minmax(0, 1fr));
    border: 1px solid var(--payslip-line); border-radius: 4px; margin-bottom: 12px; overflow: visible;
  }
  .payslip-details > div {
    display: flex; flex-direction: column; gap: 2px; padding: 6px 8px;
    border-bottom: 1px solid var(--payslip-line); border-right: 1px solid var(--payslip-line); min-width: 0;
  }
  .payslip-details > div:nth-child(3n) { border-right: none; }
  .payslip-details span { font-size: 9.5px; text-transform: uppercase; letter-spacing: 0.4px; color: var(--payslip-muted); }
  .payslip-details strong { font-weight: 600; overflow-wrap: anywhere; color: var(--payslip-ink); }

  .payslip-tables {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
    align-items: start;
    margin-bottom: 12px;
    overflow: visible !important;
    width: 100%;
  }
  .payslip-tables > * { min-width: 0; overflow: visible !important; }

  .payslip-table {
    width: 100%;
    border-collapse: collapse;
    table-layout: fixed;
    overflow: visible !important;
  }
  .payslip-table th,
  .payslip-table td {
    padding: 5px 6px;
    text-align: left;
    border-bottom: 1px solid var(--payslip-line);
    vertical-align: top;
    overflow: visible !important;
    color: var(--payslip-ink);
  }
  .payslip-table th {
    background: var(--payslip-primary) !important;
    color: #fff !important;
    font-size: 10px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.4px;
  }
  /* Label column narrower so Current/YTD amounts are never clipped */
  .payslip-table th:first-child,
  .payslip-table td:first-child {
    width: 38%;
    overflow-wrap: anywhere;
    word-break: break-word;
  }
  .payslip-table th:nth-child(2),
  .payslip-table td:nth-child(2),
  .payslip-table th:nth-child(3),
  .payslip-table td:nth-child(3) {
    width: 31%;
  }
  .payslip-table .payslip-total-row td {
    background: var(--payslip-band);
    border-top: 2px solid var(--payslip-ink);
    border-bottom: none;
    font-weight: 800;
  }
  .payslip-table thead { display: table-header-group; }
  .payslip-table tbody { display: table-row-group; }
  .payslip-table tr { break-inside: avoid; page-break-inside: avoid; }

  .payslip-num {
    text-align: right !important;
    font-variant-numeric: tabular-nums;
    white-space: nowrap !important;
    overflow: visible !important;
    font-size: 10px;
    color: var(--payslip-ink) !important;
  }
  .payslip-num.payslip-muted,
  .payslip-muted {
    color: var(--payslip-muted) !important;
  }

  .payslip-summary { display: grid; grid-template-columns: 1fr 1fr 1.25fr; gap: 8px; margin-bottom: 18px; }
  .payslip-summary > div {
    display: flex; flex-direction: column; gap: 2px; padding: 8px 10px;
    background: var(--payslip-band); border-radius: 4px;
  }
  .payslip-summary span { font-size: 10px; text-transform: uppercase; letter-spacing: 0.5px; color: var(--payslip-muted); font-weight: 700; }
  .payslip-summary strong { font-size: 15px; font-weight: 800; font-variant-numeric: tabular-nums; color: var(--payslip-ink); }
  .payslip-summary .payslip-summary-net { background: var(--payslip-primary); color: #fff; }
  .payslip-summary .payslip-summary-net span,
  .payslip-summary .payslip-summary-net small { color: rgba(255,255,255,0.85); }
  .payslip-summary .payslip-summary-net strong { font-size: 18px; color: #fff; }

  .payslip-signatures { display: grid; grid-template-columns: 1fr 1fr; gap: 36px; margin: 6px 0 16px; }
  .payslip-signatures > div { display: flex; flex-direction: column; gap: 2px; }
  .payslip-signature-line { height: 28px; border-bottom: 1px solid var(--payslip-ink); margin-bottom: 4px; }
  .payslip-signatures span { font-size: 10.5px; color: var(--payslip-muted); }

  .payslip-footer {
    padding-top: 8px; border-top: 1px solid var(--payslip-line);
    font-size: 10.5px; color: var(--payslip-muted); text-align: center;
  }
  .payslip-footer p { margin: 2px 0; }

  .payslip-actions,
  .payslip-print-root > .payslip-actions { display: none !important; }

  .payslip-letterhead,
  .payslip-title-row,
  .payslip-details,
  .payslip-summary,
  .payslip-signatures,
  .payslip-footer {
    break-inside: avoid;
    page-break-inside: avoid;
  }
  /* Allow earnings/deductions block to split across pages if needed — never drop it */
  .payslip-tables {
    break-inside: auto;
    page-break-inside: auto;
  }
`;

export const printPayslipDocument = async (sourceEl) => {
  if (!sourceEl) {
    throw new Error('Payslip is not ready to print.');
  }

  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.setAttribute('title', 'Payslip print');
  // Full A4-sized off-screen iframe — zero-size iframes clip table amount columns in print
  iframe.style.position = 'fixed';
  iframe.style.left = '-10000px';
  iframe.style.top = '0';
  iframe.style.width = '210mm';
  iframe.style.height = '297mm';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument;
  const win = iframe.contentWindow;
  if (!doc || !win) {
    iframe.remove();
    throw new Error('Unable to open print preview.');
  }

  const primary = sourceEl.style.getPropertyValue('--payslip-primary') || '#0f4ca3';
  const secondary = sourceEl.style.getPropertyValue('--payslip-secondary') || '#21aa9c';

  doc.open();
  doc.write(`<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="payslip-layout" content="letterhead-v2" />
    <title>Payslip</title>
    <style>
      ${PAYSLIP_PRINT_CSS}
      .payslip-document {
        --payslip-primary: ${primary};
        --payslip-secondary: ${secondary};
      }
    </style>
  </head>
  <body></body>
</html>`);
  doc.close();

  const clone = sourceEl.cloneNode(true);
  clone.setAttribute('data-payslip-layout', 'letterhead-v2');
  // Ensure CSS variables survive the clone
  clone.style.setProperty('--payslip-primary', primary);
  clone.style.setProperty('--payslip-secondary', secondary);
  doc.body.appendChild(clone);
  await waitForImages(doc);
  await new Promise((resolve) => setTimeout(resolve, 200));

  const cleanup = () => {
    window.setTimeout(() => {
      try {
        iframe.remove();
      } catch (error) {
        // ignore
      }
    }, 500);
  };
  win.addEventListener('afterprint', cleanup, { once: true });
  win.focus();
  win.print();
  window.setTimeout(cleanup, 4000);
};

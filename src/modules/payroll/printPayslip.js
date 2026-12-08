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

const collectStyles = () =>
  Array.from(document.querySelectorAll('style, link[rel="stylesheet"]'))
    .map((node) => node.outerHTML)
    .join('\n');

/** Self-contained letterhead layout so print/download stays correct even if page CSS is cached/stale. */
const PAYSLIP_PRINT_CSS = `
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
    font-size: 11.5px;
    line-height: 1.45;
    color: var(--payslip-ink);
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
  }
  .payslip-letterhead { display: flex; justify-content: space-between; align-items: center; gap: 24px; }
  .payslip-brand { display: flex; align-items: center; gap: 14px; min-width: 0; }
  .payslip-logo { width: 68px; height: 68px; flex: 0 0 68px; object-fit: contain; }
  .payslip-logo-fallback {
    display: grid; place-items: center; border-radius: 50%;
    background: var(--payslip-primary); color: #fff; font-size: 24px; font-weight: 800;
  }
  .payslip-company-name {
    font-size: 22px; font-weight: 800; letter-spacing: 0.3px;
    color: var(--payslip-primary); text-transform: uppercase;
  }
  .payslip-company-tagline { font-size: 12.5px; color: var(--payslip-muted); font-style: italic; }
  .payslip-company-reg { font-size: 11.5px; color: var(--payslip-muted); }
  .payslip-company-contact {
    display: flex; flex-direction: column; align-items: flex-end; gap: 2px;
    text-align: right; font-size: 12px; color: var(--payslip-muted); max-width: 45%; white-space: pre-line;
  }
  .payslip-rule {
    height: 4px; margin: 16px 0 18px; border-radius: 2px;
    background: linear-gradient(90deg, var(--payslip-primary) 0 70%, var(--payslip-secondary) 70% 100%);
  }
  .payslip-title-row { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; margin-bottom: 16px; }
  .payslip-title-row h1 { margin: 0; font-size: 28px; font-weight: 800; letter-spacing: 4px; color: var(--payslip-ink); }
  .payslip-title-row dl { display: flex; gap: 22px; margin: 0; }
  .payslip-title-row dt { font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.6px; color: var(--payslip-muted); }
  .payslip-title-row dd { margin: 0; font-weight: 700; }
  .payslip-details {
    display: grid; grid-template-columns: repeat(3, minmax(0, 1fr));
    border: 1px solid var(--payslip-line); border-radius: 4px; margin-bottom: 18px; overflow: hidden;
  }
  .payslip-details > div {
    display: flex; flex-direction: column; gap: 2px; padding: 8px 12px;
    border-bottom: 1px solid var(--payslip-line); border-right: 1px solid var(--payslip-line); min-width: 0;
  }
  .payslip-details > div:nth-child(3n) { border-right: none; }
  .payslip-details span { font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.5px; color: var(--payslip-muted); }
  .payslip-details strong { font-weight: 600; overflow-wrap: anywhere; }
  .payslip-tables { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; align-items: start; margin-bottom: 16px; }
  .payslip-table { width: 100%; border-collapse: collapse; table-layout: fixed; }
  .payslip-table th, .payslip-table td {
    padding: 7px 10px; text-align: left; border-bottom: 1px solid var(--payslip-line); overflow-wrap: anywhere;
  }
  .payslip-table th {
    background: var(--payslip-primary) !important; color: #fff !important;
    font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.6px;
  }
  .payslip-table th:first-child, .payslip-table td:first-child { width: 46%; }
  .payslip-table .payslip-total-row td {
    background: var(--payslip-band); border-top: 2px solid var(--payslip-ink); border-bottom: none; font-weight: 800;
  }
  .payslip-table tr, .payslip-letterhead, .payslip-title-row, .payslip-details, .payslip-summary, .payslip-signatures, .payslip-footer {
    break-inside: avoid; page-break-inside: avoid;
  }
  .payslip-table thead { display: table-header-group; }
  .payslip-num { text-align: right !important; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .payslip-muted { color: var(--payslip-muted); }
  .payslip-summary { display: grid; grid-template-columns: 1fr 1fr 1.25fr; gap: 10px; margin-bottom: 26px; }
  .payslip-summary > div {
    display: flex; flex-direction: column; gap: 2px; padding: 10px 14px;
    background: var(--payslip-band); border-radius: 4px;
  }
  .payslip-summary span { font-size: 11px; text-transform: uppercase; letter-spacing: 0.6px; color: var(--payslip-muted); font-weight: 700; }
  .payslip-summary strong { font-size: 17px; font-weight: 800; font-variant-numeric: tabular-nums; }
  .payslip-summary .payslip-summary-net { background: var(--payslip-primary); color: #fff; }
  .payslip-summary .payslip-summary-net span,
  .payslip-summary .payslip-summary-net small { color: rgba(255,255,255,0.85); }
  .payslip-summary .payslip-summary-net strong { font-size: 21px; }
  .payslip-signatures { display: grid; grid-template-columns: 1fr 1fr; gap: 48px; margin: 8px 0 22px; }
  .payslip-signatures > div { display: flex; flex-direction: column; gap: 2px; }
  .payslip-signature-line { height: 36px; border-bottom: 1px solid var(--payslip-ink); margin-bottom: 6px; }
  .payslip-signatures span { font-size: 11.5px; color: var(--payslip-muted); }
  .payslip-footer {
    padding-top: 10px; border-top: 1px solid var(--payslip-line);
    font-size: 11.5px; color: var(--payslip-muted); text-align: center;
  }
  .payslip-footer p { margin: 2px 0; }
  .payslip-actions { display: none !important; }
`;

export const printPayslipDocument = async (sourceEl) => {
  if (!sourceEl) {
    throw new Error('Payslip is not ready to print.');
  }

  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.setAttribute('title', 'Payslip print');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument;
  const win = iframe.contentWindow;
  if (!doc || !win) {
    iframe.remove();
    throw new Error('Unable to open print preview.');
  }

  doc.open();
  doc.write(`<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="payslip-layout" content="letterhead-v2" />
    <title>Payslip</title>
    ${collectStyles()}
    <style>
      html, body {
        margin: 0;
        padding: 0;
        background: #fff !important;
        height: auto !important;
        overflow: visible !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
        color-adjust: exact !important;
      }
      body { padding: 8mm 10mm; }
      @page { size: A4 portrait; margin: 10mm 10mm 12mm; }
      @media print {
        html, body { padding: 0 !important; }
        * {
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
          color-adjust: exact !important;
        }
      }
      ${PAYSLIP_PRINT_CSS}
    </style>
  </head>
  <body></body>
</html>`);
  doc.close();

  const clone = sourceEl.cloneNode(true);
  clone.setAttribute('data-payslip-layout', 'letterhead-v2');
  doc.body.appendChild(clone);
  await waitForImages(doc);
  await new Promise((resolve) => setTimeout(resolve, 160));

  const cleanup = () => {
    window.setTimeout(() => iframe.remove(), 400);
  };
  win.addEventListener('afterprint', cleanup, { once: true });
  win.focus();
  win.print();
  window.setTimeout(cleanup, 2000);
};

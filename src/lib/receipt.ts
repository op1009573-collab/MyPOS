import { formatDateTime, formatPeso } from './api.ts';
import type { SaleRecord } from '../types/index.ts';

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.trim().split(/\s+/);
  if (words.length === 0 || (words.length === 1 && words[0] === '')) return [''];

  const lines: string[] = [];
  let currentLine = '';

  for (const word of words) {
    const testLine = currentLine ? `${currentLine} ${word}` : word;
    if (ctx.measureText(testLine).width <= maxWidth) {
      currentLine = testLine;
    } else {
      if (currentLine) {
        lines.push(currentLine);
        currentLine = '';
      }
      if (ctx.measureText(word).width <= maxWidth) {
        currentLine = word;
      } else {
        let chunk = '';
        for (const ch of word) {
          if (ctx.measureText(chunk + ch).width <= maxWidth) {
            chunk += ch;
          } else {
            if (chunk) lines.push(chunk);
            chunk = ch;
          }
        }
        currentLine = chunk;
      }
    }
  }

  if (currentLine) lines.push(currentLine);
  return lines;
}

export async function downloadReceiptPng(
  sale: SaleRecord,
  settings: Record<string, string>
): Promise<void> {
  if (typeof document === 'undefined') return;

  if (document.fonts?.ready) {
    await Promise.race([
      document.fonts.ready,
      new Promise<void>((resolve) => setTimeout(resolve, 300)),
    ]);
  }

  const width = 420;
  const padX = 28;
  const contentWidth = width - padX * 2;
  const scale = 2;

  const monoFont = (weight: number, size: number) =>
    `${weight} ${size}px "JetBrains Mono", "DM Sans", ui-monospace, SFMono-Regular, monospace, sans-serif`;
  const displayFont = (weight: number, size: number) =>
    `${weight} ${size}px "Plus Jakarta Sans", "DM Sans", system-ui, sans-serif`;

  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d');
  if (!mCtx) return;

  const businessName = settings.business_name || 'No Choice Food Hub';
  const branchAddress =
    settings.branch_address || 'Rizal Avenue, Calbayog City, Western Samar';
  const contactNumber = settings.contact_number || '(055) 209-1842';
  const footerText =
    settings.receipt_footer || 'Thank you for dining with No Choice Food Hub!';

  mCtx.font = displayFont(700, 18);
  const titleLines = wrapCanvasText(mCtx, businessName, contentWidth);

  mCtx.font = monoFont(400, 12);
  const addressLines = wrapCanvasText(mCtx, branchAddress, contentWidth);
  const contactLines = wrapCanvasText(mCtx, contactNumber, contentWidth);
  const footerLines = wrapCanvasText(mCtx, footerText, contentWidth);

  const metaRows: Array<{ label: string; value: string; bold?: boolean }> = [
    { label: 'Receipt #:', value: sale.receiptNumber, bold: true },
    { label: 'Date:', value: formatDateTime(sale.createdAt) },
    { label: 'Cashier:', value: sale.cashierName },
    { label: 'Customer:', value: sale.customerName },
    { label: 'Payment:', value: sale.paymentMethod, bold: true },
  ];

  const wrappedItems = sale.items.map((item) => {
    mCtx.font = monoFont(600, 12);
    const priceText = formatPeso(item.subtotal);
    const priceWidth = mCtx.measureText(priceText).width;
    const nameLines = wrapCanvasText(
      mCtx,
      item.productName,
      Math.max(120, contentWidth - priceWidth - 14)
    );
    const detail = `${item.quantity} x ${formatPeso(item.unitPrice)}`;
    return {
      nameLines,
      detail,
      priceText,
    };
  });

  // Compute exact dynamic height
  let y = 28;
  y += titleLines.length * 22;
  y += 4 + addressLines.length * 16;
  y += contactLines.length * 16;
  y += 14; // dashed divider spacing

  y += 14 + metaRows.length * 18 + 10;
  y += 14; // dashed divider spacing

  for (const item of wrappedItems) {
    y += item.nameLines.length * 16 + 16 + 8;
  }
  y += 8; // dashed divider spacing

  // Totals block
  y += 14 + 18 + 18 + 8 + 24; // Subtotal, Discount, solid line, TOTAL
  y += sale.paymentMethod === 'Cash' ? 18 + 18 : 18;
  y += 16; // dashed divider spacing

  y += 14 + footerLines.length * 16 + 24;

  const totalHeight = Math.ceil(y);

  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = totalHeight * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.scale(scale, scale);

  // White thermal receipt paper background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, totalHeight);

  const drawDashedLine = (lineY: number) => {
    ctx.save();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(padX, lineY);
    ctx.lineTo(width - padX, lineY);
    ctx.stroke();
    ctx.restore();
  };

  let curY = 28;

  // Store Header
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#0f172a';
  ctx.font = displayFont(700, 18);
  for (const line of titleLines) {
    ctx.fillText(line, width / 2, curY);
    curY += 22;
  }

  curY += 4;
  ctx.fillStyle = '#475569';
  ctx.font = monoFont(400, 12);
  for (const line of addressLines) {
    ctx.fillText(line, width / 2, curY);
    curY += 16;
  }

  ctx.fillStyle = '#64748b';
  for (const line of contactLines) {
    ctx.fillText(line, width / 2, curY);
    curY += 16;
  }

  curY += 14;
  drawDashedLine(curY);
  curY += 14;

  // Metadata rows
  for (const row of metaRows) {
    ctx.textAlign = 'left';
    ctx.fillStyle = '#334155';
    ctx.font = monoFont(400, 12);
    ctx.fillText(row.label, padX, curY);

    ctx.textAlign = 'right';
    ctx.font = monoFont(row.bold ? 600 : 400, 12);
    ctx.fillStyle = '#0f172a';
    ctx.fillText(row.value, width - padX, curY);
    curY += 18;
  }

  curY += 10;
  drawDashedLine(curY);
  curY += 14;

  // Line items
  for (const item of wrappedItems) {
    ctx.textAlign = 'left';
    ctx.fillStyle = '#0f172a';
    ctx.font = monoFont(600, 12);
    item.nameLines.forEach((line, idx) => {
      ctx.fillText(line, padX, curY);
      if (idx === 0) {
        ctx.textAlign = 'right';
        ctx.fillText(item.priceText, width - padX, curY);
        ctx.textAlign = 'left';
      }
      curY += 16;
    });

    ctx.fillStyle = '#64748b';
    ctx.font = monoFont(400, 11);
    ctx.fillText(item.detail, padX, curY);
    curY += 24;
  }

  drawDashedLine(curY);
  curY += 14;

  // Totals
  const drawSummaryRow = (
    label: string,
    value: string,
    options?: { bold?: boolean; large?: boolean }
  ) => {
    const size = options?.large ? 14 : 12;
    const weight = options?.bold ? 700 : 400;
    ctx.font = monoFont(weight, size);
    ctx.fillStyle = '#0f172a';
    ctx.textAlign = 'left';
    ctx.fillText(label, padX, curY);
    ctx.textAlign = 'right';
    ctx.fillText(value, width - padX, curY);
    curY += options?.large ? 22 : 18;
  };

  drawSummaryRow('Subtotal', formatPeso(sale.subtotal));
  drawSummaryRow('Discount', formatPeso(sale.discount));

  curY += 3;
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padX, curY);
  ctx.lineTo(width - padX, curY);
  ctx.stroke();
  curY += 8;

  drawSummaryRow('TOTAL', formatPeso(sale.totalAmount), { bold: true, large: true });

  if (sale.paymentMethod === 'Cash') {
    drawSummaryRow('Cash', formatPeso(sale.amountTendered));
    drawSummaryRow('Change', formatPeso(sale.changeAmount), { bold: true });
  } else {
    drawSummaryRow(`Paid (${sale.paymentMethod})`, formatPeso(sale.totalAmount), {
      bold: true,
    });
  }

  curY += 14;
  drawDashedLine(curY);
  curY += 14;

  // Footer
  ctx.textAlign = 'center';
  ctx.fillStyle = '#64748b';
  ctx.font = monoFont(400, 11);
  for (const line of footerLines) {
    ctx.fillText(line, width / 2, curY);
    curY += 16;
  }

  const filename = `Receipt-${sale.receiptNumber}.png`;

  const triggerDownload = (href: string, revokeAfter: boolean) => {
    const link = document.createElement('a');
    link.href = href;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    if (revokeAfter) {
      setTimeout(() => URL.revokeObjectURL(href), 1000);
    }
  };

  await new Promise<void>((resolve) => {
    canvas.toBlob((blob) => {
      if (blob) {
        const url = URL.createObjectURL(blob);
        triggerDownload(url, true);
      } else {
        triggerDownload(canvas.toDataURL('image/png'), false);
      }
      resolve();
    }, 'image/png');
  });
}

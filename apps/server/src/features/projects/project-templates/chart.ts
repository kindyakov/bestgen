const formatNumber = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 6 });

export const chartExample = "2020; 24\n2021; 37\n2022; 55\n2023; 86\n2024; 120";

export function escapeTemplateText(text: string) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function chartMarkup(value: string) {
  const rows = value
    .trim()
    .split(/\r?\n/)
    .filter((line) => line.trim());
  if (/^(год|метка|период|дата|label|year)[;\t,]/i.test(rows[0] ?? "")) rows.shift();
  if (rows.length < 2 || rows.length > 12)
    throw new Error("Для графика нужно от 2 до 12 строк с данными.");
  const points = rows.map((row, i) => {
    const cells = row.split(row.includes("\t") ? "\t" : row.includes(";") ? ";" : ",");
    const label = cells[0]?.trim();
    const number = cells[1]?.trim().replace(",", ".");
    const numeric = Number(number);
    if (
      cells.length !== 2 ||
      !label ||
      label.length > 24 ||
      !number ||
      !/^[+-]?\d+(?:\.\d{1,6})?$/.test(number) ||
      Math.abs(numeric) > 1e9
    )
      throw new Error(`Строка ${i + 1}. Укажите метку и число через точку с запятой.`);
    return { label, numeric };
  });
  const low = Math.min(0, ...points.map(({ numeric }) => numeric));
  const high = Math.max(0, ...points.map(({ numeric }) => numeric));
  const span = high - low || 1;
  const y = (value: number) => +(285 - ((value - low) / span) * 240).toFixed(2);
  const x = (index: number) => +(110 + (index * 820) / (points.length - 1)).toFixed(2);
  const line = points.map(({ numeric }, i) => `${x(i)},${y(numeric)}`).join(" ");
  const grid = [0, 1, 2, 3]
    .map((i) => {
      const value = low + (span * i) / 3;
      return `<path class="grid" d="M110 ${y(value)}H930"/><text x="100" y="${y(value) + 6}" text-anchor="end">${formatNumber.format(value)}</text>`;
    })
    .join("");
  const labels = points
    .map(({ label }, i) =>
      i === points.length - 1 || i % Math.ceil(points.length / 6) === 0
        ? `<text x="${x(i)}" y="325" text-anchor="middle">${escapeTemplateText(label)}</text>`
        : "",
    )
    .join("");
  const dots = points
    .map(({ numeric }, i) => `<circle cx="${x(i)}" cy="${y(numeric)}" r="6"/>`)
    .join("");
  const first = points[0]!.numeric;
  const last = points.at(-1)!.numeric;
  const change = last - first;
  const changeLabel = formatNumber.format(change);
  const lastLabel = formatNumber.format(last);
  return {
    svg: `<svg viewBox="0 0 1000 355" role="img" aria-label="Линейный график. Первое значение ${formatNumber.format(first)}, последнее ${lastLabel}">
      <g class="axis">${grid}${labels}</g>
      <polygon class="area" points="${line} 930,${y(0)} 110,${y(0)}"/>
      <style>@keyframes bestgen-template-line { from { stroke-dashoffset: 1 } to { stroke-dashoffset: 0 } }</style>
      <polyline class="line" pathLength="1" points="${line}" style="stroke-dasharray:1;animation-name:bestgen-template-line"/>
      <g class="points" fill="#9d3029">${dots}<text x="930" y="${y(last) - 14}" text-anchor="end" font-family="Arial" font-weight="bold" font-size="24">${lastLabel}</text></g>
    </svg>`,
    metric: `<strong>${change > 0 ? "+" : ""}${changeLabel}</strong><span>Изменение за период</span>`,
  };
}

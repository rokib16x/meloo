/** Seven days of sales as a small area chart, today on the right. Drawn on the server: no script, one tooltip per day. */
export function SalesChart({ values, labels, title }: { values: number[]; labels: string[]; title: string }) {
  const w = 300, h = 80, pad = 6;
  const max = Math.max(1, ...values);
  const x = (i: number) => pad + (i * (w - pad * 2)) / (values.length - 1);
  const y = (v: number) => h - pad - (v / max) * (h - pad * 2);
  const line = values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(" ");
  const area = `${line} L${x(values.length - 1)} ${h} L${x(0)} ${h} Z`;
  return (
    <svg className="saleschart" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" role="img" aria-label={title}>
      <path d={area} className="area" />
      <path d={line} className="line" />
      {values.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r="3" className="dot"><title>{`${labels[i]}: ${v.toFixed(2)}`}</title></circle>)}
    </svg>
  );
}

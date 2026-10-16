import { parseBlocks } from "@modules/knowledge/service";

/** The article's text as elements (never as raw HTML), so whatever an author types is shown, not run. */
export function ArticleView({ body }: { body: string }) {
  return (
    <div className="article">
      {parseBlocks(body).map((b, i) =>
        b.kind === "h2" ? <h2 key={i}>{b.text}</h2>
        : b.kind === "h3" ? <h3 key={i}>{b.text}</h3>
        : b.kind === "ul" ? <ul key={i}>{b.items.map((x, j) => <li key={j}>{x}</li>)}</ul>
        : b.kind === "ol" ? <ol key={i}>{b.items.map((x, j) => <li key={j}>{x}</li>)}</ol>
        : <p key={i}>{b.text}</p>)}
    </div>
  );
}

import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeNumericColumns from "../lib/rehypeNumericColumns";

/** Markdown com tabelas (GFM); tabelas largas rolam na horizontal em vez de estourar a tela. */
export default function Md({ children }: { children: string }) {
  return (
    <Markdown
      remarkPlugins={[remarkGfm]}
      rehypePlugins={[rehypeNumericColumns]}
      components={{
        table: ({ children }) => (
          <div className="md-table">
            <table>{children}</table>
          </div>
        ),
      }}
    >
      {children}
    </Markdown>
  );
}

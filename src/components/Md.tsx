import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";

/** Markdown com tabelas (GFM); tabelas largas rolam na horizontal em vez de estourar a tela. */
export default function Md({ children }: { children: string }) {
  return (
    <Markdown
      remarkPlugins={[remarkGfm]}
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

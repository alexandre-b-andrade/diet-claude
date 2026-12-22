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
        // Sem imagens remotas: um documento malicioso poderia fazer o modelo montar um endereço com
        // dados do usuário, e o navegador o enviaria só de exibir a mensagem.
        img: ({ alt }) => <>{alt}</>,
        a: ({ href, children }) => (
          <a href={href} target="_blank" rel="noreferrer noopener">
            {children}
          </a>
        ),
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

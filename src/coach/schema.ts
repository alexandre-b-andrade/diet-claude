import { z } from "zod";
import type { Faixa } from "../lib/limits";

// O zod compila validadores com eval, que a política de segurança da página bloqueia.
z.config({ jitless: true });

/**
 * Formatos aceitos nas ferramentas do coach. Um registro com data fora do padrão não apareceria
 * em nenhuma tela; com a validação, o erro volta ao modelo e ele corrige na mesma resposta.
 */
export const dataStr = () => z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, "Use o formato YYYY-MM-DD");
export const horaStr = () => z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use o formato HH:MM (24 h)");
export const faixa = ([min, max]: Faixa) => z.number().min(min).max(max);
/** Quantidade ou macro: nunca negativo. */
export const naoNeg = () => z.number().min(0);

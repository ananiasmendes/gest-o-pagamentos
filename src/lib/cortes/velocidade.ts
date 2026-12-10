/* Velocidade das oficinas: peças por dia útil, a partir das entregas de costura que abateram cada lote. */
import type { Alocacao } from './calc';

const DIA = 86400000;
const paraDia = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const paraIso = (t: number) => new Date(t).toISOString().slice(0, 10);

/** Dias úteis (seg a sex) depois de `de` até `ate`, inclusive. Feriados não são descontados. */
export function diasUteis(de: string, ate: string): string[] {
  const out: string[] = [];
  for (let t = paraDia(de) + DIA, fim = paraDia(ate); t <= fim; t += DIA) {
    const d = new Date(t).getUTCDay();
    if (d !== 0 && d !== 6) out.push(paraIso(t));
  }
  return out;
}

/** Soma ou subtrai dias corridos de uma data. */
export const somarDias = (iso: string, n: number) => paraIso(paraDia(iso) + n * DIA);

export interface Velocidade {
  /** peças entregues */
  pecas: number;
  /** dias úteis em que a oficina tinha esse trabalho em mãos (lotes que se sobrepõem contam uma vez só) */
  dias: number;
  porDia: number | null;
  /** dias úteis, em média, entre o envio do lote e a entrega de cada peça */
  prazoMedio: number | null;
  lotes: number;
}

/**
 * Mede a velocidade de um conjunto de entregas (normalmente de uma oficina, de um modelo ou de um tipo).
 * Para cada lote, conta os dias úteis do envio até a última entrega dele; a união desses dias é o tempo
 * de trabalho, e as peças entregues divididas por ele dão as peças por dia.
 * `desde` limita às entregas e aos dias a partir dessa data.
 */
export function medirVelocidade(alocs: Alocacao[], desde?: string): Velocidade {
  const lista = desde ? alocs.filter((a) => a.data >= desde) : alocs;
  const intervalos = new Map<string, { inicio: string; fim: string }>();
  let pecas = 0, somaPrazo = 0;
  for (const a of lista) {
    pecas += a.qtd;
    somaPrazo += a.qtd * diasUteis(a.inicio, a.data).length;
    const k = `${a.corte_id}|${a.oficina_id}`;
    const i = intervalos.get(k);
    if (!i) intervalos.set(k, { inicio: a.inicio, fim: a.data });
    else if (a.data > i.fim) i.fim = a.data;
  }
  const dias = new Set<string>();
  for (const { inicio, fim } of intervalos.values()) {
    const uteis = diasUteis(inicio, fim);
    // entregue no mesmo dia (ou só no fim de semana): conta como um dia de trabalho
    for (const d of uteis.length ? uteis : [fim]) if (!desde || d >= desde) dias.add(d);
  }
  return {
    pecas, dias: dias.size, porDia: dias.size ? pecas / dias.size : null,
    prazoMedio: pecas ? somaPrazo / pecas : null, lotes: intervalos.size,
  };
}

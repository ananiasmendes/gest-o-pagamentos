'use client';

import { useMemo } from 'react';
import { useData } from '@/lib/data';
import {
  calcularEtiquetas, calcularMateriais, calcularOrdemProducao, kgPorFolhaDoRisco, type LinhaMaterial,
} from '@/lib/cortes/calc';
import {
  pdfOrdemProducao, pdfPedidoEtiquetas, pdfRomaneio,
  type BlocoOrdem, type BlocoRomaneio, type Cabecalho,
} from '@/lib/cortes/pdf';
import { dataBR, dec, num } from '@/lib/format';
import { useCorte } from './comum';

/** Estado de um item marcável do corte (material, etiqueta). */
export type EstadoItem = { incluido: boolean | null; feito: boolean; quantidade: number | null };

/** Os três documentos de um corte. */
export type TipoDoc = 'pedido' | 'romaneio' | 'ordem';
export const TIPOS_DOC: TipoDoc[] = ['pedido', 'romaneio', 'ordem'];

/** Endereço da versão para impressão de um documento (oficina: só a parte dela). */
export const linkImpressao = (corteId: string, doc: TipoDoc, oficina?: string | null) =>
  `/cortes/${corteId}/imprimir?doc=${doc}${oficina !== undefined ? `&oficina=${oficina ?? 'sem'}` : ''}`;

/** Troca a quantidade calculada pela editada à mão, onde houver. */
export function aplicarEdicoes(linhas: LinhaMaterial[], item: (k: string) => EstadoItem): LinhaMaterial[] {
  return linhas.map((l) => {
    const compra = new Map(l.compra);
    const editado = new Map<string, number>();
    for (const [cor, q] of l.compra) {
      const e = item(`mat:${l.insumo.id}:${cor}`).quantidade;
      if (e !== null && e !== undefined && Math.abs(e - q) > 1e-9) { compra.set(cor, e); editado.set(cor, q); }
    }
    if (!editado.size) return l;
    return { ...l, compra, editado, compraTotal: Array.from(compra.values()).reduce((s, v) => s + v, 0) };
  });
}

/**
 * Tudo o que os documentos de um corte precisam (pedido de material e etiquetas, romaneio, ordem de produção),
 * calculado num lugar só para a tela do corte, a versão para impressão e os PDFs mostrarem o mesmo.
 * `locais` sobrepõe itens que a tela acabou de mudar e o banco ainda não devolveu.
 */
export function useDocumentos(id: string | null, locais?: Map<string, EstadoItem>) {
  const { modelos, cores, insumos, ficha, corteItens, nomeOficina } = useData();
  const det = useCorte(id);

  const base = useMemo(() => {
    if (!det) return null;
    const { corte, cms, ccs, pecas } = det;
    return {
      materiais: calcularMateriais(corte, cms, ccs, ficha, insumos, pecas),
      etiquetas: calcularEtiquetas(cms, pecas),
      ordem: calcularOrdemProducao(corte, cms, ccs, ficha, insumos, pecas),
      oficinasDoCorte: Array.from(new Set(cms.map((m) => m.oficina_id))),
    };
  }, [det, ficha, insumos]);

  if (!det || !base) return null;
  const { corte, cms, ccs, pecas } = det;

  const item = (k: string): EstadoItem => {
    if (locais?.has(k)) return locais.get(k)!;
    const i = corteItens.find((x) => x.corte_id === corte.id && x.chave === k);
    return { incluido: i?.incluido ?? null, feito: i?.feito ?? false, quantidade: i?.quantidade ?? null };
  };
  const incluido = (l: LinhaMaterial) => item(`mat:${l.insumo.id}`).incluido ?? l.insumo.no_pedido;
  const materiais = aplicarEdicoes(base.materiais, item);
  const materiaisPedido = materiais.filter(incluido);

  const nomeCor = (cid: string) => cores.find((c) => c.id === cid)?.nome ?? '—';
  const nomeMod = (mid: string) => modelos.find((m) => m.id === mid)?.nome ?? '—';
  const nomeOf = (of: string | null) => (of ? nomeOficina(of) : 'Sem oficina definida');
  const coresDoc = ccs.map((c) => ({ id: c.cor_id, nome: nomeCor(c.cor_id) }));
  const kgFolha = kgPorFolhaDoRisco(corte);

  const cab = (titulo: string): Cabecalho => ({
    titulo, corte: `${corte.nome}  ·  ${dataBR(corte.data)}`,
    detalhes: [`${num(pecas.total)} peças em ${num(pecas.totalFolhas)} folhas · ${cms.length} modelos · ${ccs.length} cores`
      + (corte.tecido ? ` · Tecido ${corte.tecido}` : '')],
  });
  const linhaRisco = base.materiais.find((x) => x.peloRisco);
  const notaTecido = linhaRisco && kgFolha
    ? `${linhaRisco.insumo.nome} calculado pelo risco: ${dec(kgFolha)} kg por folha (${dec(corte.comprimento_m!)} m x ${dec(corte.largura_m!)} m x ${dec(corte.gramatura_kg_m2!)} kg/m²).`
    : undefined;

  const tags = base.etiquetas.tags.map((t) => ({ ...t, modelo: nomeMod(t.modelo_id) }));

  function blocoRomaneio(of: string | null): BlocoRomaneio {
    return {
      oficina: nomeOf(of),
      total: pecas.porOficina.get(of) ?? 0,
      modelos: cms.filter((m) => m.oficina_id === of).map((m) => ({
        nome: nomeMod(m.modelo_id), porCorTam: pecas.mct.get(m.modelo_id) ?? new Map(), total: pecas.porModelo.get(m.modelo_id)?.total ?? 0,
      })),
      aviamentos: calcularMateriais(corte, cms, ccs, ficha, insumos, pecas, of).filter((l) => l.insumo.id !== corte.tecido_insumo_id),
    };
  }
  const blocosOrdem = (ofs?: (string | null)[]): BlocoOrdem[] => base.ordem
    .filter((o) => !ofs || ofs.includes(o.oficina_id))
    .map((o) => ({
      modelo: nomeMod(o.modelo_id), oficina: o.oficina_id ? nomeOficina(o.oficina_id) : 'sem oficina', total: o.total,
      porTam: o.porTam, porCorTam: pecas.mct.get(o.modelo_id) ?? new Map(), materiais: o.materiais, semFicha: o.semFicha,
    }));

  /** Título do documento, como aparece no topo e no nome do arquivo. */
  function titulo(doc: TipoDoc, ofs?: (string | null)[]) {
    const um = ofs?.length === 1 ? ofs[0] : undefined;
    if (doc === 'pedido') return 'Pedido de material e etiquetas';
    if (doc === 'romaneio') return um !== undefined ? `Romaneio: ${nomeOf(um)}` : 'Romaneio';
    return um !== undefined ? `Ordem de produção: ${um ? nomeOficina(um) : 'sem oficina'}` : 'Ordem de produção';
  }
  const nomeArquivo = (doc: TipoDoc, ofs?: (string | null)[]) =>
    `${titulo(doc, ofs)} ${corte.nome}`.normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^\w\- ]+/g, ' ').trim().replace(/\s+/g, '-').toLowerCase() + '.pdf';

  /** Gera o PDF de um documento (jsPDF), com as quantidades editadas e as marcações. */
  function gerarPdf(doc: TipoDoc, ofs?: (string | null)[]) {
    if (doc === 'pedido') {
      return pdfPedidoEtiquetas({
        cab: cab('Pedido de material'), cores: coresDoc, linhas: materiaisPedido, notaTecido,
        tamanhos: pecas.tamanhos, composicao: base!.etiquetas.composicao, tags, feito: (k) => item(k).feito,
      });
    }
    if (doc === 'romaneio') {
      const lista = ofs ?? base!.oficinasDoCorte;
      return pdfRomaneio({ cab: cab('Romaneio'), cores: coresDoc, tamanhos: pecas.tamanhos, blocos: lista.map(blocoRomaneio) });
    }
    return pdfOrdemProducao({ cab: cab(titulo('ordem', ofs)), cores: coresDoc, tamanhos: pecas.tamanhos, blocos: blocosOrdem(ofs) });
  }

  return {
    det, corte, cms, ccs, pecas, ...base, materiais, materiaisPedido, item, incluido,
    nomeCor, nomeMod, nomeOf, coresDoc, kgFolha, cab, notaTecido, tags,
    blocoRomaneio, blocosOrdem, titulo, nomeArquivo, gerarPdf,
  };
}

export type Documentos = NonNullable<ReturnType<typeof useDocumentos>>;

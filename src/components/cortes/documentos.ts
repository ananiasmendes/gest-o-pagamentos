'use client';

import { useMemo } from 'react';
import { useData } from '@/lib/data';
import {
  calcularEtiquetas, calcularMateriais, calcularMateriaisLote, calcularOrdemProducao, calcularPecas, kgPorFolhaDoRisco,
  lotesDoCorte, nomeLote, type ItemOrdem, type LinhaMaterial, type Lote,
} from '@/lib/cortes/calc';
import {
  pdfOrdemProducao, pdfPedidoEtiquetas, pdfRomaneio,
  type BlocoOrdem, type BlocoRomaneio, type Cabecalho, type TotalOrdem,
} from '@/lib/cortes/pdf';
import { dataBR, dec, num } from '@/lib/format';
import { useCorte } from './comum';

/** Estado de um item marcável do corte (material, etiqueta). */
export type EstadoItem = { incluido: boolean | null; feito: boolean; quantidade: number | null };

/** Os três documentos de um corte. */
export type TipoDoc = 'pedido' | 'romaneio' | 'ordem';
export const TIPOS_DOC: TipoDoc[] = ['pedido', 'romaneio', 'ordem'];

/** Lote escolhido: undefined = corte inteiro; o id da oficina (ou null, para os modelos sem oficina) = só aquele lote. */
export type LoteEscolhido = string | null | undefined;
export const loteParaParam = (l: string | null) => l ?? 'sem';
export const loteDoParam = (p: string | null): LoteEscolhido => (p === null ? undefined : p === 'sem' ? null : p);

/** Endereço da versão para impressão de um documento (lote: só a parte daquela oficina, como um corte à parte). */
export const linkImpressao = (corteId: string, doc: TipoDoc, lote?: LoteEscolhido) =>
  `/cortes/${corteId}/imprimir?doc=${doc}${lote !== undefined ? `&lote=${loteParaParam(lote)}` : ''}`;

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

/** Soma o material de vários modelos da ordem de produção, por insumo e cor. */
export function somarOrdem(itens: ItemOrdem[]): TotalOrdem[] {
  const m = new Map<string, TotalOrdem>();
  for (const it of itens) {
    const t = m.get(it.insumo.id) ?? m.set(it.insumo.id, { insumo: it.insumo, porCor: new Map(), total: 0, peloRisco: it.peloRisco }).get(it.insumo.id)!;
    for (const [c, v] of it.porCor) t.porCor.set(c, (t.porCor.get(c) ?? 0) + v);
    t.total += it.total;
  }
  return Array.from(m.values()).sort((a, b) => Number(b.peloRisco) - Number(a.peloRisco) || a.insumo.nome.localeCompare(b.insumo.nome, 'pt-BR'));
}

/**
 * Tudo o que os documentos de um corte precisam (pedido de material e etiquetas, romaneio, ordem de produção),
 * calculado num lugar só para a tela do corte, a versão para impressão e os PDFs mostrarem o mesmo.
 * `locais` sobrepõe itens que a tela acabou de mudar e o banco ainda não devolveu (pela chave gravada).
 * `lote` restringe tudo à parte de uma oficina, que sai como um corte à parte ("Corte 012 · Lote 1").
 */
export function useDocumentos(id: string | null, locais?: Map<string, EstadoItem>, lote?: LoteEscolhido) {
  const { modelos, cores, insumos, ficha, corteItens, nomeOficina } = useData();
  const det = useCorte(id);

  const base = useMemo(() => {
    if (!det) return null;
    const { corte, cms, ccs, pecas } = det;
    const ordem = calcularOrdemProducao(corte, cms, ccs, ficha, insumos, pecas);
    const lotes = lotesDoCorte(cms);
    const doLote = lote !== undefined && lotes.some((l) => l.oficina_id === lote);
    if (!doLote) {
      return {
        cmsDoc: cms, pecasDoc: pecas, lotes, loteAtual: null as Lote | null, ordem,
        materiais: calcularMateriais(corte, cms, ccs, ficha, insumos, pecas),
        etiquetas: calcularEtiquetas(cms, pecas),
        oficinasDoCorte: lotes.map((l) => l.oficina_id),
      };
    }
    const cmsDoc = cms.filter((m) => m.oficina_id === lote);
    const pecasDoc = calcularPecas(cmsDoc, ccs);
    return {
      cmsDoc, pecasDoc, lotes, loteAtual: lotes.find((l) => l.oficina_id === lote)!,
      ordem: ordem.filter((o) => o.oficina_id === lote),
      materiais: calcularMateriaisLote(corte, cms, ccs, ficha, insumos, pecas, lote, ordem),
      etiquetas: calcularEtiquetas(cmsDoc, pecasDoc),
      oficinasDoCorte: [lote],
    };
  }, [det, ficha, insumos, lote]);

  if (!det || !base) return null;
  const { corte, ccs } = det;
  const { cmsDoc: cms, pecasDoc: pecas, loteAtual } = base;
  const emLote = loteAtual !== null;

  /** Chave gravada em corte_itens: as marcações e quantidades de um lote são só dele. */
  const chave = (k: string) => (emLote ? `lote:${loteParaParam(loteAtual.oficina_id)}:${k}` : k);
  const doBanco = (kk: string): EstadoItem => {
    if (locais?.has(kk)) return locais.get(kk)!;
    const i = corteItens.find((x) => x.corte_id === corte.id && x.chave === kk);
    return { incluido: i?.incluido ?? null, feito: i?.feito ?? false, quantidade: i?.quantidade ?? null };
  };
  const item = (k: string): EstadoItem => {
    const e = doBanco(chave(k));
    // no lote, o que entra no pedido segue o corte inteiro até ser mudado no lote
    if (emLote && e.incluido === null && /^mat:[^:]+$/.test(k)) return { ...e, incluido: doBanco(k).incluido };
    return e;
  };
  const incluido = (l: LinhaMaterial) => item(`mat:${l.insumo.id}`).incluido ?? l.insumo.no_pedido;
  const materiais = aplicarEdicoes(base.materiais, item);
  const materiaisPedido = materiais.filter(incluido);

  const nomeCor = (cid: string) => cores.find((c) => c.id === cid)?.nome ?? '—';
  const nomeMod = (mid: string) => modelos.find((m) => m.id === mid)?.nome ?? '—';
  const nomeOf = (of: string | null) => (of ? nomeOficina(of) : 'Sem oficina definida');
  const coresDoc = ccs.map((c) => ({ id: c.cor_id, nome: nomeCor(c.cor_id) }));
  const kgFolha = kgPorFolhaDoRisco(corte);
  const loteDe = (of: string | null) => base.lotes.find((l) => l.oficina_id === of) ?? null;
  /** "Corte 012 · Lote 1" (ou só o nome do corte, quando ele não é dividido) */
  const nomeDoLote = (of: string | null) => nomeLote(corte.nome, loteDe(of));
  /** Nome do que está sendo mostrado: o corte ou o lote escolhido. */
  const nomeDoc = emLote ? nomeDoLote(loteAtual.oficina_id) : corte.nome;

  const cab = (titulo: string, nome = nomeDoc): Cabecalho => ({
    titulo, corte: `${nome}  ·  ${dataBR(corte.data)}`,
    detalhes: [(emLote ? `Oficina: ${nomeOf(loteAtual.oficina_id)} · ` : '')
      + `${num(pecas.total)} peças em ${num(pecas.totalFolhas)} folhas · ${cms.length} ${cms.length === 1 ? 'modelo' : 'modelos'} · ${ccs.length} cores`
      + (corte.tecido ? ` · Tecido ${corte.tecido}` : '')],
  });
  const linhaRisco = base.materiais.find((x) => x.peloRisco);
  const notaTecido = linhaRisco && kgFolha
    ? emLote
      ? `${linhaRisco.insumo.nome} pelo risco: a parte deste lote no tecido do corte (${dec(kgFolha)} kg por folha no corte inteiro), dividida pelo consumo de cada modelo.`
      : `${linhaRisco.insumo.nome} calculado pelo risco: ${dec(kgFolha)} kg por folha (${dec(corte.comprimento_m!)} m x ${dec(corte.largura_m!)} m x ${dec(corte.gramatura_kg_m2!)} kg/m²).`
    : undefined;

  const tags = base.etiquetas.tags.map((t) => ({ ...t, modelo: nomeMod(t.modelo_id) }));

  function blocoRomaneio(of: string | null): BlocoRomaneio {
    const cmsOf = det!.cms.filter((m) => m.oficina_id === of);
    return {
      oficina: nomeOf(of),
      corte: `${nomeDoLote(of)}  ·  ${dataBR(corte.data)}`,
      detalhes: [`${num(det!.pecas.porOficina.get(of) ?? 0)} peças em ${num(pecas.totalFolhas)} folhas · ${cmsOf.length} ${cmsOf.length === 1 ? 'modelo' : 'modelos'} · ${ccs.length} cores`
        + (corte.tecido ? ` · Tecido ${corte.tecido}` : '')],
      total: det!.pecas.porOficina.get(of) ?? 0,
      modelos: cmsOf.map((m) => ({
        nome: nomeMod(m.modelo_id), porCorTam: det!.pecas.mct.get(m.modelo_id) ?? new Map(), total: det!.pecas.porModelo.get(m.modelo_id)?.total ?? 0,
      })),
      aviamentos: calcularMateriais(corte, det!.cms, ccs, ficha, insumos, det!.pecas, of).filter((l) => l.insumo.id !== corte.tecido_insumo_id),
    };
  }
  const rotuloOficina = (of: string | null) => {
    const l = loteDe(of);
    return (l?.numero ? `Lote ${l.numero} · ` : '') + (of ? nomeOficina(of) : 'sem oficina');
  };
  const blocosOrdem = (): BlocoOrdem[] => base.ordem.map((o) => ({
    modelo: nomeMod(o.modelo_id), oficina: rotuloOficina(o.oficina_id), total: o.total,
    porTam: o.porTam, porCorTam: pecas.mct.get(o.modelo_id) ?? new Map(), materiais: o.materiais, semFicha: o.semFicha,
  }));
  /** Material somado de cada lote da ordem (o que vai para cada oficina), por cor. */
  const totaisOrdem = () => base.oficinasDoCorte.map((of) => ({
    titulo: `Material total: ${rotuloOficina(of)}`,
    itens: somarOrdem(base.ordem.filter((o) => o.oficina_id === of).flatMap((o) => o.materiais)),
  })).filter((t) => t.itens.length);

  /** Título do documento, como aparece no topo e no nome do arquivo. */
  function titulo(doc: TipoDoc) {
    const of = emLote ? nomeOf(loteAtual.oficina_id) : null;
    if (doc === 'pedido') return 'Pedido de material e etiquetas';
    if (doc === 'romaneio') return of ? `Romaneio: ${of}` : 'Romaneio';
    return of ? `Ordem de produção: ${of}` : 'Ordem de produção';
  }
  const nomeArquivo = (doc: TipoDoc) =>
    `${titulo(doc)} ${nomeDoc}`.normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^\w\- ]+/g, ' ').trim().replace(/\s+/g, '-').toLowerCase() + '.pdf';

  /** Gera o PDF de um documento (jsPDF), com as quantidades editadas e as marcações. */
  function gerarPdf(doc: TipoDoc) {
    if (doc === 'pedido') {
      return pdfPedidoEtiquetas({
        cab: cab('Pedido de material'), cores: coresDoc, linhas: materiaisPedido, notaTecido,
        tamanhos: pecas.tamanhos, composicao: base!.etiquetas.composicao, tags, feito: (k) => item(k).feito,
      });
    }
    if (doc === 'romaneio') {
      return pdfRomaneio({ cab: cab('Romaneio'), cores: coresDoc, tamanhos: pecas.tamanhos, blocos: base!.oficinasDoCorte.map(blocoRomaneio) });
    }
    return pdfOrdemProducao({ cab: cab(titulo('ordem')), cores: coresDoc, tamanhos: pecas.tamanhos, blocos: blocosOrdem(), totais: totaisOrdem() });
  }

  return {
    det, corte, cms, ccs, pecas, ...base, materiais, materiaisPedido, item, chave, incluido, emLote,
    nomeCor, nomeMod, nomeOf, nomeDoLote, nomeDoc, rotuloOficina, coresDoc, kgFolha, cab, notaTecido, tags,
    blocoRomaneio, blocosOrdem, totaisOrdem, titulo, nomeArquivo, gerarPdf,
  };
}

export type Documentos = NonNullable<ReturnType<typeof useDocumentos>>;

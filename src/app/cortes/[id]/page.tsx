'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { Check, Pencil, Printer, RotateCcw, Trash2 } from 'lucide-react';
import { useData, corOficina, TABELAS_DO_CORTE } from '@/lib/data';
import { supabase, mensagemErro } from '@/lib/supabase';
import {
  calcularRetornos, dataReferencia, textoCompra, textoConsumo, COMPOSICAO_POR_FOLHA, TAGS_POR_FOLHA, type LinhaMaterial,
} from '@/lib/cortes/calc';
import { porPeca } from '@/lib/cortes/pdf';
import { linkImpressao, loteDoParam, loteParaParam, useDocumentos, type EstadoItem, type LoteEscolhido, type TipoDoc } from '@/components/cortes/documentos';
import { dataBR, dec, hoje, num, parseNumero, pct } from '@/lib/format';
import { STATUS_CORTE, type StatusCorte } from '@/lib/types';
import { Botao, Cabecalho, Campo, Carregando, Modal, Painel, Pilulas, Selecao, Texto, Vazio, classeBotao, cx, useAviso } from '@/components/ui';
import { ChipStatus, sincronizarPagamentoCorte } from '@/components/cortes/comum';

type Aba = 'resumo' | 'ordem' | 'material' | 'romaneio' | 'retorno';
const PROXIMO: Partial<Record<StatusCorte, { status: StatusCorte; rotulo: string }>> = {
  planejado: { status: 'cortado', rotulo: 'Marcar como cortado' },
  cortado: { status: 'enviado', rotulo: 'Marcar como enviado' },
  enviado: { status: 'concluido', rotulo: 'Concluir corte' },
};

/** Botão marcável (item comprado, etiqueta impressa). */
function Marcavel({ feito, onClick, children, desativado }: { feito: boolean; onClick: () => void; children: React.ReactNode; desativado?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={desativado} aria-pressed={feito}
      className={cx('inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[13px] font-semibold transition-colors disabled:opacity-40',
        feito ? 'border-agua bg-agua-claro text-agua' : 'border-borda bg-tecido text-tinta hover:border-linha/60')}>
      <span className={cx('flex h-4 w-4 items-center justify-center rounded border', feito ? 'border-agua bg-agua text-white' : 'border-linha/60')}>
        {feito && <Check size={12} strokeWidth={3} />}
      </span>
      <span className="num">{children}</span>
    </button>
  );
}

/** Campo de quantidade de compra: grava ao sair; vazio volta ao calculado. */
function CampoQuantidade({ rotulo, unidade, valor, calculada, onSalvar }: {
  rotulo: string; unidade: string; valor: number; calculada: number; onSalvar: (v: number | null) => void;
}) {
  const fmt = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 3, useGrouping: false });
  const editado = Math.abs(valor - calculada) > 1e-9;
  const [texto, setTexto] = useState(fmt(valor));
  useEffect(() => { setTexto(fmt(valor)); }, [valor]);
  const sair = () => {
    if (!texto.trim()) { onSalvar(null); setTexto(fmt(calculada)); return; }
    const n = parseNumero(texto);
    if (n === null || n < 0) { setTexto(fmt(valor)); return; }
    onSalvar(n);
  };
  return (
    <label className="block">
      <span className="mb-1 block truncate text-[12px] font-semibold text-linha">{rotulo}</span>
      <span className="flex items-center gap-1">
        <input inputMode="decimal" value={texto} onChange={(e) => setTexto(e.target.value)} onBlur={sair}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
          className={cx('num h-10 w-full min-w-0 rounded-lg border bg-tecido px-2 text-right text-[15px] font-semibold focus:border-indigo focus:outline-none focus:ring-2 focus:ring-indigo/15',
            editado ? 'border-caramelo bg-ambar-claro' : 'border-borda')} />
        <span className="shrink-0 text-[12px] text-linha">{unidade}</span>
      </span>
      <span className="mt-0.5 flex items-center justify-between text-[11px] text-linha">
        <span className="num">calculado {fmt(calculada)}</span>
        {editado && (
          <button type="button" onClick={() => { onSalvar(null); setTexto(fmt(calculada)); }} className="flex items-center gap-0.5 font-semibold text-indigo underline">
            <RotateCcw size={11} />voltar
          </button>
        )}
      </span>
    </label>
  );
}

/** Material × cor de um modelo (ou do lote), com o consumo por peça e o total. */
function MaterialPorCor({ linhas, cores }: {
  linhas: { insumo: LinhaMaterial['insumo']; porPeca?: number; porCor: Map<string, number>; total: number; peloRisco: boolean }[];
  cores: { id: string; nome: string }[];
}) {
  const usadas = cores.filter((c) => linhas.some((l) => (l.porCor.get(c.id) ?? 0) > 0));
  const comPorPeca = linhas.some((l) => l.porPeca !== undefined);
  return (
    <div className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
      <table className="w-full min-w-[420px] text-[14px]">
        <thead><tr className="text-left text-[12px] text-linha">
          <th className="pb-1.5 font-semibold">Material</th>
          {comPorPeca && <th className="pb-1.5 text-right font-semibold">Por peça</th>}
          {usadas.map((c) => <th key={c.id} className="pb-1.5 pl-2 text-right font-semibold">{c.nome}</th>)}
          <th className="pb-1.5 pl-2 text-right font-semibold">Total</th>
        </tr></thead>
        <tbody className="num divide-y divide-borda">
          {linhas.map((m) => (
            <tr key={m.insumo.id}>
              <td className="py-1.5 pr-2">{m.insumo.nome}{m.peloRisco && <span className="ml-1.5 text-[11px] font-semibold text-caramelo">pelo risco</span>}</td>
              {comPorPeca && <td className="whitespace-nowrap py-1.5 text-right text-linha">{m.porPeca !== undefined ? porPeca(m.porPeca, m.insumo.unidade_consumo) : ''}</td>}
              {usadas.map((c) => (
                <td key={c.id} className="whitespace-nowrap py-1.5 pl-2 text-right">{m.porCor.get(c.id) ? textoConsumo(m.porCor.get(c.id)!, m.insumo) : ''}</td>
              ))}
              <td className="whitespace-nowrap py-1.5 pl-2 text-right font-semibold">{textoConsumo(m.total, m.insumo)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function CortePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const ctx = useData();
  const { oficinas, modelos, cortes, corteModelos, corteCores, corteLotes, entradas, carregando, recarregar, nomeOficina } = ctx;
  const avisar = useAviso();
  const [aba, setAba] = useState<Aba>('resumo');
  const [locais, setLocais] = useState<Map<string, EstadoItem>>(new Map());
  const [modalStatus, setModalStatus] = useState<{ status: StatusCorte; data_cortado: string; data_enviado: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [editando, setEditando] = useState(false);
  // lote escolhido: undefined = corte inteiro; id da oficina = só a parte dela (como um corte à parte)
  const [lote, setLote] = useState<LoteEscolhido>(undefined);
  const docs = useDocumentos(id, locais, lote);

  const retorno = useMemo(
    () => (docs ? calcularRetornos(cortes, corteModelos, corteCores, entradas, corteLotes).porCorte.get(docs.corte.id) ?? null : null),
    [docs?.corte.id, cortes, corteModelos, corteCores, entradas, corteLotes], // eslint-disable-line react-hooks/exhaustive-deps
  );

  if (carregando) return <Carregando />;
  if (!docs) return <Vazio titulo="Corte não encontrado"><Link href="/cortes" className="font-semibold text-framboesa underline">Voltar para os cortes</Link></Vazio>;

  const { corte, cms, ccs, pecas, item, incluido, nomeCor, nomeMod, kgFolha, notaTecido, materiaisPedido } = docs;
  const calc = { ...docs, retorno, semFicha: cms.filter((m) => !ctx.ficha.some((f) => f.modelo_id === m.modelo_id)) };

  // ---------- itens marcáveis e quantidades editadas
  async function gravarItem(k: string, novo: EstadoItem) {
    const antes = item(k);
    const kk = docs!.chave(k); // no lote, a marcação é só do lote
    setLocais((m) => new Map(m).set(kk, novo));
    const linha: Record<string, unknown> = { corte_id: corte.id, chave: kk, incluido: novo.incluido, feito: novo.feito };
    if (novo.quantidade !== null || antes.quantidade !== null) linha.quantidade = novo.quantidade;
    const { error } = await supabase.from('corte_itens').upsert(linha);
    if (error) {
      setLocais((m) => new Map(m).set(kk, antes));
      avisar(/quantidade/.test(error.message ?? '')
        ? 'Para editar quantidades, rode antes o arquivo supabase/quantidade_editada.sql no Supabase.'
        : mensagemErro(error), 'erro');
      return;
    }
    // atualiza os dados compartilhados, para a versão de impressão e o PDF já saírem com a mudança
    recarregar(['corte_itens']);
  }
  const alternarFeito = (k: string) => { const a = item(k); gravarItem(k, { ...a, feito: !a.feito }); };
  const alternarIncluido = (l: LinhaMaterial) => { const k = `mat:${l.insumo.id}`; gravarItem(k, { ...item(k), incluido: !incluido(l) }); };
  /** Grava a quantidade de compra editada; vazio ou igual à calculada volta ao cálculo. */
  function editarQuantidade(l: LinhaMaterial, cor: string, v: number | null) {
    const k = `mat:${l.insumo.id}:${cor}`;
    const calculada = l.editado?.get(cor) ?? l.compra.get(cor) ?? 0;
    const q = v === null || Math.abs(v - calculada) < 1e-9 ? null : v;
    if (q === item(k).quantidade) return;
    gravarItem(k, { ...item(k), quantidade: q });
  }
  const editadas = materiaisPedido.reduce((s, l) => s + (l.editado?.size ?? 0), 0);

  const chavesCompra = materiaisPedido.flatMap((l) => Array.from(l.compra.keys()).map((c) => `mat:${l.insumo.id}:${c}`));
  const comprados = chavesCompra.filter((k) => item(k).feito).length;
  const chavesEtiqueta = [
    ...calc.etiquetas.tags.flatMap((t) => Object.keys(t.porTam).map((tam) => `tag:${t.modelo_id}:${tam}`)),
    ...calc.etiquetas.composicao.filter((c) => c.qtd).map((c) => `comp:${c.tamanho}`),
  ];
  const impressas = chavesEtiqueta.filter((k) => item(k).feito).length;

  /** Abre a versão para impressão do documento (o PDF só é gerado se baixar de lá); sem lote, o que está escolhido. */
  const abrirDoc = (doc: TipoDoc, oficina?: string | null) => router.push(linkImpressao(corte.id, doc, oficina !== undefined ? oficina : lote));

  // ---------- lotes: data de envio de cada oficina
  const lotesReais = docs.lotes.filter((l) => l.oficina_id);
  const envioLote = (of: string) => corteLotes.find((l) => l.corte_id === corte.id && l.oficina_id === of)?.data_enviado ?? null;
  async function salvarEnvioLote(of: string, data: string) {
    const r = data
      ? await supabase.from('corte_lotes').upsert({ corte_id: corte.id, oficina_id: of, data_enviado: data })
      : await supabase.from('corte_lotes').delete().eq('corte_id', corte.id).eq('oficina_id', of);
    if (r.error) {
      avisar(/corte_lotes/.test(r.error.message ?? '') ? 'Para guardar a data de cada lote, rode antes o arquivo supabase/lotes.sql no Supabase.' : mensagemErro(r.error), 'erro');
      return;
    }
    await recarregar(['corte_lotes']);
    avisar(data ? `Envio do lote em ${dataBR(data)}.` : 'O lote volta a usar a data do corte.');
  }

  // ---------- status e exclusão
  const abrirStatus = (status: StatusCorte) => setModalStatus({
    status, data_cortado: corte.data_cortado ?? hoje(), data_enviado: corte.data_enviado ?? hoje(),
  });
  async function salvarStatus() {
    if (!modalStatus) return;
    setOcupado(true);
    const s = modalStatus.status;
    const upd = {
      status: s,
      data_cortado: s === 'planejado' ? null : modalStatus.data_cortado,
      data_enviado: s === 'enviado' || s === 'concluido' ? modalStatus.data_enviado : null,
    };
    const anterior = { status: corte.status, data_cortado: corte.data_cortado, data_enviado: corte.data_enviado };
    try {
      const { error } = await supabase.from('cortes').update(upd).eq('id', corte.id);
      if (error) throw error;
      try {
        await sincronizarPagamentoCorte({ ...corte, ...upd }, cms, pecas, modelos);
      } catch (e) {
        await supabase.from('cortes').update(anterior).eq('id', corte.id);
        throw new Error(`${mensagemErro(e)}. Cadastre o preço de corte em Preços e tente de novo.`);
      }
      avisar(corte.cortador_id && s !== 'planejado' && corte.status === 'planejado'
        ? `Corte marcado como cortado e pagamento lançado para ${nomeOficina(corte.cortador_id)}.` : 'Status atualizado.');
      setModalStatus(null);
    } catch (e) { avisar(mensagemErro(e), 'erro'); }
    finally { setOcupado(false); recarregar([...TABELAS_DO_CORTE, 'entradas']); }
  }
  async function excluir() {
    const temPag = entradas.some((e) => e.corte_id === corte.id);
    if (!confirm(`Excluir ${corte.nome}?${temPag ? ' O pagamento de corte lançado por ele também será apagado.' : ''}`)) return;
    const r1 = await supabase.from('entradas').delete().eq('corte_id', corte.id);
    if (r1.error) { avisar(mensagemErro(r1.error), 'erro'); return; }
    const r2 = await supabase.from('cortes').delete().eq('id', corte.id);
    if (r2.error) { avisar(mensagemErro(r2.error), 'erro'); return; }
    avisar('Corte excluído.');
    await recarregar([...TABELAS_DO_CORTE, 'entradas']);
    router.push('/cortes');
  }

  const prox = PROXIMO[corte.status];
  // retorno do que está na tela (o corte inteiro ou só o lote)
  const retornoVisto = calc.retorno ? cms.reduce((acc, m) => {
    for (const [e, r] of Object.values(calc.retorno!.detalhe.get(m.modelo_id) ?? {})) { acc.esperado += e; acc.recebido += r; }
    return acc;
  }, { esperado: 0, recebido: 0 }) : null;
  const pagamentoCorte = entradas.filter((e) => e.corte_id === corte.id);

  return (
    <>
      <Cabecalho
        titulo={docs.nomeDoc}
        sub={<span className="flex flex-wrap items-center gap-2"><ChipStatus status={corte.status} />
          {dataBR(corte.data)}, corte: {nomeOficina(corte.cortador_id)}
          {corte.data_enviado && `, enviado em ${dataBR(corte.data_enviado)}`}</span>}
        acoes={<>
          {prox && <Botao variante="destaque" onClick={() => abrirStatus(prox.status)}>{prox.rotulo}</Botao>}
          <Link href={`/cortes/${corte.id}/editar`} className={classeBotao('secundario')}><Pencil size={16} />Editar</Link>
        </>}
      />

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <Pilulas rotulo="Seção" valor={aba} onChange={setAba} opcoes={[
          { valor: 'resumo', rotulo: 'Resumo' }, { valor: 'ordem', rotulo: 'Ordem de produção' }, { valor: 'material', rotulo: 'Material e etiquetas' },
          { valor: 'romaneio', rotulo: 'Romaneio' }, { valor: 'retorno', rotulo: 'Retorno' },
        ]} />
        <button className="text-sm font-semibold text-linha underline" onClick={() => abrirStatus(corte.status)}>Alterar status</button>
      </div>

      {docs.lotes.length > 1 && (
        <div className="mb-5 rounded-xl border border-borda bg-tecido px-4 py-3">
          <p className="mb-2 text-[13px] text-linha">
            Este corte está dividido entre oficinas. Escolha um lote para ver e imprimir só a parte dele, como um corte à parte.
          </p>
          <Pilulas rotulo="Lote" valor={lote === undefined ? 'todos' : loteParaParam(lote)}
            onChange={(v) => { setLote(v === 'todos' ? undefined : loteDoParam(v)); setEditando(false); }}
            opcoes={[{ valor: 'todos', rotulo: 'Corte inteiro' }, ...docs.lotes.map((l) => ({
              valor: loteParaParam(l.oficina_id),
              rotulo: <span><span className="mr-1.5 inline-block h-2.5 w-2.5 rounded-full" style={{ background: corOficina(oficinas, l.oficina_id) }} />{docs.rotuloOficina(l.oficina_id)}</span>,
            }))]} />
        </div>
      )}

      {aba === 'resumo' && (
        <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
          <Painel titulo="Peças por modelo">
            <div className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
              <table className="w-full min-w-[480px] text-[14px]">
                <thead><tr className="text-left text-[12px] text-linha">
                  <th className="pb-2 font-semibold">Modelo</th><th className="pb-2 font-semibold">Oficina</th>
                  {pecas.tamanhos.map((t) => <th key={t} className="pb-2 text-right font-semibold">{t}</th>)}
                  <th className="pb-2 text-right font-semibold">Peças</th>
                </tr></thead>
                <tbody className="num">
                  {cms.map((m) => (
                    <tr key={m.id} className="border-t border-borda">
                      <td className="py-2 font-semibold">{nomeMod(m.modelo_id)}</td>
                      <td className="py-2">
                        <span className="mr-1.5 inline-block h-2.5 w-2.5 rounded-full" style={{ background: corOficina(oficinas, m.oficina_id) }} />
                        {m.oficina_id ? nomeOficina(m.oficina_id) : <span className="text-ambar">sem oficina</span>}
                      </td>
                      {pecas.tamanhos.map((t) => <td key={t} className="py-2 text-right text-linha">{m.grade[t] || ''}</td>)}
                      <td className="py-2 text-right font-semibold">{num(pecas.porModelo.get(m.modelo_id)?.total ?? 0)}</td>
                    </tr>
                  ))}
                  <tr className="border-t-2 border-borda font-semibold">
                    <td className="py-2" colSpan={2}>Total</td>
                    {pecas.tamanhos.map((t) => <td key={t} className="py-2 text-right">{num(pecas.porTam[t] ?? 0)}</td>)}
                    <td className="py-2 text-right">{num(pecas.total)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-xs text-linha">Nas linhas, a grade por folha do risco. No total, as peças do corte.</p>
          </Painel>
          <div className="space-y-4">
            {!docs.emLote && lotesReais.length > 1 && (
              <Painel titulo="Lotes">
                <ul className="divide-y divide-borda text-[14px]">
                  {lotesReais.map((l) => (
                    <li key={l.oficina_id} className="py-2">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-semibold">{docs.nomeDoLote(l.oficina_id)}</span>
                        <span className="num text-linha">{num(docs.det.pecas.porOficina.get(l.oficina_id) ?? 0)} peças</span>
                      </div>
                      <div className="text-[13px] text-linha">{nomeOficina(l.oficina_id)}</div>
                      <label className="mt-1.5 flex items-center gap-2 text-[13px]">
                        <span className="shrink-0 text-linha">Enviado em</span>
                        <input type="date" defaultValue={envioLote(l.oficina_id!) ?? ''} key={envioLote(l.oficina_id!) ?? 'corte'}
                          onBlur={(e) => { if ((e.target.value || null) !== envioLote(l.oficina_id!)) salvarEnvioLote(l.oficina_id!, e.target.value); }}
                          className="num h-9 min-w-0 flex-1 rounded-lg border border-borda bg-tecido px-2 focus:border-indigo focus:outline-none" />
                      </label>
                      {!envioLote(l.oficina_id!) && <div className="text-[12px] text-linha">Sem data própria: usa {dataBR(dataReferencia(corte))}, do corte.</div>}
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-linha">A data de envio de cada lote conta no retorno e na velocidade da oficina.</p>
              </Painel>
            )}
            <Painel titulo="Folhas por cor">
              <ul className="num divide-y divide-borda text-[14px]">
                {ccs.map((c) => (
                  <li key={c.id} className="flex justify-between py-1.5">
                    <span className="font-semibold">{nomeCor(c.cor_id)}</span>
                    <span>{c.folhas} folhas · {num(pecas.porCor.get(c.cor_id) ?? 0)} peças</span>
                  </li>
                ))}
                <li className="flex justify-between py-1.5 font-semibold"><span>Total</span><span>{num(pecas.totalFolhas)} folhas</span></li>
              </ul>
            </Painel>
            {(corte.comprimento_m || corte.tecido) && (
              <Painel titulo="Risco">
                <dl className="num grid grid-cols-2 gap-y-1 text-[14px]">
                  {corte.tecido && <><dt className="text-linha">Tecido</dt><dd className="text-right font-semibold">{corte.tecido}</dd></>}
                  {corte.comprimento_m && <><dt className="text-linha">Medidas</dt><dd className="text-right">{dec(corte.comprimento_m)} × {dec(corte.largura_m ?? 0)} m</dd></>}
                  {corte.aproveitamento && <><dt className="text-linha">Aproveitamento</dt><dd className="text-right">{dec(corte.aproveitamento)}%</dd></>}
                  {kgFolha && <><dt className="text-linha">Tecido</dt><dd className="text-right">{dec(kgFolha)} kg/folha</dd>
                    <dt className="text-linha">Total</dt><dd className="text-right font-semibold">{dec(Math.round(kgFolha * pecas.totalFolhas * 10) / 10)} kg</dd></>}
                </dl>
              </Painel>
            )}
            {pagamentoCorte.length > 0 && (
              <Painel titulo="Pagamento do corte">
                <ul className="num text-[14px]">
                  {pagamentoCorte.map((e) => (
                    <li key={e.id} className="flex justify-between py-1">
                      <span>{num(e.quantidade)} × {e.tipo.toLowerCase()}</span><span className="font-semibold">R$ {dec(e.valor_total)}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-1 text-xs text-linha">Lançado em Entradas para {nomeOficina(corte.cortador_id)}.</p>
              </Painel>
            )}
            {corte.observacao && <Painel titulo="Observação"><p className="text-[14px]">{corte.observacao}</p></Painel>}
            <Botao variante="perigo" className="w-full" onClick={excluir}><Trash2 size={16} />Excluir corte</Botao>
          </div>
        </div>
      )}

      {aba === 'ordem' && (
        <div className="space-y-4">
          <Painel>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="max-w-xl text-[14px] text-linha">
                Peças e material de cada modelo, pela ficha técnica.
                {calc.ordem.some((o) => o.materiais.some((m) => m.peloRisco)) && ' O tecido calculado pelo risco é dividido entre os modelos na proporção do consumo de cada um.'}
              </p>
              <div className="flex flex-wrap gap-2">
                {calc.oficinasDoCorte.length > 1 && calc.oficinasDoCorte.map((of) => (
                  <Botao key={of ?? 'x'} variante="secundario" className="h-10 px-3 text-sm" onClick={() => abrirDoc('ordem', of)}>
                    <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: corOficina(oficinas, of) }} />{docs.rotuloOficina(of)}
                  </Botao>
                ))}
                <Botao onClick={() => abrirDoc('ordem')}><Printer size={17} />{docs.emLote ? 'Ordem do lote para imprimir' : 'Ordem para imprimir'}</Botao>
              </div>
            </div>
          </Painel>
          <div className="grid gap-4 xl:grid-cols-2">
            {calc.ordem.map((o) => (
              <Painel key={o.modelo_id}
                titulo={<span>{nomeMod(o.modelo_id)} <span className="text-sm font-medium text-linha">
                  <span className="ml-1 mr-1 inline-block h-2.5 w-2.5 rounded-full align-middle" style={{ background: corOficina(oficinas, o.oficina_id) }} />
                  {docs.rotuloOficina(o.oficina_id)}</span></span>}
                acao={<span className="num font-display text-xl font-bold">{num(o.total)} <span className="font-sans text-xs font-medium text-linha">peças</span></span>}>
                <div className="mb-3 flex flex-wrap gap-1.5">
                  {pecas.tamanhos.filter((t) => o.porTam[t]).map((t) => (
                    <span key={t} className="num rounded-lg bg-papel px-2.5 py-1 text-[13px]"><strong>{t}</strong> {num(o.porTam[t])}</span>
                  ))}
                </div>
                {o.semFicha ? (
                  <p className="text-[14px] text-ambar">Sem ficha técnica. <Link href={`/ficha?modelo=${o.modelo_id}`} className="font-semibold underline">Preencher</Link></p>
                ) : (
                  <MaterialPorCor linhas={o.materiais} cores={ccs.map((c) => ({ id: c.cor_id, nome: nomeCor(c.cor_id) }))} />
                )}
              </Painel>
            ))}
          </div>
          {docs.totaisOrdem().map((t) => (
            <Painel key={t.titulo} titulo={t.titulo}>
              <MaterialPorCor linhas={t.itens} cores={ccs.map((c) => ({ id: c.cor_id, nome: nomeCor(c.cor_id) }))} />
            </Painel>
          ))}
        </div>
      )}

      {aba === 'material' && (
        <div className="space-y-4">
          <Painel>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-[14px]">
                <div><strong className="num">{comprados}</strong> de <span className="num">{chavesCompra.length}</span> itens de material comprados</div>
                <div><strong className="num">{impressas}</strong> de <span className="num">{chavesEtiqueta.length}</span> etiquetas impressas</div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Botao variante={editando ? 'primario' : 'secundario'} onClick={() => setEditando((e) => !e)}><Pencil size={16} />{editando ? 'Concluir edição' : 'Editar quantidades'}</Botao>
                <Botao onClick={() => abrirDoc('pedido')}><Printer size={17} />{docs.emLote ? 'Pedido do lote para imprimir' : 'Pedido para imprimir'}</Botao>
              </div>
            </div>
          </Painel>

          {calc.semFicha.length > 0 && (
            <div className="rounded-lg bg-ambar-claro px-4 py-3 text-[14px] text-ambar">
              Sem ficha técnica, estes modelos não entram no material: {calc.semFicha.map((m) => nomeMod(m.modelo_id)).join(', ')}.{' '}
              <Link href="/ficha" className="font-semibold underline">Preencher ficha técnica</Link>
            </div>
          )}

          <Painel titulo={docs.emLote ? `Material para comprar: ${docs.nomeDoc}` : 'Material para comprar'}>
            <p className="mb-3 text-[14px] text-linha">
              {editando
                ? 'Mude a quantidade de cada cor. O que você editar sai assim no pedido; apague o número para voltar ao calculado.'
                : 'Desmarque o que não precisa pedir. Toque em cada quantidade quando comprar.'}
              {!editando && editadas > 0 && <span className="ml-1 font-semibold text-caramelo">{editadas} {editadas === 1 ? 'quantidade editada' : 'quantidades editadas'}.</span>}
            </p>
            {notaTecido && <p className="mb-3 rounded-lg bg-indigo-claro px-3 py-2 text-[13px] text-indigo">{notaTecido}</p>}
            <ul className="divide-y divide-borda">
              {calc.materiais.map((l) => {
                const inc = incluido(l);
                return (
                  <li key={l.insumo.id} className={cx('py-3', !inc && 'opacity-50')}>
                    <div className="flex items-start justify-between gap-3">
                      <label className="flex cursor-pointer items-start gap-3">
                        <input type="checkbox" className="mt-0.5 h-5 w-5 accent-[#2A1614]" checked={inc} onChange={() => alternarIncluido(l)} />
                        <span>
                          <span className="block font-semibold">{l.insumo.nome}{l.peloRisco && <span className="ml-1.5 text-[12px] font-medium text-indigo">pelo risco</span>}</span>
                          <span className="block text-[12px] text-linha">consumo {textoConsumo(l.consumoTotal, l.insumo)}</span>
                        </span>
                      </label>
                      <span className="num shrink-0 text-right font-semibold">{textoCompra(l.compraTotal, l.insumo)}</span>
                    </div>
                    {inc && !editando && (
                      <div className="mt-2 flex flex-wrap gap-1.5 pl-8">
                        {Array.from(l.compra).map(([cor, q]) => (
                          <Marcavel key={cor} feito={item(`mat:${l.insumo.id}:${cor}`).feito} onClick={() => alternarFeito(`mat:${l.insumo.id}:${cor}`)}>
                            {cor === '*' ? 'Todas as cores' : nomeCor(cor)}: {textoCompra(q, l.insumo)}
                            {l.editado?.has(cor) && <span className="ml-1 text-[11px] font-semibold text-caramelo">editado</span>}
                          </Marcavel>
                        ))}
                      </div>
                    )}
                    {inc && editando && (
                      <div className="mt-2 grid grid-cols-2 gap-2 pl-8 sm:grid-cols-3 lg:grid-cols-4">
                        {Array.from(l.compra).map(([cor, q]) => {
                          const calculada = l.editado?.get(cor) ?? q;
                          return (
                            <CampoQuantidade key={cor} rotulo={cor === '*' ? 'Todas as cores' : nomeCor(cor)} unidade={l.insumo.unidade_compra}
                              valor={q} calculada={calculada} onSalvar={(v) => editarQuantidade(l, cor, v)} />
                          );
                        })}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            {!calc.materiais.length && <p className="text-linha">Nenhum material calculado. Preencha a ficha técnica dos modelos.</p>}
          </Painel>

          <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
            <Painel titulo={`Tags (${TAGS_POR_FOLHA} por folha)`}>
              <ul className="divide-y divide-borda">
                {calc.etiquetas.tags.map((t) => (
                  <li key={t.modelo_id} className="py-2.5">
                    <div className="flex justify-between text-[14px]">
                      <span className="font-semibold">{nomeMod(t.modelo_id)}</span>
                      <span className="num text-linha">{num(t.qtd)} tags · {num(t.folhas)} folhas</span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {Object.entries(t.porTam).map(([tam, v]) => (
                        <Marcavel key={tam} feito={item(`tag:${t.modelo_id}:${tam}`).feito} onClick={() => alternarFeito(`tag:${t.modelo_id}:${tam}`)}>
                          {tam}: {num(v.qtd)} ({num(v.folhas)} fl.)
                        </Marcavel>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
              <p className="num mt-2 text-[13px] font-semibold">Total: {num(calc.etiquetas.totais.tags)} tags em {num(calc.etiquetas.totais.folhasTag)} folhas</p>
            </Painel>
            <Painel titulo={`Composição (${COMPOSICAO_POR_FOLHA} por folha)`} className="lg:self-start">
              <div className="flex flex-col gap-1.5">
                {calc.etiquetas.composicao.filter((c) => c.qtd).map((c) => (
                  <Marcavel key={c.tamanho} feito={item(`comp:${c.tamanho}`).feito} onClick={() => alternarFeito(`comp:${c.tamanho}`)}>
                    {c.tamanho}: {num(c.qtd)} etiquetas ({num(c.folhas)} folhas)
                  </Marcavel>
                ))}
              </div>
              <p className="num mt-3 text-[13px] font-semibold">Total: {num(calc.etiquetas.totais.folhasComposicao)} folhas</p>
            </Painel>
          </div>
        </div>
      )}

      {aba === 'romaneio' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <Botao onClick={() => abrirDoc('romaneio')}><Printer size={17} />{docs.emLote ? 'Romaneio do lote' : 'Romaneio de todas as oficinas'}</Botao>
          </div>
          {calc.oficinasDoCorte.map((of) => {
            const b = docs.blocoRomaneio(of);
            return (
              <Painel key={of ?? 'x'} titulo={<span><span className="mr-2 inline-block h-3 w-3 rounded-full align-middle" style={{ background: corOficina(oficinas, of) }} />{docs.rotuloOficina(of)}</span>}
                acao={<Botao variante="secundario" className="h-9 px-3 text-sm" onClick={() => abrirDoc('romaneio', of)}><Printer size={15} />Imprimir</Botao>}>
                <p className="num mb-3 text-[14px] text-linha">{num(b.total)} peças, {b.modelos.length} modelos</p>
                <div className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
                  <table className="w-full min-w-[520px] text-[13px]">
                    <thead><tr className="text-left text-[12px] text-linha">
                      <th className="pb-1.5 font-semibold">Modelo</th><th className="pb-1.5 font-semibold">Tam.</th>
                      {ccs.map((c) => <th key={c.id} className="pb-1.5 text-right font-semibold">{nomeCor(c.cor_id)}</th>)}
                      <th className="pb-1.5 text-right font-semibold">Total</th>
                    </tr></thead>
                    <tbody className="num">
                      {b.modelos.flatMap((m, mi) => pecas.tamanhos.filter((t) => ccs.some((c) => m.porCorTam.get(c.cor_id)?.[t])).map((t, ti) => (
                        <tr key={`${mi}-${t}`} className={cx(ti === 0 && 'border-t border-borda')}>
                          <td className="py-1 font-semibold">{ti === 0 ? m.nome : ''}</td>
                          <td className="py-1">{t}</td>
                          {ccs.map((c) => <td key={c.id} className="py-1 text-right">{m.porCorTam.get(c.cor_id)?.[t] ?? ''}</td>)}
                          <td className="py-1 text-right font-semibold">{num(ccs.reduce((s, c) => s + (m.porCorTam.get(c.cor_id)?.[t] ?? 0), 0))}</td>
                        </tr>
                      )))}
                    </tbody>
                  </table>
                </div>
                {b.aviamentos.length > 0 && (
                  <>
                    <h3 className="mb-1.5 mt-4 text-[15px] font-bold">Aviamentos para enviar</h3>
                    <ul className="grid gap-x-6 text-[13px] sm:grid-cols-2">
                      {b.aviamentos.map((a) => (
                        <li key={a.insumo.id} className="flex justify-between border-t border-borda py-1.5">
                          <span>{a.insumo.nome}</span><span className="num font-semibold">{textoConsumo(a.consumoTotal, a.insumo)}</span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </Painel>
            );
          })}
        </div>
      )}

      {aba === 'retorno' && (
        corte.status === 'planejado' || !calc.retorno || !retornoVisto ? (
          <Vazio titulo="O retorno começa depois do corte">Marque o corte como cortado. As entradas de costura lançadas em Pagamentos vão abatendo daqui.</Vazio>
        ) : (
          <Painel>
            <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <span className="num font-display text-3xl font-extrabold">{num(retornoVisto.esperado - retornoVisto.recebido)}</span>
                <span className="ml-2 text-linha">peças ainda com as oficinas</span>
              </div>
              <span className="num text-[14px] text-linha">
                {num(retornoVisto.recebido)} de {num(retornoVisto.esperado)} voltaram ({pct(retornoVisto.esperado ? retornoVisto.recebido / retornoVisto.esperado : 0)})
                {calc.retorno.ultimaEntrada && `, última entrega ${dataBR(calc.retorno.ultimaEntrada)}`}
              </span>
            </div>
            <div className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
              <table className="w-full min-w-[480px] text-[14px]">
                <thead><tr className="text-left text-[12px] text-linha">
                  <th className="pb-2 font-semibold">Modelo</th><th className="pb-2 font-semibold">Oficina</th>
                  {pecas.tamanhos.map((t) => <th key={t} className="pb-2 text-right font-semibold">{t}</th>)}
                  <th className="pb-2 text-right font-semibold">Falta</th>
                </tr></thead>
                <tbody className="num">
                  {cms.map((m) => {
                    const d = calc.retorno!.detalhe.get(m.modelo_id) ?? {};
                    const falta = Object.values(d).reduce((s, [e, r]) => s + e - r, 0);
                    return (
                      <tr key={m.id} className="border-t border-borda">
                        <td className="py-2 font-semibold">{nomeMod(m.modelo_id)}</td>
                        <td className="py-2">{m.oficina_id ? nomeOficina(m.oficina_id) : '—'}</td>
                        {pecas.tamanhos.map((t) => (
                          <td key={t} className={cx('py-2 text-right', d[t] && d[t][1] >= d[t][0] && 'text-agua')}>
                            {d[t] ? `${num(d[t][1])}/${num(d[t][0])}` : ''}
                          </td>
                        ))}
                        <td className={cx('py-2 text-right font-semibold', falta === 0 && 'text-agua')}>{falta === 0 ? 'ok' : num(falta)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-xs text-linha">
              Recebido/cortado por tamanho. As entradas de costura de cada oficina abatem primeiro o corte mais antigo com peças em aberto daquele modelo e tamanho.
            </p>
          </Painel>
        )
      )}

      <Modal aberto={!!modalStatus} titulo="Status do corte" onFechar={() => setModalStatus(null)}
        rodape={<><div className="flex-1" /><Botao variante="secundario" onClick={() => setModalStatus(null)}>Cancelar</Botao>
          <Botao onClick={salvarStatus} disabled={ocupado}>{ocupado ? 'Salvando…' : 'Salvar'}</Botao></>}>
        {modalStatus && (
          <div className="grid gap-4">
            <Campo rotulo="Status">
              <Selecao value={modalStatus.status} onChange={(e) => setModalStatus({ ...modalStatus, status: e.target.value as StatusCorte })}>
                {STATUS_CORTE.map((s) => <option key={s.valor} value={s.valor}>{s.rotulo}</option>)}
              </Selecao>
            </Campo>
            {modalStatus.status !== 'planejado' && (
              <Campo rotulo="Data do corte"><Texto type="date" value={modalStatus.data_cortado} onChange={(e) => setModalStatus({ ...modalStatus, data_cortado: e.target.value || hoje() })} /></Campo>
            )}
            {(modalStatus.status === 'enviado' || modalStatus.status === 'concluido') && (
              <Campo rotulo="Enviado às oficinas em"><Texto type="date" value={modalStatus.data_enviado} onChange={(e) => setModalStatus({ ...modalStatus, data_enviado: e.target.value || hoje() })} /></Campo>
            )}
            <p className="text-[14px] text-linha">
              {corte.cortador_id
                ? modalStatus.status === 'planejado'
                  ? `Voltar para planejado apaga o pagamento de corte lançado para ${nomeOficina(corte.cortador_id)}.`
                  : `O pagamento de ${num(pecas.total)} peças cortadas fica lançado para ${nomeOficina(corte.cortador_id)} na data do corte.`
                : 'Cortado na fábrica: não gera pagamento de corte.'}
            </p>
          </div>
        )}
      </Modal>
    </>
  );
}

'use client';

import Link from 'next/link';
import { Suspense, useEffect, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, Download, Printer, Share2 } from 'lucide-react';
import { useData } from '@/lib/data';
import { COMPOSICAO_POR_FOLHA, TAGS_POR_FOLHA, textoCompra, textoConsumo } from '@/lib/cortes/calc';
import { entregarPdf, podeCompartilharArquivo, porPeca, type BlocoRomaneio, type TotalOrdem } from '@/lib/cortes/pdf';
import { num } from '@/lib/format';
import { Botao, Carregando, Pilulas, Vazio, cx, useAviso } from '@/components/ui';
import { TIPOS_DOC, linkImpressao, loteDoParam, useDocumentos, type Documentos, type TipoDoc } from '@/components/cortes/documentos';

const ROTULOS: Record<TipoDoc, string> = { pedido: 'Pedido e etiquetas', romaneio: 'Romaneio', ordem: 'Ordem de produção' };

// ---------------- pedaços do documento ----------------------------------------

function Caixa({ marcado }: { marcado?: boolean }) {
  return (
    <span aria-hidden className="mr-1.5 inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center border border-tinta align-[-2px] text-[10px] leading-none">
      {marcado ? '✓' : ''}
    </span>
  );
}

function Topo({ titulo, d, extra, corte, detalhes }: { titulo: string; d: Documentos; extra?: string; corte?: string; detalhes?: string[] }) {
  const c = d.cab(titulo);
  if (corte) c.corte = corte;
  if (detalhes) c.detalhes = detalhes;
  return (
    <header className="mb-4 flex items-start justify-between gap-4 border-b-2 border-framboesa pb-3">
      <div>
        <h1 className="text-[22px] font-extrabold leading-tight text-framboesa">{titulo}</h1>
        <div className="mt-0.5 text-[13px] font-semibold">{c.corte}</div>
        {c.detalhes.map((t) => <div key={t} className="text-[12px] text-linha">{t}</div>)}
        {extra && <div className="text-[12px] text-linha">{extra}</div>}
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logo-pinho.png" alt="Pinho Lingerie" className="h-10 w-auto shrink-0" />
    </header>
  );
}

const th = 'border border-borda bg-framboesa px-1.5 py-1 text-left text-[11px] font-bold text-white';
const td = 'border border-borda px-1.5 py-1 align-middle';

function Pedido({ d }: { d: Documentos }) {
  const { coresDoc, materiaisPedido: linhas, etiquetas, item, pecas, tags } = d;
  return (
    <>
      <Topo titulo="Pedido de material" d={d} />
      <h2 className="mb-1.5 text-[15px] font-bold text-framboesa">Material para comprar</h2>
      {d.notaTecido && <p className="mb-2 text-[11px] text-linha">{d.notaTecido}</p>}
      {!linhas.length ? <p className="text-[13px] text-linha">Nenhum material selecionado para o pedido.</p> : (
        <table className="doc-tabela mb-5 w-full border-collapse text-[11.5px]">
          <thead><tr>
            <th className={th}>Insumo</th>
            {coresDoc.map((c) => <th key={c.id} className={cx(th, 'text-right')}>{c.nome}</th>)}
            <th className={cx(th, 'text-right')}>Total</th>
          </tr></thead>
          <tbody>
            {linhas.map((l, i) => (
              <tr key={l.insumo.id} className={i % 2 ? 'bg-papel' : ''}>
                <td className={cx(td, 'font-semibold')}>{l.insumo.nome}{l.peloRisco && <span className="font-normal text-linha"> (pelo risco)</span>}</td>
                {coresDoc.map((c) => {
                  const q = l.insumo.por_cor ? l.compra.get(c.id) : undefined;
                  return (
                    <td key={c.id} className={cx(td, 'num whitespace-nowrap text-right')}>
                      {q ? <><Caixa marcado={item(`mat:${l.insumo.id}:${c.id}`).feito} />{textoCompra(q, l.insumo)}</> : ''}
                    </td>
                  );
                })}
                <td className={cx(td, 'num whitespace-nowrap text-right font-semibold')}>
                  {!l.insumo.por_cor && <Caixa marcado={item(`mat:${l.insumo.id}:*`).feito} />}
                  {textoCompra(l.compraTotal, l.insumo)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <div className="quebra-antes">
        <h2 className="mb-1.5 text-[15px] font-bold text-framboesa">Tags ({TAGS_POR_FOLHA} por folha)</h2>
        <table className="doc-tabela mb-5 w-full border-collapse text-[11.5px]">
          <thead><tr>
            <th className={th}>Modelo</th>
            {pecas.tamanhos.map((t) => <th key={t} className={cx(th, 'text-right')}>{t}</th>)}
            <th className={cx(th, 'text-right')}>Total</th>
          </tr></thead>
          <tbody>
            {tags.map((t, i) => (
              <tr key={t.modelo_id} className={i % 2 ? 'bg-papel' : ''}>
                <td className={cx(td, 'font-semibold')}>{t.modelo}</td>
                {pecas.tamanhos.map((tam) => (
                  <td key={tam} className={cx(td, 'num whitespace-nowrap text-right')}>
                    {t.porTam[tam] ? <><Caixa marcado={item(`tag:${t.modelo_id}:${tam}`).feito} />{num(t.porTam[tam].qtd)} ({num(t.porTam[tam].folhas)} fl.)</> : ''}
                  </td>
                ))}
                <td className={cx(td, 'num whitespace-nowrap text-right')}>{num(t.qtd)} ({num(t.folhas)} fl.)</td>
              </tr>
            ))}
            <tr className="font-bold">
              <td className={td}>Total</td>
              {pecas.tamanhos.map((tam) => {
                const q = tags.reduce((s, t) => s + (t.porTam[tam]?.qtd ?? 0), 0);
                const f = tags.reduce((s, t) => s + (t.porTam[tam]?.folhas ?? 0), 0);
                return <td key={tam} className={cx(td, 'num whitespace-nowrap text-right')}>{q ? `${num(q)} (${num(f)} fl.)` : ''}</td>;
              })}
              <td className={cx(td, 'num whitespace-nowrap text-right')}>{num(etiquetas.totais.tags)} ({num(etiquetas.totais.folhasTag)} fl.)</td>
            </tr>
          </tbody>
        </table>

        <h2 className="mb-1.5 text-[15px] font-bold text-framboesa">Composição ({COMPOSICAO_POR_FOLHA} por folha)</h2>
        <table className="doc-tabela w-full max-w-sm border-collapse text-[11.5px]">
          <thead><tr><th className={th}>Tamanho</th><th className={cx(th, 'text-right')}>Etiquetas</th><th className={cx(th, 'text-right')}>Folhas</th></tr></thead>
          <tbody>
            {etiquetas.composicao.filter((c) => c.qtd).map((c, i) => (
              <tr key={c.tamanho} className={i % 2 ? 'bg-papel' : ''}>
                <td className={cx(td, 'font-semibold')}><Caixa marcado={item(`comp:${c.tamanho}`).feito} />{c.tamanho}</td>
                <td className={cx(td, 'num text-right')}>{num(c.qtd)}</td>
                <td className={cx(td, 'num text-right')}>{num(c.folhas)}</td>
              </tr>
            ))}
            <tr className="font-bold">
              <td className={td}>Total</td>
              <td className={cx(td, 'num text-right')}>{num(etiquetas.totais.composicao)}</td>
              <td className={cx(td, 'num text-right')}>{num(etiquetas.totais.folhasComposicao)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </>
  );
}

/** Tabela de peças de um modelo: tamanho × cor. */
function TabelaPecas({ titulo, d, porCorTam, total }: { titulo: string; d: Documentos; porCorTam: Map<string, Record<string, number>>; total: number }) {
  const { coresDoc, pecas } = d;
  const tams = pecas.tamanhos.filter((t) => coresDoc.some((c) => porCorTam.get(c.id)?.[t]));
  const somaCor = (cid: string) => Object.values(porCorTam.get(cid) ?? {}).reduce((s, v) => s + v, 0);
  return (
    <table className="doc-tabela mb-3 w-full border-collapse text-[11.5px]">
      <thead><tr>
        <th className={th}>{titulo}</th>
        {coresDoc.map((c) => <th key={c.id} className={cx(th, 'text-right')}>{c.nome}</th>)}
        <th className={cx(th, 'text-right')}>Total</th>
      </tr></thead>
      <tbody>
        {tams.map((t, i) => (
          <tr key={t} className={i % 2 ? 'bg-papel' : ''}>
            <td className={cx(td, 'font-semibold')}>{t}</td>
            {coresDoc.map((c) => <td key={c.id} className={cx(td, 'num text-right')}>{porCorTam.get(c.id)?.[t] ? num(porCorTam.get(c.id)![t]) : ''}</td>)}
            <td className={cx(td, 'num text-right')}>{num(coresDoc.reduce((s, c) => s + (porCorTam.get(c.id)?.[t] ?? 0), 0))}</td>
          </tr>
        ))}
        <tr className="font-bold">
          <td className={td}>Total</td>
          {coresDoc.map((c) => <td key={c.id} className={cx(td, 'num text-right')}>{num(somaCor(c.id))}</td>)}
          <td className={cx(td, 'num text-right')}>{num(total)}</td>
        </tr>
      </tbody>
    </table>
  );
}

function Romaneio({ d, blocos }: { d: Documentos; blocos: BlocoRomaneio[] }) {
  return (
    <>
      {blocos.map((b, i) => (
        <section key={b.oficina} className={cx(i > 0 && 'quebra-antes mt-8')}>
          <Topo titulo={`Romaneio: ${b.oficina}`} d={d} corte={b.corte} detalhes={b.detalhes} extra={`${num(b.total)} peças para esta oficina`} />
          {b.modelos.map((m) => <div key={m.nome} className="sem-quebra"><TabelaPecas titulo={m.nome} d={d} porCorTam={m.porCorTam} total={m.total} /></div>)}
          {b.aviamentos.length > 0 && (
            <div className="sem-quebra">
              <h2 className="mb-1.5 mt-4 text-[15px] font-bold text-framboesa">Aviamentos para enviar</h2>
              <table className="doc-tabela w-full border-collapse text-[11px]">
                <thead><tr>
                  <th className={th}>Insumo</th>
                  {d.coresDoc.map((c) => <th key={c.id} className={cx(th, 'text-right')}>{c.nome}</th>)}
                  <th className={cx(th, 'text-right')}>Total</th>
                </tr></thead>
                <tbody>
                  {b.aviamentos.map((a, j) => (
                    <tr key={a.insumo.id} className={j % 2 ? 'bg-papel' : ''}>
                      <td className={cx(td, 'font-semibold')}>{a.insumo.nome}</td>
                      {d.coresDoc.map((c) => <td key={c.id} className={cx(td, 'num whitespace-nowrap text-right')}>{a.consumoPorCor.get(c.id) ? textoConsumo(a.consumoPorCor.get(c.id)!, a.insumo) : ''}</td>)}
                      <td className={cx(td, 'num whitespace-nowrap text-right')}>{textoConsumo(a.consumoTotal, a.insumo)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-10 text-[13px]">Recebido por: ______________________________ &nbsp;&nbsp; Data: ____/____/______</p>
        </section>
      ))}
    </>
  );
}

/** Material × cor: o que se consome de cada material em cada cor, com o total (e o consumo por peça, no modelo). */
function MaterialPorCor({ d, linhas }: { d: Documentos; linhas: (TotalOrdem & { porPeca?: number })[] }) {
  const cores = d.coresDoc.filter((c) => linhas.some((l) => (l.porCor.get(c.id) ?? 0) > 0));
  const comPorPeca = linhas.some((l) => l.porPeca !== undefined);
  return (
    <table className="doc-tabela w-full border-collapse text-[11px]">
      <thead><tr>
        <th className={cx(th, 'bg-caramelo')}>Material</th>
        {comPorPeca && <th className={cx(th, 'bg-caramelo text-right')}>Por peça</th>}
        {cores.map((c) => <th key={c.id} className={cx(th, 'bg-caramelo text-right')}>{c.nome}</th>)}
        <th className={cx(th, 'bg-caramelo text-right')}>Total</th>
      </tr></thead>
      <tbody>
        {linhas.map((m, i) => (
          <tr key={m.insumo.id} className={i % 2 ? 'bg-papel' : ''}>
            <td className={td}>{m.insumo.nome}{m.peloRisco && <span className="text-linha"> (pelo risco)</span>}</td>
            {comPorPeca && <td className={cx(td, 'num whitespace-nowrap text-right text-linha')}>{m.porPeca !== undefined ? porPeca(m.porPeca, m.insumo.unidade_consumo) : ''}</td>}
            {cores.map((c) => (
              <td key={c.id} className={cx(td, 'num whitespace-nowrap text-right')}>{m.porCor.get(c.id) ? textoConsumo(m.porCor.get(c.id)!, m.insumo) : ''}</td>
            ))}
            <td className={cx(td, 'num whitespace-nowrap text-right font-semibold')}>{textoConsumo(m.total, m.insumo)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Ordem({ d }: { d: Documentos }) {
  const blocos = d.blocosOrdem();
  const totais = d.totaisOrdem();
  return (
    <>
      <Topo titulo={d.titulo('ordem')} d={d} />
      {blocos.map((b) => (
        <section key={b.modelo} className="sem-quebra mb-5">
          <h2 className="text-[16px] font-extrabold text-framboesa">{b.modelo}</h2>
          <p className="mb-1.5 text-[12px] text-linha">Oficina: {b.oficina} · {num(b.total)} peças</p>
          <TabelaPecas titulo="Tam." d={d} porCorTam={b.porCorTam} total={b.total} />
          {b.semFicha ? <p className="text-[12px] italic text-linha">Modelo sem ficha técnica: material não calculado.</p>
            : b.materiais.length > 0 && <MaterialPorCor d={d} linhas={b.materiais} />}
        </section>
      ))}
      {totais.map((t) => (
        <section key={t.titulo} className="sem-quebra mb-5 mt-6">
          <h2 className="mb-1.5 text-[16px] font-extrabold text-framboesa">{t.titulo}</h2>
          <MaterialPorCor d={d} linhas={t.itens} />
        </section>
      ))}
    </>
  );
}

// ---------------- página ----------------------------------------------------

function Impressao() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const params = useSearchParams();
  const { carregando, nomeOficina, recarregar } = useData();
  const avisar = useAviso();
  // lote: a parte de uma oficina, como um corte à parte (o parâmetro antigo "oficina" ainda vale)
  const lote = loteDoParam(params.get('lote') ?? params.get('oficina'));
  const d = useDocumentos(id, undefined, lote);
  const [gerando, setGerando] = useState(false);
  // busca de novo as marcações e quantidades editadas do corte antes de mostrar o documento
  const [itensAtualizados, setItensAtualizados] = useState(false);
  useEffect(() => {
    let vivo = true;
    recarregar(['corte_itens']).finally(() => { if (vivo) setItensAtualizados(true); });
    return () => { vivo = false; };
  }, [recarregar]);

  const docParam = params.get('doc') as TipoDoc | null;
  const doc: TipoDoc = docParam && TIPOS_DOC.includes(docParam) ? docParam : 'pedido';

  if (carregando || !itensAtualizados) return <Carregando />;
  if (!d) return <Vazio titulo="Corte não encontrado"><Link href="/cortes" className="font-semibold text-framboesa underline">Voltar para os cortes</Link></Vazio>;

  async function baixar(modo: 'baixar' | 'compartilhar') {
    setGerando(true);
    try { await entregarPdf(await d!.gerarPdf(doc), d!.nomeArquivo(doc), modo); }
    catch (e) { avisar(`Não foi possível gerar o PDF: ${(e as Error).message}`, 'erro'); }
    finally { setGerando(false); }
  }

  const loteAtual = d.loteAtual ? d.loteAtual.oficina_id : undefined;
  const trocar = (novo: TipoDoc) => router.replace(linkImpressao(d.corte.id, novo, loteAtual));
  const trocarLote = (v: string) => router.replace(linkImpressao(d.corte.id, doc, v === 'todos' ? undefined : loteDoParam(v)));

  return (
    <div className="min-h-screen bg-papel print:bg-white">
      <style>{`
        @page { size: A4; margin: 12mm; }
        @media print {
          html, body { background: #fff !important; }
          .quebra-antes { break-before: page; }
          .sem-quebra, .doc-tabela tr { break-inside: avoid; }
          .doc-tabela th { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          .bg-papel { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        }
      `}</style>

      {/* barra de ações: não sai na impressão */}
      <div className="sticky top-0 z-30 border-b border-borda bg-tecido/95 backdrop-blur print:hidden">
        <div className="mx-auto flex max-w-[860px] flex-wrap items-center gap-2 px-3 py-2.5">
          <Link href={`/cortes/${d.corte.id}`} className="flex items-center gap-1 rounded-lg px-2 py-2 text-[14px] font-semibold text-linha hover:bg-papel">
            <ArrowLeft size={18} />Voltar
          </Link>
          <div className="min-w-0 flex-1 truncate text-[14px] font-bold">
            {d.titulo(doc)}
            <span className="ml-1.5 font-medium text-linha">{d.nomeDoc}</span>
          </div>
          <div className="flex gap-1.5">
            <Botao onClick={() => window.print()}><Printer size={17} />Imprimir</Botao>
            {podeCompartilharArquivo() && (
              <Botao variante="secundario" className="px-3" disabled={gerando} onClick={() => baixar('compartilhar')} aria-label="Compartilhar PDF"><Share2 size={17} /></Botao>
            )}
            <Botao variante="secundario" disabled={gerando} onClick={() => baixar('baixar')}><Download size={17} />{gerando ? 'Gerando…' : 'Baixar PDF'}</Botao>
          </div>
        </div>
        <div className="mx-auto flex max-w-[860px] flex-wrap gap-2 px-3 pb-2.5">
          <Pilulas rotulo="Documento" valor={doc} onChange={trocar} opcoes={TIPOS_DOC.map((t) => ({ valor: t, rotulo: ROTULOS[t] }))} />
          {d.lotes.length > 1 && (
            <Pilulas rotulo="Lote" valor={loteAtual === undefined ? 'todos' : loteAtual ?? 'sem'} onChange={trocarLote}
              opcoes={[{ valor: 'todos', rotulo: 'Corte inteiro' }, ...d.lotes.map((l) => ({
                valor: l.oficina_id ?? 'sem', rotulo: (l.numero ? `Lote ${l.numero} · ` : '') + (l.oficina_id ? nomeOficina(l.oficina_id) : 'Sem oficina'),
              }))]} />
          )}
        </div>
      </div>

      {/* a folha */}
      <div className="mx-auto my-4 max-w-[860px] bg-white px-5 py-6 text-tinta shadow-sm md:px-10 md:py-9 print:m-0 print:max-w-none print:p-0 print:shadow-none">
        {doc === 'pedido' && <Pedido d={d} />}
        {doc === 'romaneio' && <Romaneio d={d} blocos={d.oficinasDoCorte.map(d.blocoRomaneio)} />}
        {doc === 'ordem' && <Ordem d={d} />}
      </div>
    </div>
  );
}

export default function ImpressaoPage() {
  return <Suspense fallback={<Carregando />}><Impressao /></Suspense>;
}

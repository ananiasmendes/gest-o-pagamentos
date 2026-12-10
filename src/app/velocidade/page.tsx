'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useData, corOficina } from '@/lib/data';
import { calcularRetornos, type Alocacao } from '@/lib/cortes/calc';
import { medirVelocidade, somarDias, type Velocidade } from '@/lib/cortes/velocidade';
import { hoje, num } from '@/lib/format';
import { TIPOS } from '@/lib/types';
import { Cabecalho, Carregando, Painel, Pilulas, Vazio, cx } from '@/components/ui';
import { AvisoMigracao } from '@/components/cortes/comum';

type Periodo = '30' | '90' | '180' | '365' | 'tudo';
type Visao = 'oficina' | 'modelo';
const PERIODOS: { valor: Periodo; rotulo: string }[] = [
  { valor: '30', rotulo: '30 dias' }, { valor: '90', rotulo: '3 meses' }, { valor: '180', rotulo: '6 meses' },
  { valor: '365', rotulo: '12 meses' }, { valor: 'tudo', rotulo: 'Tudo' },
];

const umaCasa = (n: number | null) => (n === null ? '—' : n.toLocaleString('pt-BR', { maximumFractionDigits: 1, minimumFractionDigits: n < 100 ? 1 : 0 }));

/** Linha de tabela com as medidas de velocidade. */
function Medidas({ v, destaque }: { v: Velocidade; destaque?: boolean }) {
  return (
    <>
      <td className="py-2 text-right">{num(v.pecas)}</td>
      <td className="py-2 text-right text-linha">{num(v.dias)}</td>
      <td className={cx('py-2 text-right font-bold', destaque && 'text-agua')}>{umaCasa(v.porDia)}</td>
      <td className="py-2 text-right text-linha">{umaCasa(v.prazoMedio)}</td>
    </>
  );
}
const CabecalhoMedidas = () => (
  <>
    <th className="pb-2 text-right font-semibold">Peças</th>
    <th className="pb-2 text-right font-semibold">Dias úteis</th>
    <th className="pb-2 text-right font-semibold">Peças/dia</th>
    <th className="pb-2 text-right font-semibold">Prazo médio</th>
  </>
);

export default function VelocidadePage() {
  const { cortes, corteModelos, corteCores, corteLotes, entradas, oficinas, modelos, carregando, cortesProntos, nomeOficina } = useData();
  const [periodo, setPeriodo] = useState<Periodo>('180');
  const [visao, setVisao] = useState<Visao>('oficina');

  const alocacoes = useMemo(
    () => calcularRetornos(cortes, corteModelos, corteCores, entradas, corteLotes).alocacoes,
    [cortes, corteModelos, corteCores, entradas, corteLotes],
  );
  const desde = periodo === 'tudo' ? undefined : somarDias(hoje(), -Number(periodo));

  const dados = useMemo(() => {
    const lista = desde ? alocacoes.filter((a) => a.data >= desde) : alocacoes;
    const tipoDe = (mid: string) => modelos.find((m) => m.id === mid)?.tipo ?? 'Calcinha';
    const agrupar = (as: Alocacao[], chave: (a: Alocacao) => string) => {
      const m = new Map<string, Alocacao[]>();
      for (const a of as) (m.get(chave(a)) ?? m.set(chave(a), []).get(chave(a))!).push(a);
      return m;
    };
    const porOficina = Array.from(agrupar(lista, (a) => a.oficina_id)).map(([oficina_id, as]) => ({
      oficina_id,
      geral: medirVelocidade(as, desde),
      tipos: TIPOS.map((t) => ({ tipo: t, v: medirVelocidade(as.filter((a) => tipoDe(a.modelo_id) === t), desde) })).filter((x) => x.v.pecas > 0),
      modelos: Array.from(agrupar(as, (a) => a.modelo_id)).map(([modelo_id, am]) => ({ modelo_id, v: medirVelocidade(am, desde) }))
        .sort((a, b) => b.v.pecas - a.v.pecas),
    })).sort((a, b) => (b.geral.porDia ?? 0) - (a.geral.porDia ?? 0));
    const porModelo = Array.from(agrupar(lista, (a) => a.modelo_id)).map(([modelo_id, am]) => ({
      modelo_id,
      total: am.reduce((s, a) => s + a.qtd, 0),
      oficinas: Array.from(agrupar(am, (a) => a.oficina_id)).map(([oficina_id, ao]) => ({ oficina_id, v: medirVelocidade(ao, desde) }))
        .sort((a, b) => (b.v.porDia ?? 0) - (a.v.porDia ?? 0)),
    })).sort((a, b) => b.total - a.total);
    return { porOficina, porModelo };
  }, [alocacoes, desde, modelos]);

  if (carregando) return <Carregando />;
  if (!cortesProntos) return <AvisoMigracao />;

  const nomeMod = (id: string) => modelos.find((m) => m.id === id)?.nome ?? '—';
  const tipoMod = (id: string) => modelos.find((m) => m.id === id)?.tipo ?? '';
  const ponto = (of: string) => <span className="mr-2 inline-block h-2.5 w-2.5 rounded-full align-middle" style={{ background: corOficina(oficinas, of) }} />;

  return (
    <>
      <Cabecalho titulo="Velocidade das oficinas" sub="Peças costuradas por dia útil, no geral e de cada modelo." />

      <div className="mb-5 flex flex-wrap items-center gap-3">
        <Pilulas rotulo="Visão" valor={visao} onChange={setVisao} opcoes={[{ valor: 'oficina', rotulo: 'Por oficina' }, { valor: 'modelo', rotulo: 'Por modelo' }]} />
        <Pilulas rotulo="Período" valor={periodo} onChange={setPeriodo} opcoes={PERIODOS} />
      </div>

      {!dados.porOficina.length ? (
        <Vazio titulo="Ainda não há entregas para medir">
          A velocidade sai das entradas de costura que abatem os lotes dos <Link href="/cortes" className="font-semibold text-framboesa underline">cortes</Link> enviados.
          {periodo !== 'tudo' && ' Tente um período maior.'}
        </Vazio>
      ) : visao === 'oficina' ? (
        <div className="space-y-4">
          <Painel titulo="Comparativo">
            <div className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
              <table className="num w-full min-w-[520px] text-[14px]">
                <thead><tr className="text-left text-[12px] text-linha">
                  <th className="pb-2 font-semibold">Oficina</th><CabecalhoMedidas /><th className="pb-2 text-right font-semibold">Lotes</th>
                </tr></thead>
                <tbody>
                  {dados.porOficina.map((o) => (
                    <tr key={o.oficina_id} className="border-t border-borda">
                      <td className="py-2 font-semibold">{ponto(o.oficina_id)}{nomeOficina(o.oficina_id)}</td>
                      <Medidas v={o.geral} />
                      <td className="py-2 text-right text-linha">{num(o.geral.lotes)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Painel>

          <div className="grid gap-4 xl:grid-cols-2">
            {dados.porOficina.map((o) => (
              <Painel key={o.oficina_id} titulo={<span>{ponto(o.oficina_id)}{nomeOficina(o.oficina_id)}</span>}
                acao={<span className="num font-display text-2xl font-extrabold">{umaCasa(o.geral.porDia)} <span className="font-sans text-xs font-medium text-linha">peças/dia</span></span>}>
                <p className="num mb-2 text-[13px] text-linha">
                  {num(o.geral.pecas)} peças em {num(o.geral.dias)} dias úteis de trabalho · entrega em {umaCasa(o.geral.prazoMedio)} dias úteis, em média
                </p>
                {o.tipos.length > 1 && (
                  <div className="mb-3 flex flex-wrap gap-1.5">
                    {o.tipos.map((t) => (
                      <span key={t.tipo} className="num rounded-lg bg-papel px-2.5 py-1 text-[13px]"><strong>{t.tipo}</strong> {umaCasa(t.v.porDia)}/dia</span>
                    ))}
                  </div>
                )}
                <div className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
                  <table className="num w-full min-w-[460px] text-[14px]">
                    <thead><tr className="text-left text-[12px] text-linha"><th className="pb-2 font-semibold">Modelo</th><CabecalhoMedidas /></tr></thead>
                    <tbody>
                      {o.modelos.map((m) => (
                        <tr key={m.modelo_id} className="border-t border-borda">
                          <td className="py-2"><span className="font-semibold">{nomeMod(m.modelo_id)}</span> <span className="text-[12px] text-linha">{tipoMod(m.modelo_id)}</span></td>
                          <Medidas v={m.v} />
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Painel>
            ))}
          </div>
        </div>
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {dados.porModelo.map((m) => (
            <Painel key={m.modelo_id} titulo={<span>{nomeMod(m.modelo_id)} <span className="text-sm font-medium text-linha">{tipoMod(m.modelo_id)}</span></span>}
              acao={<span className="num text-[13px] text-linha">{num(m.total)} peças entregues</span>}>
              <div className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
                <table className="num w-full min-w-[460px] text-[14px]">
                  <thead><tr className="text-left text-[12px] text-linha"><th className="pb-2 font-semibold">Oficina</th><CabecalhoMedidas /></tr></thead>
                  <tbody>
                    {m.oficinas.map((o, i) => (
                      <tr key={o.oficina_id} className="border-t border-borda">
                        <td className="py-2 font-semibold">{ponto(o.oficina_id)}{nomeOficina(o.oficina_id)}</td>
                        <Medidas v={o.v} destaque={i === 0 && m.oficinas.length > 1} />
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Painel>
          ))}
        </div>
      )}

      <p className="mt-5 max-w-3xl text-[13px] text-linha">
        Como é calculado: cada entrada de costura abate o lote mais antigo em aberto daquela oficina, modelo e tamanho. Para cada lote, contam os
        dias úteis (segunda a sexta, sem descontar feriados) do envio à última entrega; lotes que a oficina tinha ao mesmo tempo contam esses dias
        uma vez só. Peças/dia = peças entregues ÷ esses dias. No modelo, contam só os dias em que a oficina estava com aquele modelo, mesmo que
        costurasse outros junto. Prazo médio = dias úteis entre o envio do lote e a entrega de cada peça.
      </p>
    </>
  );
}

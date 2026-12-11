import { ArrowDown } from 'lucide-react';
import { useState } from 'react';
import type { ArchitectureNode } from '../types/flow';

interface ArchitectureViewProps {
  nodes: ArchitectureNode[];
}

const LAYER_META = [
  {
    id: 'client' as const,
    index: '01',
    title: 'Saha ve Kullanıcı Arayüzleri',
    subtitle: 'HTML / Web istemcileri — tablet, mobil ve masaüstü erişim',
  },
  {
    id: 'logic' as const,
    index: '02',
    title: 'Yetkilendirme ve Gerçek Zamanlı İş Akışı Katmanı',
    subtitle: 'Firebase Auth, Firestore Security Rules ve anlık dinleme',
  },
  {
    id: 'data' as const,
    index: '03',
    title: 'Firebase Firestore Veri Katmanı (arizabildirim-89dfa)',
    subtitle: 'Kalıcı belge koleksiyonları ve makine geçmişi',
  },
];

export function ArchitectureView({ nodes }: ArchitectureViewProps) {
  const [selectedId, setSelectedId] = useState<string>(nodes[0]?.id ?? '');
  const selectedNode = nodes.find((n) => n.id === selectedId) ?? nodes[0];

  return (
    <div className="flex flex-1 flex-col overflow-hidden lg:flex-row">
      <div className="blueprint-grid flex-1 overflow-auto p-6 md:p-10">
        <div className="mx-auto max-w-5xl">
          <div className="mb-8 border-b border-slate-200 pb-4">
            <h1 className="text-xl font-bold tracking-tight text-slate-900">
              Sistem Mimarisi Diyagramı
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              <span>Proje: arizabildirim-89dfa</span>
              <span aria-hidden="true" className="mx-2 text-slate-400">·</span>
              <span>İstemci → Güvenlik / Senkronizasyon → Firestore Koleksiyonları</span>
            </p>
          </div>

          <div className="space-y-2">
            {LAYER_META.map((layer, layerIdx) => {
              const layerNodes = nodes.filter((n) => n.layer === layer.id);
              const isLastLayer = layerIdx === LAYER_META.length - 1;

              return (
                <div key={layer.id}>
                  <section className="rounded-lg border border-slate-200 bg-white/90 p-5">
                    <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-3">
                      <div className="flex items-baseline gap-2.5">
                        <span className="font-mono text-xs font-semibold tabular-nums text-blue-700">
                          {layer.index}
                        </span>
                        <h2 className="text-sm font-semibold text-slate-900">
                          {layer.title}
                        </h2>
                      </div>
                      <span className="text-xs text-slate-500">{layer.subtitle}</span>
                    </div>

                    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                      {layerNodes.map((node) => {
                        const isSelected = node.id === selectedNode?.id;
                        return (
                          <button
                            key={node.id}
                            type="button"
                            onClick={() => setSelectedId(node.id)}
                            className={`flex flex-col rounded-lg border bg-white p-4 text-left transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                              isSelected
                                ? 'border-blue-600 ring-2 ring-blue-600/15'
                                : 'border-slate-200 hover:border-slate-400'
                            }`}
                          >
                            <div className="text-sm font-semibold text-slate-900">
                              {node.title}
                            </div>
                            <div className="mt-0.5 text-xs text-slate-500">
                              {node.subtitle}
                            </div>
                            <ul className="mt-3 space-y-1 border-t border-slate-100 pt-3 text-xs text-slate-600">
                              {node.details.map((item, idx) => (
                                <li key={idx} className="flex items-baseline gap-1.5">
                                  <span aria-hidden="true" className="font-mono text-slate-400">
                                    ·
                                  </span>
                                  <span>{item}</span>
                                </li>
                              ))}
                            </ul>
                          </button>
                        );
                      })}
                    </div>
                  </section>

                  {!isLastLayer && (
                    <div
                      aria-hidden="true"
                      className="flex h-10 items-center justify-center gap-16 text-slate-400"
                    >
                      <div className="flex flex-col items-center">
                        <div className="h-4 w-px bg-slate-300" />
                        <ArrowDown className="h-4 w-4 -mt-1 text-slate-400" />
                      </div>
                      <span className="font-mono text-[11px] text-slate-500">
                        {layerIdx === 0
                          ? 'HTTPS / Firebase Web SDK'
                          : 'Doğrulanmış Okuma & Yazma'}
                      </span>
                      <div className="flex flex-col items-center">
                        <div className="h-4 w-px bg-slate-300" />
                        <ArrowDown className="h-4 w-4 -mt-1 text-slate-400" />
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {selectedNode && (
        <aside className="flex w-full shrink-0 flex-col border-t border-slate-200 bg-white p-6 lg:w-96 lg:border-t-0 lg:border-l">
          <div className="text-xs font-medium text-blue-700">Seçili Mimari Bileşeni</div>
          <h2 className="mt-1 text-base font-semibold text-slate-900">
            {selectedNode.title}
          </h2>
          <p className="mt-1 text-xs text-slate-500">{selectedNode.subtitle}</p>

          <div className="mt-5 border-t border-slate-100 pt-4">
            <div className="text-xs font-semibold text-slate-900">Sorumluluklar</div>
            <ul className="mt-2.5 space-y-2 text-sm text-slate-600">
              {selectedNode.details.map((item, idx) => (
                <li key={idx} className="flex items-baseline gap-2">
                  <span aria-hidden="true" className="font-mono text-xs text-slate-400">
                    {String(idx + 1).padStart(2, '0')}.
                  </span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="mt-5 border-t border-slate-100 pt-4">
            <div className="text-xs font-semibold text-slate-900">Veri Akışı Notu</div>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
              {selectedNode.connectionNote}
            </p>
          </div>

          <div className="mt-6 border-t border-slate-100 pt-4 text-xs text-slate-500">
            <div className="font-semibold text-slate-800">Hedef Firebase Yapılandırması</div>
            <dl className="mt-2 space-y-1.5 font-mono text-[11px]">
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Proje ID</dt>
                <dd className="text-slate-900">arizabildirim-89dfa</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Ana Koleksiyon</dt>
                <dd className="text-slate-900">arizalar</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Örnek Belge</dt>
                <dd className="truncate text-slate-900">r4xPRqceJGeusOfkXUEc</dd>
              </div>
            </dl>
          </div>
        </aside>
      )}
    </div>
  );
}

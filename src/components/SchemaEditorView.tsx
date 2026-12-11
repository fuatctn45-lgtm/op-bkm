import { Check, Copy, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { SchemaField } from '../types/flow';

interface SchemaEditorViewProps {
  fields: SchemaField[];
  onChangeFields: (fields: SchemaField[]) => void;
}

const FIELD_TYPES: SchemaField['type'][] = [
  'string',
  'enum',
  'boolean',
  'number',
  'timestamp',
  'array',
  'map',
];

function buildSampleDocument(fields: SchemaField[]): Record<string, unknown> {
  const doc: Record<string, unknown> = {};
  for (const field of fields) {
    if (!field.name.trim()) continue;
    if (field.type === 'boolean') {
      doc[field.name] = field.example.toLowerCase() !== 'false';
    } else if (field.type === 'number') {
      const parsed = Number(field.example);
      doc[field.name] = Number.isNaN(parsed) ? 0 : parsed;
    } else if (field.type === 'map') {
      try {
        doc[field.name] = field.example.trim() ? JSON.parse(field.example) : {};
      } catch {
        doc[field.name] = {};
      }
    } else if (field.type === 'array') {
      const trimmed = field.example.trim();
      if (trimmed.startsWith('[')) {
        try {
          doc[field.name] = JSON.parse(trimmed);
          continue;
        } catch {
          // fall back to comma split
        }
      }
      doc[field.name] = trimmed ? trimmed.split(',').map((s) => s.trim()) : [];
    } else {
      doc[field.name] = field.example;
    }
  }
  return doc;
}

export function SchemaEditorView({ fields, onChangeFields }: SchemaEditorViewProps) {
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<SchemaField['type']>('string');
  const [newExample, setNewExample] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [copied, setCopied] = useState(false);

  const sampleJson = JSON.stringify(buildSampleDocument(fields), null, 2);

  const handleAddField = () => {
    const cleanName = newName.trim();
    if (!cleanName) return;
    const next: SchemaField = {
      id: `field-${Date.now()}`,
      name: cleanName,
      type: newType,
      required: false,
      example: newExample.trim() || (newType === 'boolean' ? 'false' : newType === 'number' ? '0' : 'Örnek değer'),
      description: newDesc.trim() || 'Özel alan',
    };
    onChangeFields([...fields, next]);
    setNewName('');
    setNewExample('');
    setNewDesc('');
  };

  const handleUpdateField = (id: string, patch: Partial<SchemaField>) => {
    onChangeFields(fields.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  };

  const handleDeleteField = (id: string) => {
    onChangeFields(fields.filter((f) => f.id !== id));
  };

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(sampleJson);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="flex flex-1 flex-col overflow-hidden lg:flex-row">
      <div className="flex-1 overflow-auto bg-slate-50 p-6 md:p-10">
        <div className="mx-auto max-w-4xl">
          <div className="mb-6 border-b border-slate-200 pb-4">
            <h1 className="text-xl font-bold tracking-tight text-slate-900">
              Firestore Veri Şeması — arizalar Koleksiyonu
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Ekran görüntüsündeki <span className="font-mono text-xs text-slate-800">arizalar/r4xPRqceJGeusOfkXUEc</span> belgesinin 17 alanıyla birebir eşleştirildi; alan adlarını buradan doğrulayıp düzenleyebilirsiniz.
            </p>
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                  <th className="px-4 py-3">Alan Adı</th>
                  <th className="px-4 py-3">Tip</th>
                  <th className="px-4 py-3">Zorunlu</th>
                  <th className="px-4 py-3">Örnek Değer</th>
                  <th className="px-4 py-3">Açıklama</th>
                  <th className="px-3 py-3 text-right">İşlem</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {fields.map((field) => (
                  <tr key={field.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5">
                      <input
                        type="text"
                        value={field.name}
                        onChange={(e) => handleUpdateField(field.id, { name: e.target.value })}
                        className="w-36 rounded border border-transparent bg-transparent px-1.5 py-1 font-mono text-xs font-medium text-slate-900 hover:border-slate-200 focus:border-blue-600 focus:bg-white focus:outline-none"
                      />
                    </td>
                    <td className="px-4 py-2.5">
                      <select
                        value={field.type}
                        onChange={(e) =>
                          handleUpdateField(field.id, {
                            type: e.target.value as SchemaField['type'],
                          })
                        }
                        className="rounded border border-slate-200 bg-white px-2 py-1 font-mono text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
                      >
                        {FIELD_TYPES.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-2.5">
                      <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-700">
                        <input
                          type="checkbox"
                          checked={field.required}
                          onChange={(e) =>
                            handleUpdateField(field.id, { required: e.target.checked })
                          }
                          className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                        />
                        <span>{field.required ? 'Evet' : 'Hayır'}</span>
                      </label>
                    </td>
                    <td className="px-4 py-2.5">
                      <input
                        type="text"
                        value={field.example}
                        onChange={(e) => handleUpdateField(field.id, { example: e.target.value })}
                        className="w-40 rounded border border-transparent bg-transparent px-1.5 py-1 font-mono text-xs text-slate-700 hover:border-slate-200 focus:border-blue-600 focus:bg-white focus:outline-none"
                      />
                    </td>
                    <td className="px-4 py-2.5">
                      <input
                        type="text"
                        value={field.description}
                        onChange={(e) =>
                          handleUpdateField(field.id, { description: e.target.value })
                        }
                        className="w-full min-w-[180px] rounded border border-transparent bg-transparent px-1.5 py-1 text-xs text-slate-600 hover:border-slate-200 focus:border-blue-600 focus:bg-white focus:outline-none"
                      />
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => handleDeleteField(field.id)}
                        aria-label={`Alanı sil: ${field.name}`}
                        className="rounded p-1.5 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-5 rounded-lg border border-slate-200 bg-white p-4">
            <div className="text-xs font-semibold text-slate-900">
              Yeni Alan Ekle (Mevcut Firestore belgenize göre)
            </div>
            <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-12">
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="alanAdi (örn. vardiya)"
                className="rounded-md border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none sm:col-span-3"
              />
              <select
                value={newType}
                onChange={(e) => setNewType(e.target.value as SchemaField['type'])}
                className="rounded-md border border-slate-200 bg-white px-2.5 py-2 font-mono text-xs text-slate-800 focus:border-blue-600 focus:outline-none sm:col-span-2"
              >
                {FIELD_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={newExample}
                onChange={(e) => setNewExample(e.target.value)}
                placeholder="Örnek değer"
                className="rounded-md border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none sm:col-span-3"
              />
              <input
                type="text"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="Kısa açıklama"
                className="rounded-md border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none sm:col-span-2"
              />
              <button
                type="button"
                onClick={handleAddField}
                className="inline-flex items-center justify-center gap-1.5 rounded-md bg-slate-900 px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-800 whitespace-nowrap sm:col-span-2"
              >
                <Plus className="h-3.5 w-3.5" />
                Ekle
              </button>
            </div>
          </div>
        </div>
      </div>

      <aside className="flex w-full shrink-0 flex-col border-t border-slate-200 bg-white p-6 lg:w-96 lg:border-t-0 lg:border-l">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-xs font-semibold text-slate-900">Canlı Belge Önizlemesi</div>
            <div className="font-mono text-[11px] text-slate-500">
              arizalar/r4xPRqceJGeusOfkXUEc
            </div>
          </div>
          <button
            type="button"
            onClick={handleCopyJson}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Kopyalandı' : 'JSON Kopyala'}
          </button>
        </div>

        <pre className="mt-4 flex-1 overflow-auto rounded-lg border border-slate-200 bg-slate-900 p-4 font-mono text-xs leading-relaxed text-slate-100">
          {sampleJson}
        </pre>

        <div className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-600">
          <span className="font-semibold text-slate-900 tabular-nums">{fields.length} alan</span>
          <span aria-hidden="true" className="mx-2 text-slate-300">·</span>
          <span className="tabular-nums">
            {fields.filter((f) => f.required).length} zorunlu
          </span>
        </div>
      </aside>
    </div>
  );
}

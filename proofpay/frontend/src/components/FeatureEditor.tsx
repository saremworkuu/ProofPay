'use client';

import { Lock, Plus, Trash2 } from 'lucide-react';
import { FEATURE_TEMPLATES } from '../lib/templates';
import { TestCheckSpec } from '../lib/types';

export interface EditableFeatureDraft {
  id: string;
  title: string;
  description: string;
  price: number;
  deadline: string; // yyyy-mm-dd
  checks: TestCheckSpec[];
}

export function FeatureEditor({
  features,
  onChange,
  locked = false,
  tokenSymbol = 'tUSDC',
}: {
  features: EditableFeatureDraft[];
  onChange: (next: EditableFeatureDraft[]) => void;
  locked?: boolean;
  tokenSymbol?: string;
}) {
  const updateFeature = (
    idx: number,
    patch: Partial<EditableFeatureDraft>
  ) => {
    const next = features.map((f, i) => (i === idx ? { ...f, ...patch } : f));
    onChange(next);
  };

  const addFeature = () => {
    const future = new Date(Date.now() + (features.length + 1) * 7 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    onChange([
      ...features,
      {
        id: `feat-draft-${Date.now().toString(36)}-${features.length + 1}`,
        title: '',
        description: '',
        price: 300,
        deadline: future,
        checks: [
          {
            id: `check-${Date.now().toString(36)}`,
            name: '',
            description: '',
            command: 'npm test -- feature.spec.ts',
          },
        ],
      },
    ]);
  };

  // FR-2.8: add a ready-made feature with suggested checks. A single untouched
  // blank feature is replaced instead of kept.
  const addTemplate = (key: string) => {
    const t = FEATURE_TEMPLATES.find((x) => x.key === key);
    if (!t) return;
    const stamp = Date.now().toString(36);
    const blank = (f: EditableFeatureDraft) => !f.title.trim() && !f.description.trim() && f.checks.every((c) => !c.name.trim());
    const keep = features.length === 1 && blank(features[0]) ? [] : features;
    const deadline = new Date(Date.now() + (keep.length + 1) * 7 * 86_400_000).toISOString().slice(0, 10);
    onChange([
      ...keep,
      {
        id: `feat-draft-${stamp}-${t.key}`,
        title: t.title,
        description: t.description,
        price: t.price,
        deadline,
        checks: t.checks.map((c, i) => ({ ...c, id: `check-${stamp}-${i}` })),
      },
    ]);
  };

  const removeFeature = (idx: number) => {
    if (features.length <= 1) return;
    onChange(features.filter((_, i) => i !== idx));
  };

  const updateCheck = (
    featIdx: number,
    checkIdx: number,
    patch: Partial<TestCheckSpec>
  ) => {
    const feat = features[featIdx];
    const checks = feat.checks.map((c, i) =>
      i === checkIdx ? { ...c, ...patch } : c
    );
    updateFeature(featIdx, { checks });
  };

  const addCheck = (featIdx: number) => {
    const feat = features[featIdx];
    updateFeature(featIdx, {
      checks: [
        ...feat.checks,
        {
          id: `check-${Date.now().toString(36)}-${feat.checks.length + 1}`,
          name: '',
          description: '',
          command: 'npm test -- spec.ts',
        },
      ],
    });
  };

  const removeCheck = (featIdx: number, checkIdx: number) => {
    const feat = features[featIdx];
    if (feat.checks.length <= 1) return;
    updateFeature(featIdx, {
      checks: feat.checks.filter((_, i) => i !== checkIdx),
    });
  };

  const totalBudget = features.reduce((sum, f) => sum + (Number(f.price) || 0), 0);

  return (
    <div className="space-y-6">
      {locked && (
        <div className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
          <Lock className="w-4 h-4 text-slate-500 mt-0.5 shrink-0" aria-hidden="true" />
          <p>
            Both sides accepted this agreement. Features, prices, deadlines, and automated tests are locked and cannot be edited.
          </p>
        </div>
      )}

      <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
        {features.map((feat, fIdx) => (
          <div key={feat.id} className="p-5 sm:p-6 space-y-5">
            <div className="flex items-center justify-between gap-4">
              <h3 className="text-base font-semibold text-slate-900">
                Feature {fIdx + 1}
              </h3>
              {!locked && features.length > 1 && (
                <button
                  type="button"
                  onClick={() => removeFeature(fIdx)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 hover:text-red-800 cursor-pointer min-h-[36px]"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  Remove
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
              <div className="sm:col-span-6">
                <label htmlFor={`feat-${fIdx}-title`} className="block text-xs font-medium text-slate-700 mb-1.5">
                  Feature title
                </label>
                <input
                  id={`feat-${fIdx}-title`}
                  type="text"
                  required
                  disabled={locked}
                  value={feat.title}
                  onChange={(e) => updateFeature(fIdx, { title: e.target.value })}
                  placeholder="Shopping cart and quantity totals"
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:bg-slate-50 disabled:text-slate-600"
                />
              </div>

              <div className="sm:col-span-3">
                <label htmlFor={`feat-${fIdx}-price`} className="block text-xs font-medium text-slate-700 mb-1.5">
                  Price ({tokenSymbol})
                </label>
                <input
                  id={`feat-${fIdx}-price`}
                  type="number"
                  min={1}
                  step="1"
                  required
                  disabled={locked}
                  value={feat.price}
                  onChange={(e) =>
                    updateFeature(fIdx, { price: Number(e.target.value) })
                  }
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums disabled:bg-slate-50 disabled:text-slate-600"
                />
              </div>

              <div className="sm:col-span-3">
                <label htmlFor={`feat-${fIdx}-deadline`} className="block text-xs font-medium text-slate-700 mb-1.5">
                  Deadline
                </label>
                <input
                  id={`feat-${fIdx}-deadline`}
                  type="date"
                  required
                  disabled={locked}
                  value={feat.deadline}
                  onChange={(e) =>
                    updateFeature(fIdx, { deadline: e.target.value })
                  }
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 tabular-nums disabled:bg-slate-50 disabled:text-slate-600"
                />
              </div>

              <div className="sm:col-span-12">
                <label htmlFor={`feat-${fIdx}-description`} className="block text-xs font-medium text-slate-700 mb-1.5">
                  Plain-language description
                </label>
                <textarea
                  id={`feat-${fIdx}-description`}
                  rows={2}
                  required
                  disabled={locked}
                  value={feat.description}
                  onChange={(e) =>
                    updateFeature(fIdx, { description: e.target.value })
                  }
                  placeholder="Describe the user-facing behavior the tests will verify."
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:bg-slate-50 disabled:text-slate-600"
                />
              </div>
            </div>

            <div className="pt-2 space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-slate-700">
                  Agreed automated checks
                </p>
                {!locked && (
                  <button
                    type="button"
                    onClick={() => addCheck(fIdx)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-800 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    Add check
                  </button>
                )}
              </div>

              <div className="divide-y divide-slate-100 border-t border-b border-slate-200">
                {feat.checks.map((check, cIdx) => (
                  <div
                    key={check.id}
                    className="py-3 grid grid-cols-1 sm:grid-cols-12 gap-3 items-start"
                  >
                    <div className="sm:col-span-4">
                      <input
                        type="text"
                        required
                        disabled={locked}
                        value={check.name}
                        onChange={(e) =>
                          updateCheck(fIdx, cIdx, { name: e.target.value })
                        }
                        placeholder="check-name"
                        aria-label={`Check ${cIdx + 1} name`}
                        className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 disabled:bg-slate-50 disabled:text-slate-600"
                      />
                    </div>
                    <div className="sm:col-span-4">
                      <input
                        type="text"
                        required
                        disabled={locked}
                        value={check.description}
                        onChange={(e) =>
                          updateCheck(fIdx, cIdx, { description: e.target.value })
                        }
                        placeholder="What this check verifies"
                        aria-label={`Check ${cIdx + 1} description`}
                        className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 disabled:bg-slate-50 disabled:text-slate-600"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <input
                        type="text"
                        required
                        disabled={locked}
                        value={check.command}
                        onChange={(e) =>
                          updateCheck(fIdx, cIdx, { command: e.target.value })
                        }
                        placeholder="npm test -- file.spec.ts"
                        aria-label={`Check ${cIdx + 1} command`}
                        className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 disabled:bg-slate-50 disabled:text-slate-600"
                      />
                    </div>
                    <div className="sm:col-span-1 flex sm:justify-end">
                      {!locked && feat.checks.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeCheck(fIdx, cIdx)}
                          aria-label={`Remove check ${cIdx + 1}`}
                          className="p-1.5 text-slate-400 hover:text-red-700 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-1">
        {!locked ? (
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={addFeature}
              className="inline-flex items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 cursor-pointer min-h-[40px]"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              Add another feature
            </button>
            <label htmlFor="feature-template" className="sr-only">
              Add a feature from a template
            </label>
            <select
              id="feature-template"
              value=""
              onChange={(e) => addTemplate(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 min-h-[40px] cursor-pointer"
            >
              <option value="" disabled>
                Add from a template…
              </option>
              {FEATURE_TEMPLATES.map((t) => (
                <option key={t.key} value={t.key}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <span className="text-xs text-slate-500">Locked after mutual acceptance</span>
        )}
        <p className="text-sm text-slate-700">
          Total budget:{' '}
          <span className="font-mono font-semibold text-slate-900 tabular-nums">
            {totalBudget.toLocaleString('en-US')} {tokenSymbol}
          </span>
        </p>
      </div>
    </div>
  );
}

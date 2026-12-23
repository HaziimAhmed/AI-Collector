// Compares the app's typed copy of the engine registry (src/api/registry.ts,
// used by the "Engine marketing team" screens) with the registry the engine
// reports through the bridge. A difference means the app's copy is out of date.
import { ROLES as APP_ROLES } from '@/api/registry';
import type { BridgeRole } from '@/api/bridge/bridgeClient';
import { useBridgeAgents } from '@/hooks/useBridge';
import { useBi } from '@/core/react';
import { BridgeView, EngineDataBadge, useBridgeState } from './BridgeParts';
import { Notice } from '@/components/common/Kit';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

const COMPARED = ['source', 'agent', 'also', 'skill', 'runner', 'needs', 'after', 'reads', 'outputType', 'reviews'] as const;
const norm = (v: unknown) => JSON.stringify(v === undefined || (Array.isArray(v) && v.length === 0) ? null : v);

/** Lists every difference between the app copy and the engine registry. */
export function registryDifferences(engine: Record<string, BridgeRole>): string[] {
  const app = APP_ROLES as unknown as Record<string, Record<string, unknown>>;
  const out: string[] = [];
  for (const id of Object.keys(engine)) if (!app[id]) out.push(`${id}: in the engine, missing from the app copy`);
  for (const id of Object.keys(app)) if (!engine[id]) out.push(`${id}: in the app copy, not in the engine`);
  for (const id of Object.keys(engine)) {
    if (!app[id]) continue;
    for (const field of COMPARED) {
      const e = (engine[id] as Record<string, unknown>)[field];
      const a = app[id][field];
      if (norm(e) !== norm(a)) out.push(`${id}.${field}: engine ${norm(e)}, app ${norm(a)}`);
    }
  }
  return out;
}

export function RegistryCheck() {
  const b = useBi();
  const { query: status, state, connected } = useBridgeState();
  const q = useBridgeAgents(connected);
  return (
    <Card data-testid="registry-compare">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">{b('Engine registry check', 'فحص سجل المحرك')} <EngineDataBadge /></CardTitle>
        <CardDescription>{b('Compares the roles shown in this app with the roles the engine reports right now.', 'يقارن الأدوار المعروضة في هذا التطبيق بالأدوار التي يبلغ عنها المحرك الآن.')}</CardDescription>
      </CardHeader>
      <CardContent>
        <BridgeView connected={connected} state={state} statusError={status.error} onRetry={() => status.refetch()} query={q} compact>
          {(d) => {
            const diffs = registryDifferences(d.roles);
            return diffs.length === 0
              ? <p className="text-sm" data-testid="registry-match">{b(`The app matches the engine: ${Object.keys(d.roles).length} roles, same agents, inputs, outputs and skills.`, `التطبيق يطابق المحرك: ${Object.keys(d.roles).length} دورًا، بنفس الوكلاء والمدخلات والمخرجات والمهارات.`)}</p>
              : <Notice tone="warn"><p>{b(`${diffs.length} difference(s): the app copy is out of date.`, `${diffs.length} اختلاف: نسخة التطبيق قديمة.`)}</p><ul className="list-disc ps-5 text-xs" dir="ltr" data-testid="registry-diffs">{diffs.map((x) => <li key={x}>{x}</li>)}</ul></Notice>;
          }}
        </BridgeView>
      </CardContent>
    </Card>
  );
}

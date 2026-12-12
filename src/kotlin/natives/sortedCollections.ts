import { indexedItems, type KObject, type Value } from '../values';
import { defineTraceShape, fieldValue, type TraceShape } from './registry';

function nodesOf(map: Value): KObject[] {
  return (indexedItems(fieldValue(map as KObject, 'nodes') as KObject) ?? []) as KObject[];
}

function arrayShape(items: Value[]): TraceShape {
  return { kind: 'array', items };
}

defineTraceShape('java.util.TreeMap', (map) => ({
  kind: 'map',
  entries: nodesOf(map).map((node) => ({ key: fieldValue(node, 'key'), value: fieldValue(node, 'value') })),
}));
defineTraceShape('java.util.TreeSet', (set) => {
  const keys = nodesOf(fieldValue(set, 'map')).map((node) => fieldValue(node, 'key'));
  return arrayShape(fieldValue(set, 'isDescending') === true ? keys.toReversed() : keys);
});
defineTraceShape('java.util.TreeMapKeys', (keys) =>
  arrayShape(nodesOf(fieldValue(keys, 'map')).map((node) => fieldValue(node, 'key')))
);
defineTraceShape('java.util.TreeMapValues', (values) =>
  arrayShape(nodesOf(fieldValue(values, 'map')).map((node) => fieldValue(node, 'value')))
);
defineTraceShape('java.util.TreeMapEntries', (entries) => arrayShape(nodesOf(fieldValue(entries, 'map'))));
defineTraceShape('java.util.TreeMapEntry', (entry) =>
  arrayShape([fieldValue(entry, 'key'), fieldValue(entry, 'value')])
);

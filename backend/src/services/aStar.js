/** Great-circle distance in kilometres between two latitude/longitude points. */
export function haversineDistance(a, b) {
  const toRadians = (degrees) => (degrees * Math.PI) / 180;
  const earthRadiusKm = 6371.0088;
  const lat1 = toRadians(a.latitude);
  const lat2 = toRadians(b.latitude);
  const deltaLat = lat2 - lat1;
  // atan2(sin, cos) normalises longitude across the international date line.
  const deltaLon = Math.atan2(
    Math.sin(toRadians(b.longitude - a.longitude)),
    Math.cos(toRadians(b.longitude - a.longitude))
  );
  const value = Math.sin(deltaLat / 2) ** 2
    + Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLon / 2) ** 2;
  return 2 * earthRadiusKm * Math.asin(Math.sqrt(Math.min(1, value)));
}

class MinHeap {
  constructor() { this.items = []; }
  get size() { return this.items.length; }
  push(item) {
    this.items.push(item);
    let index = this.items.length - 1;
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2);
      if (this.items[parent].priority <= item.priority) break;
      this.items[index] = this.items[parent];
      index = parent;
    }
    this.items[index] = item;
  }
  pop() {
    if (!this.items.length) return null;
    const root = this.items[0];
    const last = this.items.pop();
    if (this.items.length) {
      let index = 0;
      while (true) {
        const left = index * 2 + 1;
        const right = left + 1;
        if (left >= this.items.length) break;
        const child = right < this.items.length
          && this.items[right].priority < this.items[left].priority ? right : left;
        if (this.items[child].priority >= last.priority) break;
        this.items[index] = this.items[child];
        index = child;
      }
      this.items[index] = last;
    }
    return root;
  }
}

/**
 * Find the lowest-cost path in a geographic graph.
 *
 * graph.nodes is a Map(id -> node with latitude/longitude).
 * graph.edges is a Map(id -> [{ to, cost, distanceKm, durationHours, mode }]).
 * heuristicScale converts straight-line kilometres to the same unit as edge.cost.
 * It must not exceed the graph's lowest possible cost/km if optimality is required.
 */
export function aStar(graph, startId, goalId, { heuristicScale = 0 } = {}) {
  if (!graph?.nodes?.has(startId)) throw new Error(`Unknown start node: ${startId}`);
  if (!graph.nodes.has(goalId)) throw new Error(`Unknown goal node: ${goalId}`);
  if (!Number.isFinite(heuristicScale) || heuristicScale < 0)
    throw new Error('heuristicScale must be a non-negative number');

  const heuristic = (id) => haversineDistance(graph.nodes.get(id), graph.nodes.get(goalId)) * heuristicScale;
  const open = new MinHeap();
  const bestCost = new Map([[startId, 0]]);
  const previous = new Map();
  let nodesExplored = 0;
  const started = performance.now();
  open.push({ id: startId, cost: 0, priority: heuristic(startId) });

  while (open.size) {
    const current = open.pop();
    // Entries cannot be efficiently decreased in a binary heap; stale ones are ignored.
    if (current.cost !== bestCost.get(current.id)) continue;
    nodesExplored += 1;
    if (current.id === goalId) {
      const nodeIds = [];
      const edges = [];
      let cursor = goalId;
      while (cursor !== undefined) {
        nodeIds.push(cursor);
        const step = previous.get(cursor);
        if (!step) break;
        edges.push(step.edge);
        cursor = step.from;
      }
      nodeIds.reverse();
      edges.reverse();
      return {
        nodeIds, edges, totalCost: current.cost, nodesExplored,
        computationMs: Math.round((performance.now() - started) * 1000) / 1000,
      };
    }

    for (const edge of graph.edges.get(current.id) || []) {
      if (!graph.nodes.has(edge.to)) throw new Error(`Edge points to unknown node: ${edge.to}`);
      if (!Number.isFinite(edge.cost) || edge.cost < 0) throw new Error('A* requires non-negative finite edge costs');
      const tentative = current.cost + edge.cost;
      if (tentative >= (bestCost.get(edge.to) ?? Infinity)) continue;
      bestCost.set(edge.to, tentative);
      previous.set(edge.to, { from: current.id, edge: { ...edge, from: current.id } });
      open.push({ id: edge.to, cost: tentative, priority: tentative + heuristic(edge.to) });
    }
  }
  return null;
}

"use client";

import { useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import type { GraphEdge, GraphNode, RepositoryGraph } from "@ghostcheck/shared";

const LAYERS: Array<GraphNode["type"]> = [
  "instruction_file",
  "directory",
  "manifest",
  "config_file",
  "framework",
  "build_tool",
  "package_manager",
  "dependency",
  "command",
  "documented_path",
];

const TYPE_LABELS: Record<GraphNode["type"], string> = {
  instruction_file: "Instruction files",
  directory: "Directories",
  source_file: "Source files",
  config_file: "Config files",
  manifest: "Manifests",
  dependency: "Dependencies",
  framework: "Frameworks",
  build_tool: "Build tools",
  command: "Commands",
  documented_path: "Documented paths",
  package_manager: "Package managers",
};

const TYPE_COLORS: Record<GraphNode["type"], string> = {
  instruction_file: "#aab4ff",
  directory: "#5c6b8a",
  source_file: "#7dd3fc",
  config_file: "#f0abfc",
  manifest: "#7dd3fc",
  dependency: "#67e8f9",
  framework: "#6ee7b7",
  build_tool: "#fcd34d",
  command: "#fda4af",
  documented_path: "#c4b5fd",
  package_manager: "#fdba74",
};

const X_GAP = 230;
const Y_GAP = 44;

interface PositionedNode {
  node: GraphNode;
  x: number;
  y: number;
}

export function GraphExplorer({ graph }: { graph: RepositoryGraph }): ReactNode {
  const presentTypes = useMemo(() => LAYERS.filter((type) => graph.nodes.some((node) => node.type === type)), [graph.nodes]);
  const [enabledTypes, setEnabledTypes] = useState<Set<string>>(() => new Set(presentTypes));
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const nodeById = useMemo(() => new Map(graph.nodes.map((node) => [node.id, node])), [graph.nodes]);
  const needle = search.trim().toLowerCase();

  const visibleNodes = useMemo(
    () =>
      graph.nodes.filter((node) => {
        if (!enabledTypes.has(node.type)) return false;
        if (!needle) return true;
        return `${node.label} ${node.path ?? ""} ${node.id} ${node.group ?? ""}`.toLowerCase().includes(needle);
      }),
    [graph.nodes, enabledTypes, needle],
  );
  const visibleIds = useMemo(() => new Set(visibleNodes.map((node) => node.id)), [visibleNodes]);
  const visibleEdges = useMemo(() => graph.edges.filter((edge) => visibleIds.has(edge.source) && visibleIds.has(edge.target)), [graph.edges, visibleIds]);

  const layout = useMemo(() => {
    const positions = new Map<string, PositionedNode>();
    presentTypes.forEach((type, layerIndex) => {
      const inLayer = visibleNodes.filter((node) => node.type === type);
      inLayer.forEach((node, index) => {
        positions.set(node.id, { node, x: 150 + layerIndex * X_GAP, y: 56 + index * Y_GAP });
      });
    });
    const maxRows = Math.max(1, ...presentTypes.map((type) => visibleNodes.filter((node) => node.type === type).length));
    const maxLayerIndex = Math.max(0, presentTypes.length - 1);
    return {
      positions,
      width: Math.max(860, 300 + maxLayerIndex * X_GAP),
      height: Math.max(360, 120 + maxRows * Y_GAP),
    };
  }, [presentTypes, visibleNodes]);

  const selected = selectedId ? nodeById.get(selectedId) ?? null : null;
  const selectedEdges = selected ? graph.edges.filter((edge) => edge.source === selected.id || edge.target === selected.id) : [];

  function toggleType(type: GraphNode["type"]): void {
    setEnabledTypes((previous) => {
      const next = new Set(previous);
      if (next.has(type)) next.delete(type);
      else next.add(type);
      return next;
    });
  }

  function activate(nodeId: string): void {
    setSelectedId(nodeId);
  }

  function onKeyDown(event: KeyboardEvent<SVGGElement>, nodeId: string): void {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      activate(nodeId);
    }
  }

  const edgeLabel = (edge: GraphEdge): string => `${nodeById.get(edge.source)?.label ?? edge.source} → ${nodeById.get(edge.target)?.label ?? edge.target} (${edge.type}${edge.label ? `: ${edge.label}` : ""})`;

  return (
    <div className="space-y-4">
      <div className="panel flex flex-col gap-4 p-4">
        <div className="flex flex-wrap items-end gap-4">
          <div className="min-w-[220px] flex-1">
            <label htmlFor="graph-search" className="label">
              Search nodes
            </label>
            <input id="graph-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} className="input" placeholder="Label, path, id, or group…" />
          </div>
          <button
            type="button"
            className="btn-ghost"
            onClick={() => {
              setEnabledTypes(new Set(presentTypes));
              setSearch("");
            }}
          >
            Show all layers
          </button>
          <p className="text-xs text-mist-400" aria-live="polite">
            {visibleNodes.length} of {graph.nodes.length} nodes · {visibleEdges.length} of {graph.edges.length} edges
          </p>
        </div>
        <fieldset>
          <legend className="label">Node layers</legend>
          <div className="flex flex-wrap gap-2">
            {presentTypes.map((type) => {
              const count = graph.nodes.filter((node) => node.type === type).length;
              const checked = enabledTypes.has(type);
              return (
                <label key={type} className={`inline-flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs ${checked ? "border-ink-600 bg-ink-800 text-mist-100" : "border-ink-800 bg-ink-950/50 text-mist-400"}`}>
                  <input type="checkbox" checked={checked} onChange={() => toggleType(type)} className="h-3.5 w-3.5 accent-[#7c8cff]" />
                  <span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: TYPE_COLORS[type] }} aria-hidden="true" />
                  {TYPE_LABELS[type]} ({count})
                </label>
              );
            })}
          </div>
        </fieldset>
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
        <div className="panel overflow-hidden">
          <div className="flex items-center justify-between border-b border-ink-800 px-4 py-2.5 text-xs text-mist-400">
            <span>Layered relationship view · click or focus a node and press Enter</span>
            <span className="chip">red ring = missing documented path</span>
          </div>
          {visibleNodes.length === 0 ? (
            <div className="p-10 text-center text-sm text-mist-400">No nodes match the current search and layer filters.</div>
          ) : (
            <div className="max-h-[680px] overflow-auto bg-ink-950/50">
              <svg width={layout.width} height={layout.height} role="img" aria-label={`Repository graph showing ${visibleNodes.length} nodes and ${visibleEdges.length} edges`}>
                <defs>
                  <marker id="graph-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                    <path d="M 0 0 L 10 5 L 0 10 z" fill="#39435c" />
                  </marker>
                  <marker id="graph-arrow-missing" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                    <path d="M 0 0 L 10 5 L 0 10 z" fill="#f87171" />
                  </marker>
                </defs>
                {presentTypes.map((type, layerIndex) => (
                  <text key={type} x={150 + layerIndex * X_GAP} y={26} textAnchor="middle" fill="#7a86a3" fontSize="11" fontWeight={600} letterSpacing="0.06em">
                    {TYPE_LABELS[type].toUpperCase()}
                  </text>
                ))}
                {visibleEdges.map((edge) => {
                  const source = layout.positions.get(edge.source);
                  const target = layout.positions.get(edge.target);
                  if (!source || !target) return null;
                  const missing = edge.label === "missing";
                  const active = selected !== null && (edge.source === selected.id || edge.target === selected.id);
                  const x1 = source.x + 108;
                  const y1 = source.y;
                  const x2 = target.x - 8;
                  const y2 = target.y;
                  const midX = (x1 + x2) / 2;
                  return (
                    <path
                      key={edge.id}
                      d={`M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`}
                      fill="none"
                      stroke={missing ? "#f87171" : active ? "#aab4ff" : "#2a3349"}
                      strokeWidth={active ? 1.8 : 1}
                      strokeOpacity={selected && !active ? 0.25 : 0.9}
                      strokeDasharray={missing ? "5 4" : undefined}
                      markerEnd={missing ? "url(#graph-arrow-missing)" : "url(#graph-arrow)"}
                    />
                  );
                })}
                {Array.from(layout.positions.values()).map(({ node, x, y }) => {
                  const isSelected = node.id === selectedId;
                  const color = TYPE_COLORS[node.type];
                  const radius = node.type === "instruction_file" || node.type === "manifest" ? 9 : 7;
                  const truncated = node.label.length > 25 ? node.label.slice(0, 24) + "…" : node.label;
                  return (
                    <g
                      key={node.id}
                      role="button"
                      tabIndex={0}
                      aria-label={`${TYPE_LABELS[node.type]}: ${node.label}${node.missing ? " (missing)" : ""}`}
                      onClick={() => activate(node.id)}
                      onKeyDown={(event) => onKeyDown(event, node.id)}
                      className="cursor-pointer outline-none"
                    >
                      <title>{node.path ?? node.label}</title>
                      <rect x={x - 112} y={y - 17} width={224} height={34} rx={8} fill={isSelected ? "#1b2338" : "transparent"} stroke={isSelected ? "#aab4ff" : "transparent"} strokeWidth={1.5} />
                      <circle cx={x} cy={y} r={radius} fill={node.missing ? "#2a1115" : "#0b0e17"} stroke={node.missing ? "#f87171" : color} strokeWidth={node.missing ? 2.5 : 2} />
                      {node.missing ? <circle cx={x} cy={y} r={2.5} fill="#f87171" /> : null}
                      <text x={x + 15} y={y + 4} fill={node.missing ? "#fca5a5" : "#cbd3e6"} fontSize="11.5" fontFamily="JetBrains Mono, Consolas, monospace">
                        {truncated}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          )}
        </div>

        <aside className="panel h-fit p-4" aria-live="polite">
          <h2 className="text-sm font-semibold text-mist-100">Node inspector</h2>
          {!selected ? (
            <div className="mt-3 space-y-2 text-sm leading-6 text-mist-300">
              <p>Select a node in the graph to inspect its path, layer, and every incoming or outgoing relationship.</p>
              <p className="text-xs text-mist-400">Nodes and edges are generated from the scan report&apos;s parsed repository facts, extracted instructions, and finding anchors. The graph is capped at 450 nodes / 900 edges.</p>
            </div>
          ) : (
            <div className="mt-3 space-y-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="chip" style={{ color: TYPE_COLORS[selected.type] }}>
                    {selected.type}
                  </span>
                  {selected.missing ? <span className="chip border-red-500/40 text-red-300">missing</span> : null}
                </div>
                <h3 className="mt-2 break-all font-mono text-sm text-mist-100">{selected.label}</h3>
                {selected.path ? <p className="mt-1 break-all font-mono text-xs text-mist-400">{selected.path}</p> : null}
                {selected.group ? <p className="mt-1 text-xs text-mist-400">Group: {selected.group}</p> : null}
                <p className="mt-1 break-all font-mono text-[11px] text-mist-400">id: {selected.id}</p>
              </div>
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wider text-mist-400">Relationships ({selectedEdges.length})</h4>
                {selectedEdges.length === 0 ? (
                  <p className="mt-2 text-sm text-mist-400">No relationships connect to this node within the graph caps.</p>
                ) : (
                  <ul className="mt-2 max-h-72 space-y-2 overflow-auto pr-1">
                    {selectedEdges.map((edge) => (
                      <li key={edge.id} className="rounded-md border border-ink-800 bg-ink-950/60 p-2 text-xs leading-5 text-mist-300">
                        <span className="font-mono text-mist-200">[{edge.type}]</span> {edgeLabel(edge)}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
